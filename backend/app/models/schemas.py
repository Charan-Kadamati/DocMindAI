"""Pydantic schemas for DocuMind AI API and RAG pipeline."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import List, Optional

from pydantic import BaseModel, Field, field_validator


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class DocumentRecord(BaseModel):
    document_id: str
    filename: str
    file_size_bytes: int
    page_count: int
    chunk_count: int
    chunk_size: int
    chunk_overlap: int
    uploaded_at: str = Field(default_factory=utc_now_iso)
    is_sample: bool = False


class ChunkRecord(BaseModel):
    chunk_id: str
    document_id: str
    filename: str
    page_number: int
    chunk_index: int
    token_count: int
    char_count: int
    text: str
    excerpt: str
    injection_flagged: bool = False


class RetrievedChunk(BaseModel):
    chunk_id: str
    document_id: str
    filename: str
    page_number: int
    similarity_score: float = Field(..., ge=-1.0, le=1.0)
    bm25_score: float = Field(default=0.0, ge=0.0, le=1.0)
    rrf_score: float = Field(default=0.0, ge=0.0)
    match_source: str = "semantic"
    score_label: str
    score_explanation: str
    token_count: int
    text: str
    excerpt: str
    injection_flagged: bool = False


class CitationItem(BaseModel):
    document_id: str
    filename: str
    page_number: int
    similarity_score: float
    bm25_score: float = 0.0
    match_source: str = "semantic"
    score_label: str
    excerpt: str
    chunk_id: str


class RetrievalConfig(BaseModel):
    chunk_size: int
    chunk_overlap: int
    top_k: int
    retrieval_mode: str = "hybrid"
    min_similarity_threshold: float
    embedding_model: str
    llm_provider: str = "gemini"
    llm_model: str


class PipelineTelemetry(BaseModel):
    chunk_sizes: List[int]
    avg_chunk_tokens: float
    embedding_dimensions: int
    indexed_vectors: int
    retrieval_config: RetrievalConfig
    retrieved_chunks: List[RetrievedChunk]
    similarity_scores: List[float]
    retrieval_time_ms: float
    llm_time_ms: float
    total_time_ms: float


class ChatHistoryItem(BaseModel):
    id: str
    role: str
    content: str
    timestamp: str = Field(default_factory=utc_now_iso)
    citations: List[CitationItem] = Field(default_factory=list)
    grounded: bool = True
    insufficient_evidence: bool = False
    telemetry: Optional[PipelineTelemetry] = None


class UploadResponse(BaseModel):
    session_id: str
    uploaded_documents: List[DocumentRecord]
    total_documents: int
    total_pages: int
    total_chunks: int
    processing_time_ms: float
    warnings: List[str] = Field(default_factory=list)
    suggested_questions: List[str] = Field(default_factory=list)


class DocumentListResponse(BaseModel):
    session_id: str
    documents: List[DocumentRecord]
    total_documents: int
    total_pages: int
    total_chunks: int
    embedding_dimensions: int
    indexed_vectors: int
    chat_history: List[ChatHistoryItem] = Field(default_factory=list)
    suggested_questions: List[str] = Field(default_factory=list)


class DeleteDocumentResponse(BaseModel):
    session_id: str
    deleted_document_id: str
    deleted_filename: str
    total_documents: int
    total_pages: int
    total_chunks: int
    indexed_vectors: int
    suggested_questions: List[str] = Field(default_factory=list)


class SuggestionsRefreshResponse(BaseModel):
    session_id: str
    suggested_questions: List[str] = Field(default_factory=list)


class ChatRequest(BaseModel):
    question: str = Field(..., min_length=1, max_length=2000)
    top_k: Optional[int] = Field(default=None, ge=1, le=20)
    min_similarity_threshold: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    retrieval_mode: Optional[str] = Field(default="hybrid")
    document_ids: Optional[List[str]] = Field(default=None, max_length=20)
    llm_provider: Optional[str] = Field(default="gemini")
    llm_model: Optional[str] = Field(default=None, max_length=120)
    llm_base_url: Optional[str] = Field(default=None, max_length=300)

    @field_validator("llm_provider")
    @classmethod
    def validate_llm_provider(cls, value: Optional[str]) -> str:
        provider = (value or "gemini").strip().lower()
        if provider not in {"gemini", "openai", "anthropic", "openai_compatible"}:
            raise ValueError("Unsupported llm_provider.")
        return provider

    @field_validator("retrieval_mode")
    @classmethod
    def validate_retrieval_mode(cls, value: Optional[str]) -> str:
        mode = (value or "hybrid").strip().lower()
        if mode not in {"hybrid", "semantic"}:
            raise ValueError("retrieval_mode must be 'hybrid' or 'semantic'.")
        return mode

    @field_validator("question")
    @classmethod
    def strip_and_validate_question(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Question cannot be empty or whitespace only.")
        return cleaned


class VerifyLLMRequest(BaseModel):
    llm_provider: str = "gemini"
    llm_model: Optional[str] = Field(default=None, max_length=120)
    llm_base_url: Optional[str] = Field(default=None, max_length=300)

    @field_validator("llm_provider")
    @classmethod
    def validate_provider(cls, value: str) -> str:
        provider = (value or "gemini").strip().lower()
        if provider not in {"gemini", "openai", "anthropic", "openai_compatible"}:
            raise ValueError("Unsupported llm_provider.")
        return provider


class VerifyLLMResponse(BaseModel):
    ok: bool
    provider: str
    model: str
    latency_ms: float
    message: str


class ChatResponse(BaseModel):
    session_id: str
    question: str
    answer: str
    grounded: bool
    insufficient_evidence: bool
    evidence_note: str
    citations: List[CitationItem]
    telemetry: PipelineTelemetry
    history: List[ChatHistoryItem]


class SessionResetResponse(BaseModel):
    session_id: str
    status: str
    message: str


class HealthResponse(BaseModel):
    status: str
    service: str
    version: str
    embedding_model: str
    embedding_loaded: bool
    llm_model: str
    gemini_configured: bool
    active_sessions: int
    timestamp: str = Field(default_factory=utc_now_iso)


class SampleMetadataResponse(BaseModel):
    filename: str
    available: bool
    suggested_questions: List[str]
