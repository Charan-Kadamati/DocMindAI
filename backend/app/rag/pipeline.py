"""End-to-end RAG pipeline orchestrator."""

from __future__ import annotations

import logging
import time
import uuid
from dataclasses import dataclass
from typing import Any, Iterator, List, Sequence

import numpy as np

from ..models.schemas import (
    ChatHistoryItem,
    ChunkRecord,
    CitationItem,
    DocumentRecord,
    PipelineTelemetry,
    RetrievalConfig,
)
from .chunker import chunk_document
from .embeddings import EmbeddingService
from .llm_client import GeminiLLMClient
from .pdf_processor import extract_pdf_pages
from .prompt_builder import (
    build_general_fallback_prompt,
    build_general_fallback_system_instruction,
    build_grounded_prompt,
    build_system_instruction,
    detect_prompt_injection,
)
from .retriever import DocumentRetriever
from .vector_store import FaissVectorStore

logger = logging.getLogger("documind.pipeline")


@dataclass(frozen=True)
class IngestedDocumentData:
    document: DocumentRecord
    chunks: List[ChunkRecord]
    embeddings: np.ndarray
    used_ocr: bool = False


@dataclass(frozen=True)
class RAGAnswerResult:
    answer: str
    grounded: bool
    insufficient_evidence: bool
    evidence_note: str
    citations: List[CitationItem]
    telemetry: PipelineTelemetry


class RAGPipeline:
    """Coordinates PDF ingestion, embedding, FAISS retrieval, and Gemini synthesis."""

    def __init__(
        self,
        embedding_service: EmbeddingService,
        llm_client: GeminiLLMClient,
        default_chunk_size: int = 500,
        default_chunk_overlap: int = 100,
        default_top_k: int = 5,
        min_similarity_threshold: float = 0.22,
        max_upload_bytes: int = 15 * 1024 * 1024,
        max_history_turns: int = 6,
    ) -> None:
        self.embedding_service = embedding_service
        self.llm_client = llm_client
        self.retriever = DocumentRetriever(embedding_service)
        self.default_chunk_size = default_chunk_size
        self.default_chunk_overlap = default_chunk_overlap
        self.default_top_k = default_top_k
        self.min_similarity_threshold = min_similarity_threshold
        self.max_upload_bytes = max_upload_bytes
        self.max_history_turns = max_history_turns

    def ingest_pdf(
        self,
        raw_bytes: bytes,
        filename: str,
        chunk_size: int | None = None,
        chunk_overlap: int | None = None,
        is_sample: bool = False,
        custom_api_key: str | None = None,
        llm_provider: str = "gemini",
        llm_model: str | None = None,
    ) -> IngestedDocumentData:
        """Validate, extract, chunk, and embed a single PDF document (using Gemini OCR if scanned)."""
        c_size = chunk_size if chunk_size is not None else self.default_chunk_size
        c_overlap = chunk_overlap if chunk_overlap is not None else self.default_chunk_overlap

        can_ocr = (
            llm_provider == "gemini" and bool((custom_api_key or "").strip())
        ) or self.llm_client.is_configured

        def _ocr_page(_page_num: int, png_bytes: bytes) -> str:
            return self.llm_client.ocr_image_bytes(
                image_bytes=png_bytes,
                model_override=llm_model if llm_provider == "gemini" else None,
                custom_api_key=custom_api_key if llm_provider == "gemini" else None,
            )

        extracted = extract_pdf_pages(
            raw_bytes=raw_bytes,
            filename=filename,
            max_upload_bytes=self.max_upload_bytes,
            ocr_page_fn=_ocr_page if can_ocr else None,
        )
        doc_id = uuid.uuid4().hex[:12]
        chunks = chunk_document(
            document=extracted,
            document_id=doc_id,
            chunk_size=c_size,
            chunk_overlap=c_overlap,
        )
        if not chunks:
            raise ValueError(f"Document '{extracted.filename}' produced zero indexable chunks.")

        vectors = self.embedding_service.embed_texts([c.text for c in chunks])
        doc_record = DocumentRecord(
            document_id=doc_id,
            filename=extracted.filename,
            file_size_bytes=extracted.file_size_bytes,
            page_count=extracted.page_count,
            chunk_count=len(chunks),
            chunk_size=c_size,
            chunk_overlap=c_overlap,
            is_sample=is_sample,
        )
        return IngestedDocumentData(
            document=doc_record,
            chunks=chunks,
            embeddings=vectors,
            used_ocr=extracted.used_ocr,
        )

    def _prepare_retrieval(
        self,
        question: str,
        vector_store: FaissVectorStore,
        chunks: Sequence[ChunkRecord],
        documents: Sequence[DocumentRecord],
        top_k: int | None,
        min_similarity_threshold: float | None,
        retrieval_mode: str,
        llm_provider: str,
        llm_model: str | None,
        t_start: float,
        allowed_document_ids: Sequence[str] | None = None,
        custom_api_key: str | None = None,
    ) -> tuple[Any, List[CitationItem], RetrievalConfig, List[int], float, float, RAGAnswerResult | None]:
        """Execute retrieval and build citations/fast-path result if index empty or below threshold."""
        effective_top_k = top_k if top_k is not None else self.default_top_k
        effective_threshold = (
            min_similarity_threshold
            if min_similarity_threshold is not None
            else self.min_similarity_threshold
        )

        chunk_sizes = [c.token_count for c in chunks]
        avg_tokens = round(sum(chunk_sizes) / len(chunk_sizes), 1) if chunk_sizes else 0.0
        doc_chunk_size = documents[-1].chunk_size if documents else self.default_chunk_size
        doc_chunk_overlap = documents[-1].chunk_overlap if documents else self.default_chunk_overlap
        effective_model = (llm_model or "").strip() or self.llm_client.model_name

        retrieval_config = RetrievalConfig(
            chunk_size=doc_chunk_size,
            chunk_overlap=doc_chunk_overlap,
            top_k=effective_top_k,
            retrieval_mode=retrieval_mode,
            min_similarity_threshold=effective_threshold,
            embedding_model=self.embedding_service.model_name,
            llm_provider=llm_provider,
            llm_model=effective_model,
        )

        if detect_prompt_injection(question):
            logger.warning("Prompt injection pattern detected in user query; treating strictly as question.")

        retrieval = self.retriever.retrieve(
            query=question,
            vector_store=vector_store,
            chunk_records=chunks,
            top_k=effective_top_k,
            min_similarity_threshold=effective_threshold,
            retrieval_mode=retrieval_mode,
            allowed_document_ids=allowed_document_ids,
        )

        citations: List[CitationItem] = [
            CitationItem(
                document_id=rc.document_id,
                filename=rc.filename,
                page_number=rc.page_number,
                similarity_score=rc.similarity_score,
                bm25_score=rc.bm25_score,
                match_source=rc.match_source,
                score_label=rc.score_label,
                excerpt=rc.excerpt,
                chunk_id=rc.chunk_id,
            )
            for rc in retrieval.chunks
        ]

        fast_result: RAGAnswerResult | None = None
        has_active_key = bool((custom_api_key or "").strip()) or (
            llm_provider == "gemini" and self.llm_client.is_configured
        )
        if (not chunks or vector_store.total_vectors == 0) and not has_active_key:
            total_ms = round((time.perf_counter() - t_start) * 1000.0, 2)
            telemetry = PipelineTelemetry(
                chunk_sizes=[],
                avg_chunk_tokens=0.0,
                embedding_dimensions=self.embedding_service.dimension if self.embedding_service.is_loaded else 384,
                indexed_vectors=0,
                retrieval_config=retrieval_config,
                retrieved_chunks=[],
                similarity_scores=[],
                retrieval_time_ms=retrieval.retrieval_time_ms,
                llm_time_ms=0.0,
                total_time_ms=total_ms,
            )
            fast_result = RAGAnswerResult(
                answer=(
                    "Hello! I'm **DocuMind AI**. Upload one or more PDFs on the left (or click **Try sample**) "
                    "for page-cited answers, or add an API key in **Model Settings** to chat directly."
                ),
                grounded=False,
                insufficient_evidence=True,
                evidence_note="No documents indexed in this session.",
                citations=[],
                telemetry=telemetry,
            )
        elif retrieval.insufficient_evidence:
            return retrieval, citations, retrieval_config, chunk_sizes, avg_tokens, effective_threshold, fast_result

        return retrieval, citations, retrieval_config, chunk_sizes, avg_tokens, effective_threshold, fast_result

    def _select_prompts(
        self,
        question: str,
        retrieval: Any,
        history: Sequence[ChatHistoryItem] | None,
        has_documents: bool = True,
    ) -> tuple[str, str, bool]:
        if retrieval.insufficient_evidence:
            return (
                build_general_fallback_system_instruction(has_documents=has_documents),
                build_general_fallback_prompt(
                    question=question,
                    history=history,
                    max_history_turns=self.max_history_turns,
                    has_documents=has_documents,
                ),
                True,
            )
        return (
            build_system_instruction(),
            build_grounded_prompt(
                question=question,
                retrieved_chunks=retrieval.chunks,
                history=history,
                max_history_turns=self.max_history_turns,
            ),
            False,
        )

    def _build_final_result(
        self,
        llm_text: str,
        llm_time_ms: float,
        retrieval: Any,
        citations: List[CitationItem],
        retrieval_config: RetrievalConfig,
        chunk_sizes: List[int],
        avg_tokens: float,
        effective_threshold: float,
        used_general_fallback: bool,
        vector_store: FaissVectorStore,
        retrieval_mode: str,
        t_start: float,
    ) -> RAGAnswerResult:
        lower_ans = llm_text.lower()
        model_abstained = (
            "do not contain enough information" in lower_ans
            or "do not cover" in lower_ans
            or "general ai knowledge" in lower_ans
            or "not mentioned in the uploaded documents" in lower_ans
            or "cannot answer this question from the provided" in lower_ans
        )

        total_ms = round((time.perf_counter() - t_start) * 1000.0, 2)
        telemetry = PipelineTelemetry(
            chunk_sizes=chunk_sizes,
            avg_chunk_tokens=avg_tokens,
            embedding_dimensions=vector_store.dimension,
            indexed_vectors=vector_store.total_vectors,
            retrieval_config=retrieval_config,
            retrieved_chunks=retrieval.chunks,
            similarity_scores=[rc.similarity_score for rc in retrieval.chunks],
            retrieval_time_ms=retrieval.retrieval_time_ms,
            llm_time_ms=llm_time_ms,
            total_time_ms=total_ms,
        )

        out_of_pdf = used_general_fallback or model_abstained
        if used_general_fallback:
            evidence_note = (
                "No PDFs uploaded yet. Answered via AI assistant."
                if vector_store.total_vectors == 0
                else (
                    f"Top retrieved similarity ({retrieval.top_score:.3f}) is below threshold "
                    f"({effective_threshold:.2f}). Answered via AI general knowledge (outside uploaded PDFs)."
                )
            )
        elif model_abstained:
            evidence_note = "Retrieved passages lacked an exact answer; AI model supplemented from general knowledge."
        elif retrieval.lexical_rescue_triggered:
            evidence_note = (
                f"BM25 exact keyword match boosted retrieval alongside semantic search "
                f"(cosine {retrieval.top_score:.3f}, BM25 {retrieval.top_bm25_score:.2f})."
            )
        else:
            evidence_note = (
                f"Answer synthesized from {len(retrieval.chunks)} {retrieval_mode} chunk(s) "
                f"(top cosine {retrieval.top_score:.3f})."
            )

        return RAGAnswerResult(
            answer=llm_text,
            grounded=not out_of_pdf,
            insufficient_evidence=out_of_pdf,
            evidence_note=evidence_note,
            citations=citations,
            telemetry=telemetry,
        )

    def answer_question(
        self,
        question: str,
        vector_store: FaissVectorStore,
        chunks: Sequence[ChunkRecord],
        documents: Sequence[DocumentRecord],
        history: Sequence[ChatHistoryItem] | None = None,
        top_k: int | None = None,
        min_similarity_threshold: float | None = None,
        retrieval_mode: str = "hybrid",
        llm_provider: str = "gemini",
        llm_model: str | None = None,
        custom_api_key: str | None = None,
        llm_base_url: str | None = None,
        allowed_document_ids: Sequence[str] | None = None,
    ) -> RAGAnswerResult:
        """Retrieve relevant chunks and generate a grounded or AI-fallback answer."""
        t_start = time.perf_counter()
        retrieval, citations, retrieval_config, chunk_sizes, avg_tokens, effective_threshold, fast_result = (
            self._prepare_retrieval(
                question=question,
                vector_store=vector_store,
                chunks=chunks,
                documents=documents,
                top_k=top_k,
                min_similarity_threshold=min_similarity_threshold,
                retrieval_mode=retrieval_mode,
                llm_provider=llm_provider,
                llm_model=llm_model,
                t_start=t_start,
                allowed_document_ids=allowed_document_ids,
                custom_api_key=custom_api_key,
            )
        )
        if fast_result is not None:
            return fast_result

        has_docs = bool(chunks)
        system_instruction, prompt, used_general_fallback = self._select_prompts(
            question, retrieval, history, has_documents=has_docs
        )
        llm_result = self.llm_client.generate_answer(
            system_instruction=system_instruction,
            prompt=prompt,
            provider=llm_provider,
            model_override=retrieval_config.llm_model,
            custom_api_key=custom_api_key,
            base_url=llm_base_url,
        )
        return self._build_final_result(
            llm_text=llm_result.text,
            llm_time_ms=llm_result.llm_time_ms,
            retrieval=retrieval,
            citations=citations,
            retrieval_config=retrieval_config,
            chunk_sizes=chunk_sizes,
            avg_tokens=avg_tokens,
            effective_threshold=effective_threshold,
            used_general_fallback=used_general_fallback,
            vector_store=vector_store,
            retrieval_mode=retrieval_mode,
            t_start=t_start,
        )

    def stream_question(
        self,
        question: str,
        vector_store: FaissVectorStore,
        chunks: Sequence[ChunkRecord],
        documents: Sequence[DocumentRecord],
        history: Sequence[ChatHistoryItem] | None = None,
        top_k: int | None = None,
        min_similarity_threshold: float | None = None,
        retrieval_mode: str = "hybrid",
        llm_provider: str = "gemini",
        llm_model: str | None = None,
        custom_api_key: str | None = None,
        llm_base_url: str | None = None,
        allowed_document_ids: Sequence[str] | None = None,
    ) -> Iterator[dict[str, Any]]:
        """Yield immediate retrieval metadata followed by streaming answer deltas and final result."""
        t_start = time.perf_counter()
        retrieval, citations, retrieval_config, chunk_sizes, avg_tokens, effective_threshold, fast_result = (
            self._prepare_retrieval(
                question=question,
                vector_store=vector_store,
                chunks=chunks,
                documents=documents,
                top_k=top_k,
                min_similarity_threshold=min_similarity_threshold,
                retrieval_mode=retrieval_mode,
                llm_provider=llm_provider,
                llm_model=llm_model,
                t_start=t_start,
                allowed_document_ids=allowed_document_ids,
                custom_api_key=custom_api_key,
            )
        )
        if fast_result is not None:
            yield {
                "type": "meta",
                "citations": fast_result.citations,
                "insufficient_evidence": fast_result.insufficient_evidence,
                "evidence_note": fast_result.evidence_note,
                "retrieval_time_ms": fast_result.telemetry.retrieval_time_ms,
            }
            yield {"type": "done", "result": fast_result}
            return

        has_docs = bool(chunks)
        system_instruction, prompt, used_general_fallback = self._select_prompts(
            question, retrieval, history, has_documents=has_docs
        )
        if used_general_fallback:
            prelim_note = (
                "No PDFs uploaded yet. Answered via AI assistant."
                if not has_docs
                else (
                    f"Top retrieved similarity ({retrieval.top_score:.3f}) is below threshold "
                    f"({effective_threshold:.2f}). Answering via AI general knowledge (outside uploaded PDFs)."
                )
            )
        elif retrieval.lexical_rescue_triggered:
            prelim_note = (
                f"BM25 exact keyword match boosted retrieval alongside semantic search "
                f"(cosine {retrieval.top_score:.3f}, BM25 {retrieval.top_bm25_score:.2f})."
            )
        else:
            prelim_note = (
                f"Retrieved {len(retrieval.chunks)} {retrieval_mode} chunk(s) "
                f"(top cosine {retrieval.top_score:.3f})."
            )

        yield {
            "type": "meta",
            "citations": citations,
            "insufficient_evidence": used_general_fallback,
            "evidence_note": prelim_note,
            "retrieval_time_ms": retrieval.retrieval_time_ms,
        }

        final_llm_result = None
        for piece, done_res in self.llm_client.stream_answer(
            system_instruction=system_instruction,
            prompt=prompt,
            provider=llm_provider,
            model_override=retrieval_config.llm_model,
            custom_api_key=custom_api_key,
            base_url=llm_base_url,
        ):
            if piece:
                yield {"type": "delta", "text": piece}
            if done_res is not None:
                final_llm_result = done_res

        assert final_llm_result is not None
        final_result = self._build_final_result(
            llm_text=final_llm_result.text,
            llm_time_ms=final_llm_result.llm_time_ms,
            retrieval=retrieval,
            citations=citations,
            retrieval_config=retrieval_config,
            chunk_sizes=chunk_sizes,
            avg_tokens=avg_tokens,
            effective_threshold=effective_threshold,
            used_general_fallback=used_general_fallback,
            vector_store=vector_store,
            retrieval_mode=retrieval_mode,
            t_start=t_start,
        )
        yield {"type": "done", "result": final_result}
