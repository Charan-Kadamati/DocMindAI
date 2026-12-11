# DocuMind AI — System Architecture

## 1. High-Level Design

DocuMind AI separates presentation from core AI/ML orchestration using a clean layered architecture:

1. **Client Tier**:
   - **Next.js 16 + TypeScript + Tailwind CSS** (`frontend/`): Responsive 3-pane SaaS interface (`DocumentSidebar`, `ChatWorkspace`, collapsible `SourcePanel`), plus `/how-it-works` educational view.
   - **Streamlit Companion** (`streamlit_app/app.py`): Lightweight Python interface importing `backend.app.rag.*` directly for rapid data-science demos.
2. **API & Security Tier** (`backend/app/api/`, `backend/app/services/`):
   - FastAPI REST endpoints with strict Pydantic v2 validation.
   - UUID `X-Session-ID` workspace isolation and path-containment validation.
   - Sliding-window rate limiting (`30 req / 60s` default).
3. **Modular RAG Core** (`backend/app/rag/`):
   - `pdf_processor.py` -> `chunker.py` -> `embeddings.py` -> `vector_store.py` -> `retriever.py` -> `prompt_builder.py` -> `llm_client.py` -> `pipeline.py`.

---

## 2. Data & Control Flows

### Document Ingestion Flow
1. Client sends `POST /api/documents/upload` (`multipart/form-data`) with `X-Session-ID`, `chunk_size`, and `chunk_overlap`.
2. `pdf_processor.validate_pdf_bytes` checks `.pdf` extension, byte size (`<= 15 MB`), and `%PDF-` magic header.
3. `pymupdf.open(stream=..., filetype="pdf")` extracts cleaned text page-by-page (`1`-indexed page numbers), rejecting encrypted or zero-text scanned files.
4. `chunker.chunk_document` creates overlapping token windows (default `500` tokens, `100` overlap) and runs `detect_prompt_injection` on each chunk.
5. `EmbeddingService.embed_texts` encodes all chunks with `all-MiniLM-L6-v2` (`normalize_embeddings=True`) into `(N, 384)` `float32` unit vectors.
6. `SessionStore.add_document_data` appends metadata and embeddings, updates the session's `FaissVectorStore` (`IndexFlatIP`), and atomically persists `state.json` + `embeddings.npy` (`allow_pickle=False`).

### Question Answering Flow
1. Client sends `POST /api/chat` with `{ "question": "...", "top_k": 5 }`.
2. `DocumentRetriever.retrieve` encodes the query with the same `all-MiniLM-L6-v2` model and queries `FaissVectorStore.search(query_vec, top_k)`.
3. Because both query and chunk vectors have unit L2 norm (`||v|| = 1`), FAISS `IndexFlatIP` inner product equals exact cosine similarity.
4. **Abstention Gate**: If no vectors exist or `top_score < min_similarity_threshold` (`0.22`), `RAGPipeline` immediately returns an `insufficient_evidence=True` response without calling Gemini.
5. Otherwise, `prompt_builder.build_grounded_prompt` escapes XML-like boundary tags in retrieved text, wraps chunks in `<retrieved_context>` data tags, and calls `GeminiLLMClient.generate_answer` (`temperature=0.2`, HTTP timeout `30s`).
6. `RAGPipeline` returns the Markdown answer, inline citations, and real measured `PipelineTelemetry` (`retrieval_time_ms`, `llm_time_ms`, chunk token counts, `384`-d, vector count).

---

## 3. Security & Reliability Design Decisions

- **No Untrusted FAISS Binary Deserialization**: `faiss.read_index()` is never called on user-supplied or arbitrary binary files. Instead, `embeddings.npy` is saved/loaded with `allow_pickle=False`, and `FaissVectorStore.from_embeddings()` constructs a fresh C++ `IndexFlatIP` strictly from validated `float32` arrays.
- **Server-Side Secret Isolation**: `GEMINI_API_KEY` lives exclusively in backend environment variables; the browser only talks to FastAPI via `NEXT_PUBLIC_API_URL`.
- **Prompt-Injection Defense-in-Depth**: Chunks are scanned for adversarial patterns (`ignore previous instructions`, `reveal api key`, spoofed `</retrieved_context>` tags), boundary tags are escaped (`[ESCAPED_TAG:...]`), and `system_instruction` explicitly designates `<retrieved_context>` as untrusted data.
- **Strict Error Surfacing**: Missing API keys (`503`), quota exhaustion (`429`), and timeouts (`504`) return clear diagnostic HTTP responses — failed LLM calls are never masked with fabricated text.
