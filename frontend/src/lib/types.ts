export type RetrievalMode = "hybrid" | "semantic";
export type LLMProvider = "gemini" | "openai" | "anthropic" | "openai_compatible";

export interface LLMConfig {
  provider: LLMProvider;
  model: string;
  customApiKey: string;
  baseUrl?: string;
}

export interface VerifyLLMResponse {
  ok: boolean;
  provider: string;
  model: string;
  latency_ms: number;
  message: string;
}

export interface DocumentRecord {
  document_id: string;
  filename: string;
  file_size_bytes: number;
  page_count: number;
  chunk_count: number;
  chunk_size: number;
  chunk_overlap: number;
  uploaded_at: string;
  is_sample: boolean;
}

export interface RetrievedChunk {
  chunk_id: string;
  document_id: string;
  filename: string;
  page_number: number;
  similarity_score: number;
  bm25_score: number;
  rrf_score: number;
  match_source: string;
  score_label: string;
  score_explanation: string;
  token_count: number;
  text: string;
  excerpt: string;
  injection_flagged: boolean;
}

export interface CitationItem {
  document_id: string;
  filename: string;
  page_number: number;
  similarity_score: number;
  bm25_score: number;
  match_source: string;
  score_label: string;
  excerpt: string;
  chunk_id: string;
}

export interface RetrievalConfig {
  chunk_size: number;
  chunk_overlap: number;
  top_k: number;
  retrieval_mode: RetrievalMode;
  min_similarity_threshold: number;
  embedding_model: string;
  llm_provider: LLMProvider;
  llm_model: string;
}

export interface PipelineTelemetry {
  chunk_sizes: number[];
  avg_chunk_tokens: number;
  embedding_dimensions: number;
  indexed_vectors: number;
  retrieval_config: RetrievalConfig;
  retrieved_chunks: RetrievedChunk[];
  similarity_scores: number[];
  retrieval_time_ms: number;
  llm_time_ms: number;
  total_time_ms: number;
}

export interface ChatHistoryItem {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: string;
  citations: CitationItem[];
  grounded: boolean;
  insufficient_evidence: boolean;
  telemetry?: PipelineTelemetry | null;
}

export interface DocumentListResponse {
  session_id: string;
  documents: DocumentRecord[];
  total_documents: number;
  total_pages: number;
  total_chunks: number;
  embedding_dimensions: number;
  indexed_vectors: number;
  chat_history: ChatHistoryItem[];
  suggested_questions: string[];
}

export interface UploadResponse {
  session_id: string;
  uploaded_documents: DocumentRecord[];
  total_documents: number;
  total_pages: number;
  total_chunks: number;
  processing_time_ms: number;
  warnings: string[];
  suggested_questions: string[];
}

export interface ChatResponse {
  session_id: string;
  question: string;
  answer: string;
  grounded: boolean;
  insufficient_evidence: boolean;
  evidence_note: string;
  citations: CitationItem[];
  telemetry: PipelineTelemetry;
  history: ChatHistoryItem[];
}

export interface SampleMetadataResponse {
  filename: string;
  available: boolean;
  suggested_questions: string[];
}

export interface HealthResponse {
  status: string;
  service: string;
  version: string;
  embedding_model: string;
  embedding_loaded: boolean;
  llm_model: string;
  gemini_configured: boolean;
  active_sessions: number;
  timestamp: string;
}
