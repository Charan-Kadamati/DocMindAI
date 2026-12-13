"""FastAPI endpoints for DocuMind AI."""

from __future__ import annotations

import json
import logging
import time
import uuid
from typing import Iterator, List, Optional

from fastapi import APIRouter, Depends, File, Form, Header, HTTPException, Request, Response, UploadFile, status
from fastapi.responses import StreamingResponse

from ..config import Settings
from ..models.schemas import (
    ChatHistoryItem,
    ChatRequest,
    ChatResponse,
    DeleteDocumentResponse,
    DocumentListResponse,
    DocumentRecord,
    HealthResponse,
    SampleMetadataResponse,
    SessionResetResponse,
    SuggestionsRefreshResponse,
    UploadResponse,
    VerifyLLMRequest,
    VerifyLLMResponse,
)
from ..rag.llm_client import LLMError
from ..rag.pdf_processor import PDFValidationError, render_pdf_page_png
from ..rag.pipeline import RAGPipeline
from ..rag.suggestions import SAMPLE_SUGGESTED_QUESTIONS, generate_suggested_questions
from ..services.security import SlidingWindowRateLimiter, get_client_rate_key, resolve_session_id
from ..services.session_store import SessionStore, SessionWorkspace

logger = logging.getLogger("documind.api")


def get_app_dependencies(request: Request) -> tuple[Settings, SessionStore, RAGPipeline, SlidingWindowRateLimiter]:
    state = request.app.state
    return state.settings, state.session_store, state.pipeline, state.rate_limiter


def _session_stats(ws: SessionWorkspace) -> tuple[int, int, int]:
    total_docs = len(ws.documents)
    total_pages = sum(doc.page_count for doc in ws.documents)
    total_chunks = len(ws.chunks)
    return total_docs, total_pages, total_chunks


def _resolve_chunk_params(
    chunk_size: Optional[int],
    chunk_overlap: Optional[int],
    settings: Settings,
) -> tuple[int, int]:
    """Resolve and validate chunk_size and chunk_overlap against configured defaults."""
    eff_size = chunk_size if chunk_size is not None else settings.default_chunk_size
    eff_overlap = chunk_overlap if chunk_overlap is not None else settings.default_chunk_overlap
    if eff_size < 50 or eff_size > 2000:
        raise HTTPException(
            status_code=422,
            detail="chunk_size must be between 50 and 2000 tokens.",
        )
    if eff_overlap < 0 or eff_overlap >= eff_size:
        raise HTTPException(
            status_code=422,
            detail="chunk_overlap must be >= 0 and strictly less than chunk_size.",
        )
    return eff_size, eff_overlap


router = APIRouter()


@router.get("/health", response_model=HealthResponse, tags=["System"])
@router.get("/api/health", response_model=HealthResponse, tags=["System"])
def health_check(request: Request) -> HealthResponse:
    settings: Settings = request.app.state.settings
    session_store: SessionStore = request.app.state.session_store
    pipeline: RAGPipeline = request.app.state.pipeline

    return HealthResponse(
        status="ok",
        service=settings.app_name,
        version=settings.app_version,
        embedding_model=settings.embedding_model,
        embedding_loaded=pipeline.embedding_service.is_loaded,
        llm_model=settings.gemini_model,
        gemini_configured=pipeline.llm_client.is_configured,
        active_sessions=session_store.active_session_count(),
    )


@router.get("/api/sample", response_model=SampleMetadataResponse, tags=["Documents"])
def get_sample_metadata(request: Request) -> SampleMetadataResponse:
    settings: Settings = request.app.state.settings
    return SampleMetadataResponse(
        filename=settings.sample_pdf_path.name,
        available=settings.sample_pdf_path.exists(),
        suggested_questions=SAMPLE_SUGGESTED_QUESTIONS,
    )


@router.post(
    "/api/documents/upload",
    response_model=UploadResponse,
    status_code=status.HTTP_201_CREATED,
    tags=["Documents"],
)
async def upload_documents(
    request: Request,
    response: Response,
    files: List[UploadFile] = File(...),
    chunk_size: Optional[int] = Form(default=None),
    chunk_overlap: Optional[int] = Form(default=None),
    llm_provider: Optional[str] = Form(default="gemini"),
    llm_model: Optional[str] = Form(default=None),
    llm_base_url: Optional[str] = Form(default=None),
    x_session_id: Optional[str] = Header(default=None, alias="X-Session-ID"),
    x_llm_api_key: Optional[str] = Header(default=None, alias="X-LLM-API-Key"),
    deps=Depends(get_app_dependencies),
) -> UploadResponse:
    settings, session_store, pipeline, rate_limiter = deps
    session_id = resolve_session_id(x_session_id)
    response.headers["X-Session-ID"] = session_id
    rate_limiter.check(get_client_rate_key(request, session_id))

    if not files:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="At least one PDF file is required.")

    if len(files) > settings.max_files_per_upload:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"You can upload at most {settings.max_files_per_upload} PDF files per request.",
        )

    eff_chunk_size, eff_chunk_overlap = _resolve_chunk_params(chunk_size, chunk_overlap, settings)

    t0 = time.perf_counter()
    ws = session_store.get_or_create(session_id)

    # Validate and process all files before mutating session state so batch uploads are atomic
    staged_ingests = []
    warnings: list[str] = []

    for upload in files:
        raw_bytes = await upload.read()
        try:
            ingested = pipeline.ingest_pdf(
                raw_bytes=raw_bytes,
                filename=upload.filename or "document.pdf",
                chunk_size=eff_chunk_size,
                chunk_overlap=eff_chunk_overlap,
                is_sample=False,
                custom_api_key=x_llm_api_key,
                llm_provider=(llm_provider or "gemini").strip().lower(),
                llm_model=llm_model,
            )
            staged_ingests.append((ingested, raw_bytes))
        except PDFValidationError as exc:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    if len(ws.documents) + len(staged_ingests) > settings.max_docs_per_session:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"Uploading {len(staged_ingests)} file(s) would exceed the session limit of "
                f"{settings.max_docs_per_session} documents."
            ),
        )

    staged_chunks = sum(len(item.chunks) for item, _ in staged_ingests)
    if len(ws.chunks) + staged_chunks > settings.max_chunks_per_session:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"Upload exceeds the session limit of {settings.max_chunks_per_session} chunks. "
                "Increase chunk size or remove older documents."
            ),
        )

    uploaded_docs: list[DocumentRecord] = []
    for ingested, pdf_bytes in staged_ingests:
        ws = session_store.add_document_data(
            session_id=session_id,
            document=ingested.document,
            chunks=ingested.chunks,
            embeddings=ingested.embeddings,
        )
        session_store.save_pdf_bytes(session_id, ingested.document.document_id, pdf_bytes)
        uploaded_docs.append(ingested.document)
        if ingested.used_ocr:
            warnings.append(
                f"'{ingested.document.filename}' had no embedded text layer; extracted text via Gemini Vision OCR."
            )
        flagged_count = sum(1 for c in ingested.chunks if c.injection_flagged)
        if flagged_count > 0:
            warnings.append(
                f"'{ingested.document.filename}' contained {flagged_count} chunk(s) with "
                "instruction-like text; isolated inside untrusted data boundaries."
            )

    staged_chunks_list = [c for item, _ in staged_ingests for c in item.chunks]
    suggested_questions = generate_suggested_questions(
        chunks=staged_chunks_list,
        documents=uploaded_docs,
        llm_client=pipeline.llm_client,
        llm_provider=(llm_provider or "gemini").strip().lower(),
        llm_model=llm_model,
        custom_api_key=x_llm_api_key,
        llm_base_url=llm_base_url,
    )
    session_store.set_suggested_questions(session_id, suggested_questions)

    total_docs, total_pages, total_chunks = _session_stats(ws)
    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)

    return UploadResponse(
        session_id=session_id,
        uploaded_documents=uploaded_docs,
        total_documents=total_docs,
        total_pages=total_pages,
        total_chunks=total_chunks,
        processing_time_ms=elapsed_ms,
        warnings=warnings,
        suggested_questions=suggested_questions,
    )


@router.post(
    "/api/documents/sample",
    response_model=UploadResponse,
    status_code=status.HTTP_201_CREATED,
    tags=["Documents"],
)
def load_sample_document(
    request: Request,
    response: Response,
    chunk_size: Optional[int] = None,
    chunk_overlap: Optional[int] = None,
    x_session_id: Optional[str] = Header(default=None, alias="X-Session-ID"),
    deps=Depends(get_app_dependencies),
) -> UploadResponse:
    settings, session_store, pipeline, rate_limiter = deps
    session_id = resolve_session_id(x_session_id)
    response.headers["X-Session-ID"] = session_id
    rate_limiter.check(get_client_rate_key(request, session_id))

    sample_path = settings.sample_pdf_path
    if not sample_path.exists():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Bundled sample PDF was not found on the server.",
        )

    eff_chunk_size, eff_chunk_overlap = _resolve_chunk_params(chunk_size, chunk_overlap, settings)

    ws = session_store.get_or_create(session_id)
    # Replace existing sample document if re-loaded with updated chunk settings
    existing_sample = next((d for d in ws.documents if d.is_sample), None)
    if existing_sample is not None:
        session_store.delete_document(session_id, existing_sample.document_id)

    t0 = time.perf_counter()
    raw_bytes = sample_path.read_bytes()
    ingested = pipeline.ingest_pdf(
        raw_bytes=raw_bytes,
        filename=sample_path.name,
        chunk_size=eff_chunk_size,
        chunk_overlap=eff_chunk_overlap,
        is_sample=True,
    )
    ws = session_store.add_document_data(
        session_id=session_id,
        document=ingested.document,
        chunks=ingested.chunks,
        embeddings=ingested.embeddings,
    )
    suggested_questions = generate_suggested_questions(
        chunks=ingested.chunks,
        documents=[ingested.document],
        llm_client=pipeline.llm_client,
    )
    session_store.set_suggested_questions(session_id, suggested_questions)

    total_docs, total_pages, total_chunks = _session_stats(ws)
    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)

    return UploadResponse(
        session_id=session_id,
        uploaded_documents=[ingested.document],
        total_documents=total_docs,
        total_pages=total_pages,
        total_chunks=total_chunks,
        processing_time_ms=elapsed_ms,
        warnings=[],
        suggested_questions=suggested_questions,
    )


@router.post(
    "/api/documents/suggestions",
    response_model=SuggestionsRefreshResponse,
    tags=["Documents"],
)
def refresh_document_suggestions(
    payload: VerifyLLMRequest,
    request: Request,
    response: Response,
    x_session_id: Optional[str] = Header(default=None, alias="X-Session-ID"),
    x_llm_api_key: Optional[str] = Header(default=None, alias="X-LLM-API-Key"),
    deps=Depends(get_app_dependencies),
) -> SuggestionsRefreshResponse:
    _, session_store, pipeline, rate_limiter = deps
    session_id = resolve_session_id(x_session_id)
    response.headers["X-Session-ID"] = session_id
    rate_limiter.check(get_client_rate_key(request, session_id))

    ws = session_store.get_or_create(session_id)
    questions = generate_suggested_questions(
        chunks=ws.chunks,
        documents=ws.documents,
        llm_client=pipeline.llm_client,
        llm_provider=payload.llm_provider,
        llm_model=payload.llm_model,
        custom_api_key=x_llm_api_key,
        llm_base_url=payload.llm_base_url,
    )
    session_store.set_suggested_questions(session_id, questions)
    return SuggestionsRefreshResponse(session_id=session_id, suggested_questions=questions)


@router.get("/api/documents", response_model=DocumentListResponse, tags=["Documents"])
def list_documents(
    response: Response,
    x_session_id: Optional[str] = Header(default=None, alias="X-Session-ID"),
    deps=Depends(get_app_dependencies),
) -> DocumentListResponse:
    settings, session_store, pipeline, _ = deps
    session_id = resolve_session_id(x_session_id)
    response.headers["X-Session-ID"] = session_id

    ws = session_store.get_or_create(session_id)
    total_docs, total_pages, total_chunks = _session_stats(ws)

    return DocumentListResponse(
        session_id=session_id,
        documents=ws.documents,
        total_documents=total_docs,
        total_pages=total_pages,
        total_chunks=total_chunks,
        embedding_dimensions=ws.vector_store.dimension,
        indexed_vectors=ws.vector_store.total_vectors,
        chat_history=ws.chat_history,
        suggested_questions=ws.suggested_questions,
    )


@router.delete("/api/documents/{document_id}", response_model=DeleteDocumentResponse, tags=["Documents"])
def delete_document(
    document_id: str,
    response: Response,
    x_session_id: Optional[str] = Header(default=None, alias="X-Session-ID"),
    deps=Depends(get_app_dependencies),
) -> DeleteDocumentResponse:
    _, session_store, pipeline, _ = deps
    session_id = resolve_session_id(x_session_id)
    response.headers["X-Session-ID"] = session_id

    deleted_doc, ws = session_store.delete_document(session_id, document_id)
    if deleted_doc is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Document '{document_id}' was not found in your session.",
        )

    remaining_suggestions = generate_suggested_questions(
        chunks=ws.chunks,
        documents=ws.documents,
        llm_client=pipeline.llm_client,
    )
    session_store.set_suggested_questions(session_id, remaining_suggestions)

    total_docs, total_pages, total_chunks = _session_stats(ws)
    return DeleteDocumentResponse(
        session_id=session_id,
        deleted_document_id=deleted_doc.document_id,
        deleted_filename=deleted_doc.filename,
        total_documents=total_docs,
        total_pages=total_pages,
        total_chunks=total_chunks,
        indexed_vectors=ws.vector_store.total_vectors,
        suggested_questions=remaining_suggestions,
    )


@router.get("/api/documents/{document_id}/page/{page_number}", tags=["Documents"])
def preview_document_page(
    document_id: str,
    page_number: int,
    response: Response,
    highlight: Optional[str] = None,
    dpi: int = 150,
    x_session_id: Optional[str] = Header(default=None, alias="X-Session-ID"),
    deps=Depends(get_app_dependencies),
) -> Response:
    settings, session_store, _, _ = deps
    session_id = resolve_session_id(x_session_id)
    ws = session_store.get_or_create(session_id)

    target_doc = next((d for d in ws.documents if d.document_id == document_id), None)
    if target_doc is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Document '{document_id}' was not found in your session.",
        )

    pdf_path = settings.sample_pdf_path if target_doc.is_sample else session_store.get_pdf_path(session_id, document_id)
    if pdf_path is None or not pdf_path.exists():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Original PDF binary is not available on server disk for this session.",
        )

    try:
        png_bytes = render_pdf_page_png(
            pdf_source=pdf_path,
            page_number=page_number,
            highlight_text=highlight,
            dpi=dpi,
        )
    except PDFValidationError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    return Response(
        content=png_bytes,
        media_type="image/png",
        headers={
            "Cache-Control": "no-store",
            "X-Session-ID": session_id,
        },
    )


@router.post("/api/chat", response_model=ChatResponse, tags=["Chat"])
def chat_with_documents(
    payload: ChatRequest,
    request: Request,
    response: Response,
    x_session_id: Optional[str] = Header(default=None, alias="X-Session-ID"),
    x_llm_api_key: Optional[str] = Header(default=None, alias="X-LLM-API-Key"),
    deps=Depends(get_app_dependencies),
) -> ChatResponse:
    _, session_store, pipeline, rate_limiter = deps
    session_id = resolve_session_id(x_session_id)
    response.headers["X-Session-ID"] = session_id
    rate_limiter.check(get_client_rate_key(request, session_id))

    ws = session_store.get_or_create(session_id)

    try:
        result = pipeline.answer_question(
            question=payload.question,
            vector_store=ws.vector_store,
            chunks=ws.chunks,
            documents=ws.documents,
            history=ws.chat_history,
            top_k=payload.top_k,
            min_similarity_threshold=payload.min_similarity_threshold,
            retrieval_mode=payload.retrieval_mode or "hybrid",
            llm_provider=payload.llm_provider or "gemini",
            llm_model=payload.llm_model,
            custom_api_key=x_llm_api_key,
            llm_base_url=payload.llm_base_url,
            allowed_document_ids=payload.document_ids,
        )
    except LLMError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

    user_item = ChatHistoryItem(
        id=f"msg-{uuid.uuid4().hex[:10]}",
        role="user",
        content=payload.question,
    )
    assistant_item = ChatHistoryItem(
        id=f"msg-{uuid.uuid4().hex[:10]}",
        role="assistant",
        content=result.answer,
        citations=result.citations,
        grounded=result.grounded,
        insufficient_evidence=result.insufficient_evidence,
        telemetry=result.telemetry,
    )
    updated_history = session_store.append_chat_turns(session_id, user_item, assistant_item)

    return ChatResponse(
        session_id=session_id,
        question=payload.question,
        answer=result.answer,
        grounded=result.grounded,
        insufficient_evidence=result.insufficient_evidence,
        evidence_note=result.evidence_note,
        citations=result.citations,
        telemetry=result.telemetry,
        history=updated_history,
    )


def _format_sse(event: str, data: dict) -> str:
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


@router.post("/api/chat/stream", tags=["Chat"])
def chat_with_documents_stream(
    payload: ChatRequest,
    request: Request,
    x_session_id: Optional[str] = Header(default=None, alias="X-Session-ID"),
    x_llm_api_key: Optional[str] = Header(default=None, alias="X-LLM-API-Key"),
    deps=Depends(get_app_dependencies),
) -> StreamingResponse:
    _, session_store, pipeline, rate_limiter = deps
    session_id = resolve_session_id(x_session_id)
    rate_limiter.check(get_client_rate_key(request, session_id))
    ws = session_store.get_or_create(session_id)

    def _event_generator() -> Iterator[str]:
        try:
            for item in pipeline.stream_question(
                question=payload.question,
                vector_store=ws.vector_store,
                chunks=ws.chunks,
                documents=ws.documents,
                history=ws.chat_history,
                top_k=payload.top_k,
                min_similarity_threshold=payload.min_similarity_threshold,
                retrieval_mode=payload.retrieval_mode or "hybrid",
                llm_provider=payload.llm_provider or "gemini",
                llm_model=payload.llm_model,
                custom_api_key=x_llm_api_key,
                llm_base_url=payload.llm_base_url,
                allowed_document_ids=payload.document_ids,
            ):
                etype = item["type"]
                if etype == "meta":
                    yield _format_sse(
                        "meta",
                        {
                            "session_id": session_id,
                            "citations": [c.model_dump() for c in item["citations"]],
                            "insufficient_evidence": item["insufficient_evidence"],
                            "evidence_note": item["evidence_note"],
                            "retrieval_time_ms": item["retrieval_time_ms"],
                        },
                    )
                elif etype == "delta":
                    yield _format_sse("delta", {"text": item["text"]})
                elif etype == "done":
                    result = item["result"]
                    user_item = ChatHistoryItem(
                        id=f"msg-{uuid.uuid4().hex[:10]}",
                        role="user",
                        content=payload.question,
                    )
                    assistant_item = ChatHistoryItem(
                        id=f"msg-{uuid.uuid4().hex[:10]}",
                        role="assistant",
                        content=result.answer,
                        citations=result.citations,
                        grounded=result.grounded,
                        insufficient_evidence=result.insufficient_evidence,
                        telemetry=result.telemetry,
                    )
                    updated_history = session_store.append_chat_turns(
                        session_id, user_item, assistant_item
                    )
                    chat_payload = ChatResponse(
                        session_id=session_id,
                        question=payload.question,
                        answer=result.answer,
                        grounded=result.grounded,
                        insufficient_evidence=result.insufficient_evidence,
                        evidence_note=result.evidence_note,
                        citations=result.citations,
                        telemetry=result.telemetry,
                        history=updated_history,
                    )
                    yield _format_sse("done", chat_payload.model_dump())
        except LLMError as exc:
            yield _format_sse("error", {"status_code": exc.status_code, "detail": str(exc)})
        except Exception:
            logger.exception("Unhandled streaming error for session %s", session_id)
            yield _format_sse(
                "error",
                {"status_code": 500, "detail": "An internal server error occurred while streaming response."},
            )

    return StreamingResponse(
        _event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
            "X-Session-ID": session_id,
        },
    )


@router.post("/api/llm/verify", response_model=VerifyLLMResponse, tags=["System"])
def verify_llm_connection(
    payload: VerifyLLMRequest,
    request: Request,
    x_session_id: Optional[str] = Header(default=None, alias="X-Session-ID"),
    x_llm_api_key: Optional[str] = Header(default=None, alias="X-LLM-API-Key"),
    deps=Depends(get_app_dependencies),
) -> VerifyLLMResponse:
    settings, _, pipeline, rate_limiter = deps
    session_id = resolve_session_id(x_session_id)
    rate_limiter.check(get_client_rate_key(request, session_id))

    model_name = (payload.llm_model or "").strip() or settings.gemini_model
    try:
        res = pipeline.llm_client.generate_answer(
            system_instruction="Respond concisely.",
            prompt="Reply with OK only.",
            temperature=0.0,
            max_output_tokens=16,
            provider=payload.llm_provider,
            model_override=model_name,
            custom_api_key=x_llm_api_key,
            base_url=payload.llm_base_url,
        )
    except LLMError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

    return VerifyLLMResponse(
        ok=True,
        provider=res.provider,
        model=res.model,
        latency_ms=res.llm_time_ms,
        message=f"Connected to {res.provider} ({res.model}) in {res.llm_time_ms} ms.",
    )


@router.post("/api/session/clear-chat", response_model=SessionResetResponse, tags=["Session"])
def clear_chat(
    response: Response,
    x_session_id: Optional[str] = Header(default=None, alias="X-Session-ID"),
    deps=Depends(get_app_dependencies),
) -> SessionResetResponse:
    _, session_store, _, _ = deps
    session_id = resolve_session_id(x_session_id)
    response.headers["X-Session-ID"] = session_id

    session_store.clear_chat_history(session_id)
    return SessionResetResponse(
        session_id=session_id,
        status="cleared",
        message="Conversation history cleared. Uploaded documents remain active.",
    )


@router.post("/api/session/reset", response_model=SessionResetResponse, tags=["Session"])
def reset_session(
    response: Response,
    x_session_id: Optional[str] = Header(default=None, alias="X-Session-ID"),
    deps=Depends(get_app_dependencies),
) -> SessionResetResponse:
    _, session_store, _, _ = deps
    session_id = resolve_session_id(x_session_id)
    response.headers["X-Session-ID"] = session_id

    session_store.reset_session(session_id)
    return SessionResetResponse(
        session_id=session_id,
        status="reset",
        message="Session reset complete. All documents, embeddings, and chat history were deleted.",
    )
