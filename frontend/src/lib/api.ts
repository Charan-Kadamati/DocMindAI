import type {
  ChatResponse,
  CitationItem,
  DocumentListResponse,
  HealthResponse,
  LLMConfig,
  RetrievalMode,
  SampleMetadataResponse,
  UploadResponse,
  VerifyLLMResponse,
} from "./types";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, "") || "";

const SESSION_STORAGE_KEY = "documind_session_id";

function generateUuidV4(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function getOrCreateSessionId(): string {
  if (typeof window === "undefined") {
    return "";
  }
  const existing = window.localStorage.getItem(SESSION_STORAGE_KEY);
  if (existing && /^[0-9a-f-]{36}$/i.test(existing)) {
    return existing;
  }
  const fresh = generateUuidV4();
  window.localStorage.setItem(SESSION_STORAGE_KEY, fresh);
  return fresh;
}

export function rotateSessionId(): string {
  const fresh = generateUuidV4();
  if (typeof window !== "undefined") {
    window.localStorage.setItem(SESSION_STORAGE_KEY, fresh);
  }
  return fresh;
}

async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const sessionId = getOrCreateSessionId();
  const headers = new Headers(init.headers || {});
  if (sessionId) {
    headers.set("X-Session-ID", sessionId);
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      headers,
    });
  } catch {
    throw new Error(
      `Cannot reach DocuMind AI backend at ${API_BASE_URL || "same-origin /api proxy"}. Ensure the FastAPI server is running.`
    );
  }

  const returnedSid = response.headers.get("X-Session-ID");
  if (returnedSid && typeof window !== "undefined") {
    window.localStorage.setItem(SESSION_STORAGE_KEY, returnedSid);
  }

  if (!response.ok) {
    let detail = `Request failed with HTTP ${response.status}`;
    try {
      const errBody = await response.json();
      if (typeof errBody?.detail === "string") {
        detail = errBody.detail;
      }
    } catch {
      // ignore non-JSON error body
    }
    throw new Error(detail);
  }

  return (await response.json()) as T;
}

export async function fetchHealth(): Promise<HealthResponse> {
  return apiFetch<HealthResponse>("/api/health");
}

export async function fetchSampleMetadata(): Promise<SampleMetadataResponse> {
  return apiFetch<SampleMetadataResponse>("/api/sample");
}

export async function fetchSessionState(): Promise<DocumentListResponse> {
  return apiFetch<DocumentListResponse>("/api/documents");
}

export async function uploadPdfs(
  files: File[],
  chunkSize: number,
  chunkOverlap: number,
  llmConfig?: LLMConfig
): Promise<UploadResponse> {
  const formData = new FormData();
  for (const file of files) {
    formData.append("files", file);
  }
  formData.append("chunk_size", String(chunkSize));
  formData.append("chunk_overlap", String(chunkOverlap));
  if (llmConfig) {
    formData.append("llm_provider", llmConfig.provider);
    if (llmConfig.model.trim()) {
      formData.append("llm_model", llmConfig.model.trim());
    }
    if (llmConfig.provider === "openai_compatible" && llmConfig.baseUrl?.trim()) {
      formData.append("llm_base_url", llmConfig.baseUrl.trim());
    }
  }

  const headers: Record<string, string> = {};
  if (llmConfig?.customApiKey.trim()) {
    headers["X-LLM-API-Key"] = llmConfig.customApiKey.trim();
  }

  return apiFetch<UploadResponse>("/api/documents/upload", {
    method: "POST",
    headers,
    body: formData,
  });
}

export async function refreshSuggestions(llmConfig: LLMConfig): Promise<string[]> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (llmConfig.customApiKey.trim()) {
    headers["X-LLM-API-Key"] = llmConfig.customApiKey.trim();
  }
  const res = await apiFetch<{ suggested_questions: string[] }>("/api/documents/suggestions", {
    method: "POST",
    headers,
    body: JSON.stringify({
      llm_provider: llmConfig.provider,
      llm_model: llmConfig.model.trim() || undefined,
      llm_base_url:
        llmConfig.provider === "openai_compatible"
          ? llmConfig.baseUrl?.trim() || undefined
          : undefined,
    }),
  });
  return res.suggested_questions;
}

export async function loadSamplePdf(
  chunkSize: number,
  chunkOverlap: number
): Promise<UploadResponse> {
  const params = new URLSearchParams({
    chunk_size: String(chunkSize),
    chunk_overlap: String(chunkOverlap),
  });
  return apiFetch<UploadResponse>(`/api/documents/sample?${params.toString()}`, {
    method: "POST",
  });
}

export async function deleteDocument(documentId: string): Promise<void> {
  await apiFetch(`/api/documents/${encodeURIComponent(documentId)}`, {
    method: "DELETE",
  });
}

export async function fetchPdfPageBlobUrl(
  documentId: string,
  pageNumber: number,
  highlight?: string
): Promise<string> {
  const sessionId = getOrCreateSessionId();
  const headers = new Headers();
  if (sessionId) {
    headers.set("X-Session-ID", sessionId);
  }
  const params = new URLSearchParams();
  if (highlight && highlight.trim()) {
    params.set("highlight", highlight.trim().slice(0, 260));
  }
  const qs = params.toString();
  const url = `${API_BASE_URL}/api/documents/${encodeURIComponent(documentId)}/page/${pageNumber}${
    qs ? `?${qs}` : ""
  }`;

  const response = await fetch(url, { headers });
  if (!response.ok) {
    let detail = `Failed to render PDF page (HTTP ${response.status})`;
    try {
      const errBody = await response.json();
      if (typeof errBody?.detail === "string") {
        detail = errBody.detail;
      }
    } catch {
      // ignore non-JSON error body
    }
    throw new Error(detail);
  }

  const blob = await response.blob();
  return URL.createObjectURL(blob);
}

export async function askQuestion(
  question: string,
  topK: number,
  retrievalMode: RetrievalMode = "hybrid",
  llmConfig?: LLMConfig,
  documentIds?: string[] | null
): Promise<ChatResponse> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (llmConfig?.customApiKey.trim()) {
    headers["X-LLM-API-Key"] = llmConfig.customApiKey.trim();
  }

  return apiFetch<ChatResponse>("/api/chat", {
    method: "POST",
    headers,
    body: JSON.stringify({
      question,
      top_k: topK,
      retrieval_mode: retrievalMode,
      document_ids: documentIds && documentIds.length > 0 ? documentIds : undefined,
      llm_provider: llmConfig?.provider || "gemini",
      llm_model: llmConfig?.model.trim() || undefined,
      llm_base_url:
        llmConfig?.provider === "openai_compatible"
          ? llmConfig.baseUrl?.trim() || undefined
          : undefined,
    }),
  });
}

export interface StreamMetaEvent {
  session_id: string;
  citations: CitationItem[];
  insufficient_evidence: boolean;
  evidence_note: string;
  retrieval_time_ms: number;
}

export async function askQuestionStream(
  question: string,
  topK: number,
  retrievalMode: RetrievalMode = "hybrid",
  llmConfig?: LLMConfig,
  callbacks?: {
    onMeta?: (meta: StreamMetaEvent) => void;
    onDelta?: (text: string) => void;
  },
  options?: {
    documentIds?: string[] | null;
    signal?: AbortSignal;
  }
): Promise<ChatResponse> {
  const sessionId = getOrCreateSessionId();
  const headers = new Headers({
    "Content-Type": "application/json",
  });
  if (sessionId) {
    headers.set("X-Session-ID", sessionId);
  }
  if (llmConfig?.customApiKey.trim()) {
    headers.set("X-LLM-API-Key", llmConfig.customApiKey.trim());
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}/api/chat/stream`, {
      method: "POST",
      headers,
      signal: options?.signal,
      body: JSON.stringify({
        question,
        top_k: topK,
        retrieval_mode: retrievalMode,
        document_ids:
          options?.documentIds && options.documentIds.length > 0 ? options.documentIds : undefined,
        llm_provider: llmConfig?.provider || "gemini",
        llm_model: llmConfig?.model.trim() || undefined,
        llm_base_url:
          llmConfig?.provider === "openai_compatible"
            ? llmConfig.baseUrl?.trim() || undefined
            : undefined,
      }),
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    throw new Error(
      `Cannot reach DocuMind AI backend at ${API_BASE_URL || "same-origin /api proxy"}. Ensure the FastAPI server is running.`
    );
  }

  const returnedSid = response.headers.get("X-Session-ID");
  if (returnedSid && typeof window !== "undefined") {
    window.localStorage.setItem(SESSION_STORAGE_KEY, returnedSid);
  }

  if (!response.ok) {
    let detail = `Request failed with HTTP ${response.status}`;
    try {
      const errBody = await response.json();
      if (typeof errBody?.detail === "string") {
        detail = errBody.detail;
      }
    } catch {
      // ignore non-JSON body
    }
    throw new Error(detail);
  }

  if (!response.body) {
    return askQuestion(question, topK, retrievalMode, llmConfig, options?.documentIds);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let finalResponse: ChatResponse | null = null;

  const processEventBlock = (block: string) => {
    const trimmed = block.trim();
    if (!trimmed) return;

    let eventName = "message";
    const dataLines: string[] = [];
    for (const rawLine of trimmed.split(/\r?\n/)) {
      if (rawLine.startsWith("event:")) {
        eventName = rawLine.slice(6).trim();
      } else if (rawLine.startsWith("data:")) {
        dataLines.push(rawLine.slice(5).trim());
      }
    }
    if (dataLines.length === 0) return;

    const payload = JSON.parse(dataLines.join("\n"));
    if (eventName === "meta") {
      callbacks?.onMeta?.(payload as StreamMetaEvent);
    } else if (eventName === "delta" && typeof payload.text === "string") {
      callbacks?.onDelta?.(payload.text);
    } else if (eventName === "done") {
      finalResponse = payload as ChatResponse;
    } else if (eventName === "error") {
      throw new Error(payload?.detail || "Streaming generation failed.");
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let sepIndex = buffer.search(/\r?\n\r?\n/);
    while (sepIndex !== -1) {
      const block = buffer.slice(0, sepIndex);
      const sepMatch = buffer.slice(sepIndex).match(/^\r?\n\r?\n/);
      buffer = buffer.slice(sepIndex + (sepMatch ? sepMatch[0].length : 2));
      processEventBlock(block);
      sepIndex = buffer.search(/\r?\n\r?\n/);
    }
  }

  if (buffer.trim()) {
    processEventBlock(buffer);
  }

  if (!finalResponse) {
    throw new Error("Stream ended before returning a complete response.");
  }
  return finalResponse;
}

export async function verifyLlmConnection(llmConfig: LLMConfig): Promise<VerifyLLMResponse> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (llmConfig.customApiKey.trim()) {
    headers["X-LLM-API-Key"] = llmConfig.customApiKey.trim();
  }

  return apiFetch<VerifyLLMResponse>("/api/llm/verify", {
    method: "POST",
    headers,
    body: JSON.stringify({
      llm_provider: llmConfig.provider,
      llm_model: llmConfig.model.trim() || undefined,
      llm_base_url:
        llmConfig.provider === "openai_compatible"
          ? llmConfig.baseUrl?.trim() || undefined
          : undefined,
    }),
  });
}

export async function clearConversation(): Promise<void> {
  await apiFetch("/api/session/clear-chat", { method: "POST" });
}

export async function resetSession(): Promise<void> {
  await apiFetch("/api/session/reset", { method: "POST" });
  rotateSessionId();
}
