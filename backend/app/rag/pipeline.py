"""End-to-end RAG pipeline orchestrator."""

from __future__ import annotations

import logging
import time
import uuid
from dataclasses import dataclass
from typing import List, Sequence

import numpy as np

from backend.app.models.schemas import (
    ChatHistoryItem,
    ChunkRecord,
    CitationItem,
    DocumentRecord,
    PipelineTelemetry,
    RetrievalConfig,
)
from backend.app.rag.chunker import chunk_document
from backend.app.rag.embeddings import EmbeddingService
from backend.app.rag.llm_client import GeminiLLMClient
from backend.app.rag.pdf_processor import extract_pdf_pages
from backend.app.rag.prompt_builder import (
    build_grounded_prompt,
    build_system_instruction,
    detect_prompt_injection,
)
from backend.app.rag.retriever import DocumentRetriever
from backend.app.rag.vector_store import FaissVectorStore

logger = logging.getLogger("documind.pipeline")


@dataclass(frozen=True)
class IngestedDocumentData:
    document: DocumentRecord
    chunks: List[ChunkRecord]
    embeddings: np.ndarray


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
    ) -> IngestedDocumentData:
        """Validate, extract, chunk, and embed a single PDF document."""
        c_size = chunk_size if chunk_size is not None else self.default_chunk_size
        c_overlap = chunk_overlap if chunk_overlap is not None else self.default_chunk_overlap

        extracted = extract_pdf_pages(
            raw_bytes=raw_bytes,
            filename=filename,
            max_upload_bytes=self.max_upload_bytes,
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
        return IngestedDocumentData(document=doc_record, chunks=chunks, embeddings=vectors)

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
    ) -> RAGAnswerResult:
        """Retrieve relevant chunks and generate a grounded answer via the selected LLM provider."""
        t_start = time.perf_counter()
        effective_top_k = top_k if top_k is not None else self.default_top_k
        effective_threshold = (
            min_similarity_threshold
            if min_similarity_threshold is not None
            else self.min_similarity_threshold
        )

        # Compute actual session chunk statistics for pipeline inspector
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

        # If there are no documents indexed at all, return deterministic guidance without calling LLM
        if not chunks or vector_store.total_vectors == 0:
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
            return RAGAnswerResult(
                answer=(
                    "No PDF documents are currently indexed in your session. "
                    "Please upload a PDF or click **Load Sample Document** to start asking questions."
                ),
                grounded=False,
                insufficient_evidence=True,
                evidence_note="No documents indexed in this session.",
                citations=[],
                telemetry=telemetry,
            )

        # If similarity is below minimum threshold, refuse cleanly WITHOUT hallucinating
        if retrieval.insufficient_evidence:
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
                llm_time_ms=0.0,
                total_time_ms=total_ms,
            )
            return RAGAnswerResult(
                answer=(
                    "The uploaded documents do not contain enough relevant information to answer this question "
                    f"(highest cosine similarity was `{retrieval.top_score:.3f}`, below the grounding threshold "
                    f"`{effective_threshold:.2f}`). Try rephrasing your question or uploading a document that covers this topic."
                ),
                grounded=False,
                insufficient_evidence=True,
                evidence_note=(
                    f"Top retrieved similarity ({retrieval.top_score:.3f}) is below the minimum "
                    f"grounding threshold ({effective_threshold:.2f}). LLM synthesis skipped to prevent hallucination."
                ),
                citations=citations,
                telemetry=telemetry,
            )

        # Otherwise build grounded prompt and call Gemini API
        system_instruction = build_system_instruction()
        prompt = build_grounded_prompt(
            question=question,
            retrieved_chunks=retrieval.chunks,
            history=history,
            max_history_turns=self.max_history_turns,
        )
        llm_result = self.llm_client.generate_answer(
            system_instruction=system_instruction,
            prompt=prompt,
            provider=llm_provider,
            model_override=effective_model,
            custom_api_key=custom_api_key,
            base_url=llm_base_url,
        )

        # Also inspect if Gemini itself reported insufficient information
        lower_ans = llm_result.text.lower()
        model_abstained = (
            "do not contain enough information" in lower_ans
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
            llm_time_ms=llm_result.llm_time_ms,
            total_time_ms=total_ms,
        )

        if model_abstained:
            evidence_note = "Model indicated the retrieved passages lack a direct answer."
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
            answer=llm_result.text,
            grounded=not model_abstained,
            insufficient_evidence=model_abstained,
            evidence_note=evidence_note,
            citations=citations,
            telemetry=telemetry,
        )
