# DocuMind AI — Code Walkthrough

This walkthrough explains every module in plain English so you can confidently present and defend every line of code.

---

## 1. Configuration & Schemas

- **[`backend/app/config.py`](../backend/app/config.py)**: Loads `.env` / `backend/.env` with `python-dotenv` (`override=False` so container/OS env vars always win) and populates a cached `Settings` Pydantic model (`GEMINI_API_KEY`, `GEMINI_MODEL`, `EMBEDDING_MODEL`, `DEFAULT_CHUNK_SIZE=500`, `DEFAULT_CHUNK_OVERLAP=100`, `DEFAULT_TOP_K=5`, `MIN_SIMILARITY_THRESHOLD=0.22`, upload caps, rate limits, CORS origins).
- **[`backend/app/models/schemas.py`](../backend/app/models/schemas.py)**: Defines strongly typed Pydantic v2 schemas for documents, chunks, retrieved chunks, citations, `PipelineTelemetry`, chat history, and API request/response payloads. `ChatRequest` trims whitespace and enforces `1 <= top_k <= 20`.

---

## 2. Modular RAG Pipeline (`backend/app/rag/`)

1. **[`pdf_processor.py`](../backend/app/rag/pdf_processor.py)**:
   - `sanitize_filename()` strips directory paths and unsafe characters.
   - `validate_pdf_bytes()` verifies `.pdf` extension, non-empty payload, `<= max_upload_bytes`, and `%PDF-` magic bytes.
   - `extract_pdf_pages()` opens the PDF stream in memory with `pymupdf.open()`, rejects encrypted or zero-text scanned PDFs, normalizes whitespace, and preserves 1-indexed `page_number`.

2. **[`chunker.py`](../backend/app/rag/chunker.py)**:
   - `chunk_text()` uses a sliding window over `\S+` tokens with `step = chunk_size - chunk_overlap`. With defaults (`500` size, `100` overlap), consecutive chunks share `100` tokens so concepts split across boundaries remain intact.
   - `chunk_document()` attaches `document_id`, `filename`, `page_number`, exact `token_count`, concise `excerpt`, and `injection_flagged`.

3. **[`embeddings.py`](../backend/app/rag/embeddings.py)**:
   - `EmbeddingService` lazily initializes `SentenceTransformer("all-MiniLM-L6-v2")` behind a `threading.Lock` (checking `local_files_only=True` first to avoid unnecessary Hub network calls when cached).
   - `embed_texts()` and `embed_query()` pass `normalize_embeddings=True` and cast to `np.float32`, yielding `(N, 384)` unit-length vectors.

4. **[`vector_store.py`](../backend/app/rag/vector_store.py)**:
   - `FaissVectorStore` wraps `faiss.IndexFlatIP(dimension=384)`.
   - `from_embeddings()` builds an exact inner-product index directly from validated `float32` numpy arrays — avoiding unsafe deserialization of untrusted `.faiss` files.

5. **[`retriever.py`](../backend/app/rag/retriever.py)**:
   - `DocumentRetriever.retrieve()` measures wall-clock latency via `time.perf_counter()`, embeds the query, searches FAISS for `top_k` hits, maps scores to `High` (`>= 0.55`), `Moderate` (`>= 0.35`), or `Low` (`< 0.35`), and sets `insufficient_evidence = top_score < min_similarity_threshold`.

6. **[`prompt_builder.py`](../backend/app/rag/prompt_builder.py)**:
   - `detect_prompt_injection()` checks regex patterns for override/exfiltration directives.
   - `sanitize_untrusted_text()` escapes spoofed `<system>` / `</retrieved_context>` tags.
   - `build_system_instruction()` & `build_grounded_prompt()` isolate retrieved excerpts inside `<retrieved_context>` data tags and include recent conversation history.

7. **[`llm_client.py`](../backend/app/rag/llm_client.py)**:
   - `GeminiLLMClient` uses `from google import genai` and `types.HttpOptions(timeout=timeout_seconds * 1000)`.
   - Maps `genai_errors.APIError` into `MissingAPIKeyError` (`503`), `QuotaExhaustedError` (`429`), `LLMTimeoutError` (`504`), or `LLMServiceError` (`502`).

8. **[`pipeline.py`](../backend/app/rag/pipeline.py)**:
   - `RAGPipeline` exposes `ingest_pdf()` and `answer_question()`, returning `PipelineTelemetry` calculated strictly from actual runtime execution.

---

## 3. Session Isolation & FastAPI Layer

- **[`backend/app/services/security.py`](../backend/app/services/security.py)**: Strict UUID validation (`resolve_session_id`) + thread-safe `SlidingWindowRateLimiter`.
- **[`backend/app/services/session_store.py`](../backend/app/services/session_store.py)**: `SessionStore` maintains isolated `SessionWorkspace` instances keyed by UUID, persists `state.json` + `embeddings.npy` (`allow_pickle=False`) atomically via temp-file replacement, rebuilds FAISS on document deletion or cold load, and expires idle sessions past `SESSION_TTL_SECONDS`.
- **[`backend/app/api/routes.py`](../backend/app/api/routes.py)** & **[`backend/app/main.py`](../backend/app/main.py)**: Exposes all REST endpoints, CORS middleware, and global unhandled exception logging.

---

## 4. Frontend & Streamlit Layer

- **[`frontend/src/lib/api.ts`](../frontend/src/lib/api.ts)**: Manages per-browser `localStorage` UUID session ID (`documind_session_id`), sends `X-Session-ID` on every call, and surfaces backend error `detail` cleanly.
- **[`frontend/src/app/page.tsx`](../frontend/src/app/page.tsx)**: Coordinates the 3-pane SaaS workspace (`DocumentSidebar`, `ChatWorkspace`, collapsible `SourcePanel`).
- **[`frontend/src/components/pipeline-inspector.tsx`](../frontend/src/components/pipeline-inspector.tsx)**: Renders measured chunk sizes, `384-d` dim, vector count, retrieval latency, Gemini latency, and scored retrieved chunks.
- **[`frontend/src/app/how-it-works/page.tsx`](../frontend/src/app/how-it-works/page.tsx)**: Interactive 8-stage architecture explainer + live session telemetry + plain-English glossary.
- **[`streamlit_app/app.py`](../streamlit_app/app.py)**: Imports `backend.app.*` directly and caches `EmbeddingService` & `SessionStore` via `@st.cache_resource`.
