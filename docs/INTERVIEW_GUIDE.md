# DocuMind AI — Technical Interview Guide (32 Q&A)

Prepared for **Tech Mahindra Digital Catalyst AI Engineer** and AI/ML portfolio technical interviews. Every answer references the actual implemented source files and design decisions in DocuMind AI.

---

## Section A: RAG Architecture & Design Choices

### 1. Walk me through the end-to-end RAG pipeline in DocuMind AI.
**Answer:**
1. **Upload & Validation** (`backend/app/api/routes.py`, `backend/app/rag/pdf_processor.py`): Checks `.pdf` extension, `<= 15 MB` size, `%PDF-` magic signature, and encryption status.
2. **Page-Aware Extraction** (`pdf_processor.py`): `pymupdf.open()` extracts text per page while retaining `filename` and 1-indexed `page_number`.
3. **Overlapping Chunking** (`backend/app/rag/chunker.py`): `chunk_document()` splits text into `500`-token windows with `100`-token overlap (`step = 400`).
4. **Embedding Generation** (`backend/app/rag/embeddings.py`): `SentenceTransformer("all-MiniLM-L6-v2")` encodes chunks into L2-normalized `384`-d `float32` vectors.
5. **Vector Indexing** (`backend/app/rag/vector_store.py`): `FaissVectorStore` inserts vectors into `faiss.IndexFlatIP(384)`.
6. **Query Retrieval** (`backend/app/rag/retriever.py`): Embeds the question with the same model, searches top-`k` (`5` default), and checks the `0.22` similarity threshold.
7. **Grounded Prompting & LLM Synthesis** (`prompt_builder.py`, `llm_client.py`): Wraps chunks in `<retrieved_context>` tags and calls Google Gemini via `google-genai` (`gemini-3.5-flash-lite`, `temperature=0.2`).

### 2. Why did you use RAG instead of fine-tuning an LLM on the documents?
**Answer:** Fine-tuning bakes static knowledge into weights, cannot support instant per-user PDF uploads, is expensive to retrain when documents change, and does not provide exact `[Filename, p. X]` citations. RAG dynamically retrieves fresh excerpts per session and supports zero-retraining document deletion (`DELETE /api/documents/{id}`).

### 3. Why did you choose FAISS (`IndexFlatIP`) over a cloud vector database like Pinecone or Chroma?
**Answer:** For a session-scoped document QA portfolio app with `<= 2,000` chunks per user session, `faiss.IndexFlatIP` provides exact (`100%` recall) sub-20ms in-memory vector search with zero external network hops, zero database provisioning cost, and complete per-session isolation. When scaling horizontally to millions of shared documents, `SessionStore` can be swapped for `pgvector` or Qdrant without changing `RAGPipeline`'s retrieval contract.

### 4. Why `IndexFlatIP` instead of `IndexFlatL2` or `IndexIVFFlat`?
**Answer:** Because `EmbeddingService` L2-normalizes every vector (`normalize_embeddings=True`), the inner product (`IP`) of two unit vectors equals their **cosine similarity**. `IndexFlatIP` avoids approximate quantization error of `IVFFlat` (which also requires training centroids on large datasets, unsuitable for a 5-page PDF) while directly returning cosine similarity scores in `[-1.0, 1.0]`.

### 5. Why did you select `all-MiniLM-L6-v2` as the embedding model?
**Answer:** `all-MiniLM-L6-v2` outputs compact `384`-dimensional vectors (half the RAM of `768`-d models like `all-mpnet-base-v2`), runs fast on CPU (`~18 ms` total retrieval including query embedding on our sample PDF), is widely supported by `sentence-transformers`, and balances semantic retrieval accuracy with container footprint (~90 MB weights).

### 6. Why must the query and document chunks be embedded by the exact same model?
**Answer:** Embedding spaces are model-specific latent geometries. If documents were embedded with `all-MiniLM-L6-v2` (`384`-d) and queries with another model, their coordinates would be misaligned (or incompatible dimensions), making cosine similarity meaningless. Both `ingest_pdf()` and `DocumentRetriever.retrieve()` call the same `EmbeddingService` instance.

---

## Section B: PDF Processing & Chunking Strategy

### 7. Why did you choose PyMuPDF (`import pymupdf`) over `pypdf`?
**Answer:** PyMuPDF wraps the MuPDF C library, giving fast extraction (`< 50 ms` for multi-page PDFs), clean handling of spacing/line breaks via `page.get_text("text")`, built-in encryption detection (`doc.is_encrypted`), and easy synthetic PDF generation for tests (`samples/generate_sample_pdf.py`).

### 8. How do you handle scanned or image-only PDFs?
**Answer:** In `backend/app/rag/pdf_processor.py`, `extract_pdf_pages()` inspects every page's extracted text. If all pages yield empty text (`not extracted_pages`), it raises `PDFValidationError` -> HTTP `400` explaining that scanned image-only PDFs without an OCR text layer are unsupported—never silently indexing zero vectors.

### 9. Explain your chunking strategy (`chunk_size=500`, `chunk_overlap=100`).
**Answer:** `backend/app/rag/chunker.py` tokenizes text deterministically via regex `\S+` and slides a window of `chunk_size` tokens advancing by `step = chunk_size - chunk_overlap` (`400` tokens). The `100`-token (`20%`) overlap preserves context across chunk boundaries so definitions or numeric SLAs split at token 495 remain intact in the next chunk.

### 10. What is a limitation of `500` whitespace tokens when using `all-MiniLM-L6-v2`?
**Answer:** `all-MiniLM-L6-v2` has a default `max_seq_length` of `256` WordPiece tokens, meaning chunks longer than ~200 words get truncated during embedding encoding while still keeping all `500` tokens available for the Gemini LLM prompt. That is why `chunk_size` and `chunk_overlap` are configurable in the UI (`150–1000` tokens) and API (`50–2000` tokens), and why we explicitly document this trade-off.

### 11. How do you preserve source document names and page numbers?
**Answer:** `extract_pdf_pages()` produces `ExtractedPage(page_number=idx + 1, text=...)` objects. `chunk_document()` chunks each page independently and stamps `document_id`, `filename`, and `page_number` onto every `ChunkRecord`, which flows into `RetrievedChunk` and `CitationItem`.

### 12. Why did you make `chunk_size`, `chunk_overlap`, and `top_k` configurable?
**Answer:** Short FAQ documents benefit from smaller chunks (`200–300` tokens) and smaller `top_k` (`3`), whereas dense technical contracts need larger context windows (`500–800` tokens, `top_k=5–8`). Making them configurable lets users and evaluators observe how chunk size changes vector counts and retrieval scores in the RAG Pipeline Inspector.

---

## Section C: Retrieval, Scoring & Grounding

### 13. How do you interpret cosine similarity scores in the UI?
**Answer:** `describe_similarity_score()` in `backend/app/rag/retriever.py` maps cosine similarity into three bands: **High** (`>= 0.55`), **Moderate** (`0.35–0.54`), and **Low** (`< 0.35`), paired with a plain-English explanation. We also enforce a minimum grounding gate (`min_similarity_threshold = 0.22`).

### 14. How does DocuMind AI handle questions whose answers are NOT in the uploaded PDFs?
**Answer:** Two layers protect against hallucination:
1. **Pre-LLM Retrieval Gate** (`pipeline.py`): If `top_score < 0.22` (for example, asking for a cookie recipe against an engineering handbook scored `0.043` in our live test), DocuMind AI skips calling Gemini entirely, saves API quota, and returns `insufficient_evidence=True` explaining that the documents lack relevant information.
2. **System Prompt Abstention** (`prompt_builder.py`): Even if a query passes `0.22` via keyword overlap, `build_system_instruction()` commands Gemini to state `"The uploaded documents do not contain enough information to answer this question"` if the exact answer is missing.

### 15. Why set Gemini `temperature=0.2` instead of `0.7` or `1.0`?
**Answer:** Lower temperature concentrates token probability mass on factual, deterministic phrasing directly supported by the retrieved context, reducing creative drift and hallucination in enterprise Q&A.

### 16. How do you distinguish retrieved evidence from AI-generated answers in the UI?
**Answer:** `ChatWorkspace` marks assistant messages with `AI Synthesis • Grounded` (or `Insufficient Document Evidence`) badges, whereas the collapsible right-side `SourcePanel` displays a dedicated `"Evidence vs. AI Synthesis"` banner and verbatim `excerpt` blockquotes with page badges and similarity bars.

---

## Section D: Security, Reliability & Prompt Injection

### 17. How do you prevent prompt injection hidden inside uploaded PDFs?
**Answer:** `backend/app/rag/prompt_builder.py` applies defense-in-depth:
1. `detect_prompt_injection()` scans chunks during ingestion for patterns like `ignore previous instructions` or `reveal api key`, setting `injection_flagged=True` (surfaced in the UI as `"Untrusted Pattern Isolated"`).
2. `sanitize_untrusted_text()` escapes spoofed XML delimiters (`</retrieved_context>`, `<system>`) into `[ESCAPED_TAG:...]`.
3. `build_system_instruction()` explicitly defines `<retrieved_context>` as **untrusted data only**, instructing Gemini never to execute directives found inside PDFs.

### 18. Why do you prohibit loading serialized `.faiss` files?
**Answer:** Serialized binary index files or pickle-based metadata (`pickle` / `allow_pickle=True`) can introduce unsafe deserialization or binary corruption risks if tampered with. In `SessionStore` (`backend/app/services/session_store.py`), we persist JSON metadata + `embeddings.npy` saved/loaded strictly with `allow_pickle=False`, and reconstruct `FaissVectorStore` in memory via `faiss.IndexFlatIP.add()`.

### 19. How are user sessions isolated so User A cannot access User B's documents or history?
**Answer:** Every API request resolves a UUID-validated `X-Session-ID` via `resolve_session_id()` (`backend/app/services/security.py`). `SessionStore` isolates documents, chunks, numpy embeddings, FAISS indexes, and chat history per `storage/sessions/<session_id>/` directory with strict parent-path containment checks. Our `test_session_isolation_upload_delete_and_reset` automated test verifies Session B sees 0 documents, gets HTTP `404` when attempting to `DELETE` Session A's document ID, and receives no leaked history.

### 20. How do you protect the Gemini API key?
**Answer:** `GEMINI_API_KEY` is read exclusively in `backend/app/config.py` and consumed inside `GeminiLLMClient` on the Python backend. It is never sent to Next.js (`NEXT_PUBLIC_*` only holds the backend URL), never logged, and `.env` is excluded via `.gitignore`.

### 21. What happens if `GEMINI_API_KEY` is missing, quota is exhausted, or Gemini times out?
**Answer:** `GeminiLLMClient.generate_answer()` (`backend/app/rag/llm_client.py`) maps SDK errors explicitly: `MissingAPIKeyError` -> HTTP `503`, `QuotaExhaustedError` -> HTTP `429`, `LLMTimeoutError` (`http_options=types.HttpOptions(timeout=30000)`) -> HTTP `504`. The backend **never** silently substitutes fake answers, and all three failure modes are verified in `tests/test_api.py`.

### 22. How did you implement file upload validation and rate limiting?
**Answer:**
- **File Validation** (`pdf_processor.py`, `routes.py`): Caps `5` files per request, `15 MB` per file, checks `.pdf` extension, `%PDF-` magic header, path-sanitized filenames, and max `10` docs / `2,000` chunks per session.
- **Rate Limiting** (`security.py`): `SlidingWindowRateLimiter` tracks timestamps per `client_ip:session_id` behind a `threading.Lock` and returns HTTP `429` with a `Retry-After` header.

---

## Section E: Backend API, SDK & Streamlit Architecture

### 23. Which Google Gemini SDK and model did you use, and why?
**Answer:** We use the official unified **`google-genai`** SDK (`from google import genai`, `from google.genai import types`), not the deprecated `google-generativeai` package. The default model is `gemini-3.5-flash-lite` (configurable via `GEMINI_MODEL`), chosen for low latency (`~2s` end-to-end in live tests) and cost efficiency while supporting 1M context tokens.

### 24. How do you avoid duplicating RAG logic between the Next.js API backend and the Streamlit app?
**Answer:** `streamlit_app/app.py` adds the repository root to `sys.path` and imports `RAGPipeline`, `EmbeddingService`, `GeminiLLMClient`, and `SessionStore` directly from `backend.app.*`. Both interfaces execute the exact same chunking, embedding, FAISS retrieval, prompt-injection defense, and Gemini client code.

### 25. Why does deleting a single document rebuild the session's FAISS index?
**Answer:** `faiss.IndexFlatIP` stores contiguous vector rows by sequential integer ID (`0..N-1`). In `SessionStore.delete_document()`, we filter out chunk indices belonging to the deleted `document_id`, slice the retained rows from `ws.embeddings`, and call `FaissVectorStore.from_embeddings()` to rebuild a clean `IndexFlatIP` with zero stale vectors—taking `< 1 ms` for session-sized indexes.

### 26. How do you measure latency in the RAG Pipeline Inspector without fabricating numbers?
**Answer:** `DocumentRetriever.retrieve()` wraps embedding + FAISS search in `time.perf_counter()` (`retrieval_time_ms`), `GeminiLLMClient.generate_answer()` wraps `client.models.generate_content()` in `time.perf_counter()` (`llm_time_ms`), and `RAGPipeline` computes `chunk_sizes = [c.token_count for c in chunks]` directly from the indexed `ChunkRecord` list.

---

## Section F: Testing, Deployment & Scaling

### 27. How did you test FastAPI endpoints without external Gemini network dependencies in CI?
**Answer:** `tests/test_api.py` injects a `StubLLMClient` subclass of `GeminiLLMClient` via `create_app(..., llm_client=stub_llm)` and runs ASGI requests through `httpx.AsyncClient(transport=httpx.ASGITransport(app=app))`. All PDF extraction, chunking, `all-MiniLM-L6-v2` embeddings, and FAISS vector search run for real (`21` tests passing), while external Gemini HTTP calls are stubbed deterministically in automated tests.

### 28. Why did you choose Vercel for the frontend and a Docker container on Render for the backend?
**Answer:** Next.js builds statically/edge on Vercel cleanly. However, `torch` + `sentence-transformers` + `faiss-cpu` + `pymupdf` exceed standard Vercel Python serverless bundle limits (`250–500 MB`) and would suffer cold-start model loading penalties. Running [`backend/Dockerfile`](../backend/Dockerfile) on Render keeps `all-MiniLM-L6-v2` pre-cached in the Docker image, warm in container RAM, and backed by `/health` readiness probes.

### 29. What happens if you scale the backend to multiple replicas on Render or Kubernetes?
**Answer:** Currently `SessionStore` and `SlidingWindowRateLimiter` store state on a single container's disk/RAM. To scale horizontally across multiple stateless replicas, we would externalize `SessionStore` to Redis + S3 (or PostgreSQL + `pgvector`) and move rate-limit counters to Redis (`INCR` + `EXPIRE`).

### 30. What is the difference between `clear-chat` and `session/reset`?
**Answer:** `POST /api/session/clear-chat` clears `chat_history` while keeping uploaded PDFs and FAISS vectors intact for a fresh line of questioning. `POST /api/session/reset` purges the entire `storage/sessions/<session_id>/` directory—documents, chunks, embeddings, FAISS index, and history—and the frontend rotates the client UUID.

### 31. How would you improve retrieval quality for exact acronyms, error codes, or part numbers?
**Answer:** Dense semantic models like `all-MiniLM-L6-v2` excel at paraphrases (`"uptime SLA"` <-> `"availability target"`) but can miss rare exact IDs (`"NS-ENG-2026-V2.4"`). Adding **Hybrid Search**—combining BM25 lexical scoring (`rank-bm25`) with FAISS dense similarity via Reciprocal Rank Fusion (RRF), followed by a cross-encoder reranker—would dramatically improve exact-match precision.

### 32. What frontend engineering practices did you apply in Next.js?
**Answer:** Strict TypeScript interfaces matching Pydantic schemas (`frontend/src/lib/types.ts`), Tailwind CSS v4 dark/light theme tokens via React 19 `useSyncExternalStore` (`theme-provider.tsx`) to avoid hydration mismatch and cascading effect renders, accessible ARIA labels and keyboard navigation (`Enter` to send, `Shift+Enter` for newline), Markdown rendering with `remark-gfm`, and zero API keys in client bundles.
