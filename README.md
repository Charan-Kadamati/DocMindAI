# DocuMind AI — Grounded Document Question Answering

DocuMind AI is a full-stack Retrieval-Augmented Generation (RAG) web application for uploading PDF documents, indexing semantic & lexical representations with FAISS + BM25, and generating grounded, citation-backed answers using Google Gemini (or custom OpenAI / Anthropic / OpenAI-compatible models via BYOK).

Built as an end-to-end AI Engineering portfolio project with modular Python RAG services, a Next.js + TypeScript SaaS interface, a companion Streamlit interface sharing the same core Python pipeline, automated `pytest` coverage, and production Docker/Vercel deployment configurations.

---

## Business Problem

Teams and students routinely need fast answers buried across lengthy technical specs, policy manuals, and architecture PDFs. Simply pasting full documents into an LLM hits context limits, incurs high token cost, and encourages hallucinations without verifiable page citations.

DocuMind AI solves this by:
1. Parsing PDFs page-by-page with provenance (`filename`, `page_number`).
2. Splitting text into overlapping semantic chunks (`500` tokens, `100`-token overlap by default).
3. Encoding chunks and queries using `all-MiniLM-L6-v2` into L2-normalized `384`-dimensional vectors.
4. Combining **FAISS `IndexFlatIP`** cosine similarity with **BM25 (`rank-bm25`)** lexical search via Reciprocal Rank Fusion (RRF) so both concepts and exact IDs/names/numbers match reliably.
5. Grounding LLM responses strictly in retrieved excerpts, abstaining cleanly when neither semantic similarity (`0.20` default) nor exact lexical coverage supports an answer.

---

## Key Features

- **Multi-PDF Upload & Validation**: Atomic batch upload with `.pdf` extension checks, `%PDF-` signature validation, size limits (`15 MB` default), and encryption/scanned-PDF checks.
- **PDF-Specific Suggested Questions**: Automatically generates tailored, answerable suggested questions from any uploaded PDF (`suggestions.py`), plus one-click loading of the bundled synthetic sample `samples/NovaSphere_AI_Engineering_Handbook.pdf`.
- **Hybrid Search (FAISS + BM25 RRF)**: Switch between `Hybrid (BM25 + FAISS)` and `Semantic (FAISS)` retrieval, and tune `chunk_size` (`500` default), `chunk_overlap` (`100` default), and `top_k` (`5` default).
- **Multi-Provider Model Picker & Custom API Keys (BYOK)**: Use the backend's `.env` Google Gemini key by default, or switch in the UI to **OpenAI (ChatGPT)**, **Anthropic (Claude)**, **custom Gemini keys**, or **OpenAI-compatible** endpoints (Groq, OpenRouter, Ollama) with live connection testing (`POST /api/llm/verify`). Custom keys stay in browser `sessionStorage` and are never persisted on disk.
- **Real-Time Streaming RAG (`POST /api/chat/stream`)**: Emits retrieved citations immediately (`meta` SSE event) while streaming Markdown answer tokens live (`delta` events) with Gemini `thinking_level="minimal"` optimization and persistent `httpx` connection pooling.
- **Grounded Synthesis & Citations**: Clickable page chips (`p. X`), verbatim excerpts in a collapsible right-side Source Panel, and color-coded similarity bands (`High`, `Moderate`, `Low`).
- **Missing-Answer & Hallucination Guard**: Skips LLM synthesis when retrieved evidence falls below threshold and instructs the model to refuse unsupported questions.
- **Live RAG Pipeline Inspector**: Real per-query telemetry showing measured chunk token counts, `384`-d embedding dimension, indexed vectors, cosine & BM25 scores, retrieval latency (`ms`), and LLM response time (`ms`).
- **Educational "How It Works" View**: Interactive 8-stage architecture breakdown (`/how-it-works`) and plain-English RAG glossary.
- **Dual UIs**: Primary **Next.js + TypeScript + Tailwind CSS** workspace + lightweight **Streamlit** companion app importing the same `backend/app/rag/` modules.
- **Security & Session Isolation**: Strict UUID `X-Session-ID` workspace isolation, prompt-injection detection & delimiter escaping, sliding-window rate limiting, server-only `.env` Gemini key, and no deserialization of untrusted `.faiss` binaries.

---

## Actual Technology Stack

| Layer | Technology |
| :--- | :--- |
| **Frontend** | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4, Lucide Icons, `react-markdown`, `remark-gfm` |
| **Companion UI** | Streamlit (`streamlit_app/app.py`) reusing `backend.app.rag.*` |
| **Backend API** | Python 3.12+ / 3.14, FastAPI, Uvicorn, Pydantic v2, `httpx` |
| **PDF Parsing** | PyMuPDF (`import pymupdf`) |
| **Embeddings** | `sentence-transformers` (`all-MiniLM-L6-v2`, `384`-d, L2-normalized) |
| **Vector + Lexical Search** | `faiss-cpu` (`IndexFlatIP` cosine similarity) + `rank-bm25` (`BM25Okapi` + RRF) |
| **LLM Generation** | Google Gemini (`google-genai` SDK, `gemini-3.5-flash-lite` default) + optional BYOK OpenAI / Anthropic / OpenAI-compatible APIs |
| **Testing & Linting** | `pytest`, `httpx` (`ASGITransport`), `ruff`, `eslint`, `tsc` |
| **Deployment** | Vercel (Frontend) + Docker on Render (Backend fallback for PyTorch/FAISS runtime size) |

---

## Architecture Diagram

```mermaid
flowchart LR
    U[User Browser / Next.js UI] -->|POST /api/documents/upload + X-Session-ID| API[FastAPI Backend]
    ST[Streamlit Companion] -->|Direct Python Import| RAG
    API --> SEC[Security: UUID Isolation & Rate Limiter]
    SEC --> RAG[RAGPipeline Orchestrator]

    subgraph Ingestion
        RAG --> PDF[PyMuPDF Extractor]
        PDF --> CHK[Overlapping Token Chunker]
        CHK --> EMB[SentenceTransformer all-MiniLM-L6-v2]
        EMB --> NPY[(Validated float32 embeddings.npy + state.json)]
        EMB --> IDX[FAISS IndexFlatIP]
        CHK --> SUG[PDF Suggested Questions]
    end

    subgraph Query & Grounded Generation
        U -->|POST /api/chat/stream SSE| API
        API --> RET[DocumentRetriever: FAISS + BM25 RRF]
        IDX --> RET
        RET -->|Insufficient evidence| ABSTAIN[Abstain: Skip LLM]
        RET -->|Grounded evidence| PB[PromptBuilder + Injection Isolation]
        PB --> LLM[Gemini Stream / BYOK OpenAI & Claude]
        LLM --> ANS[Streaming Markdown + Citations + Telemetry]
    end
```

---

## Folder Structure

```text
DocMindAI/
├── backend/
│   ├── app/
│   │   ├── api/
│   │   │   └── routes.py           # FastAPI endpoints (/health, /api/documents/*, /api/chat, /api/chat/stream, /api/llm/verify, /api/session/*)
│   │   ├── models/
│   │   │   └── schemas.py          # Pydantic request, response, citation & telemetry schemas
│   │   ├── rag/
│   │   │   ├── pdf_processor.py    # PyMuPDF validation & page-aware text extraction
│   │   │   ├── chunker.py          # Deterministic overlapping token chunker (500 / 100 default)
│   │   │   ├── embeddings.py       # SentenceTransformer (all-MiniLM-L6-v2) L2-normalized vectors
│   │   │   ├── vector_store.py     # FAISS IndexFlatIP rebuilt from validated float32 arrays
│   │   │   ├── lexical_search.py   # BM25Okapi sparse scorer with compound ID/acronym tokenization
│   │   │   ├── retriever.py        # Hybrid (FAISS + BM25 RRF) & Semantic retrieval + latency
│   │   │   ├── suggestions.py      # PDF-aware suggested question generator + heuristic fallback
│   │   │   ├── prompt_builder.py   # Prompt-injection detection, tag escaping & grounded prompt
│   │   │   ├── llm_client.py       # Multi-provider client (google-genai + OpenAI/Claude/Custom via httpx)
│   │   │   └── pipeline.py         # End-to-end RAGPipeline orchestrator
│   │   ├── services/
│   │   │   ├── security.py         # UUID session validation & sliding-window rate limiter
│   │   │   └── session_store.py    # Session-isolated persistent storage & TTL cleanup
│   │   ├── config.py               # Environment settings loader
│   │   └── main.py                 # FastAPI app factory, CORS & lifespan
│   ├── Dockerfile                  # Production Docker image (CPU PyTorch + pre-cached MiniLM)
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── app/
│   │   │   ├── page.tsx            # 3-pane AI SaaS workspace
│   │   │   ├── how-it-works/page.tsx # Interactive 8-stage architecture & RAG glossary
│   │   │   ├── layout.tsx
│   │   │   └── globals.css
│   │   ├── components/
│   │   │   ├── chat-workspace.tsx
│   │   │   ├── document-sidebar.tsx
│   │   │   ├── header-nav.tsx
│   │   │   ├── model-settings-modal.tsx # Multi-provider model picker & BYOK key tester
│   │   │   ├── pipeline-inspector.tsx
│   │   │   ├── source-panel.tsx
│   │   │   ├── theme-provider.tsx
│   │   │   └── ui/primitives.tsx
│   │   └── lib/
│   │       ├── api.ts              # Typed backend API client + X-Session-ID & X-LLM-API-Key headers
│   │       ├── types.ts
│   │       └── utils.ts
│   └── package.json
├── streamlit_app/
│   ├── app.py                      # Lightweight Streamlit UI sharing core backend RAG
│   └── requirements.txt
├── samples/
│   ├── generate_sample_pdf.py      # Reproducible synthetic sample PDF generator
│   └── NovaSphere_AI_Engineering_Handbook.pdf
├── tests/
│   ├── conftest.py
│   ├── test_api.py
│   ├── test_chunker.py
│   ├── test_embeddings_and_faiss.py
│   ├── test_pdf_processor.py
│   └── test_prompt_injection.py
├── docs/
│   ├── ARCHITECTURE.md
│   ├── CODE_WALKTHROUGH.md
│   ├── DEPLOYMENT.md
│   ├── INTERVIEW_GUIDE.md
│   └── screenshots/
├── .env.example
├── .gitignore
├── pyproject.toml
├── render.yaml
└── README.md
```

---

## Local Installation & Running (Windows / macOS / Linux)

### 1. Configure Environment Variables

Copy `.env.example` to `.env` in the repository root and set your Gemini API key (without brackets):

```bash
GEMINI_API_KEY=your_actual_gemini_api_key
GEMINI_MODEL=gemini-3.5-flash-lite
```

For the Next.js frontend, optionally create `frontend/.env.local`:

```bash
NEXT_PUBLIC_API_URL=http://localhost:8000
```

### 2. Run the FastAPI Backend

```powershell
# From repository root
pip install -r backend/requirements.txt
python -m uvicorn backend.app.main:app --host 127.0.0.1 --port 8000 --reload
```

Verify health at `http://127.0.0.1:8000/health` and interactive OpenAPI docs at `http://127.0.0.1:8000/docs`.

### 3. Run the Next.js Frontend

```powershell
cd frontend
npm install
npm run dev
```

Open `http://localhost:3000`.

### 4. (Optional) Run the Streamlit Companion App

```powershell
# From repository root
pip install -r streamlit_app/requirements.txt
streamlit run streamlit_app/app.py
```

---

## API Documentation

All document and chat endpoints isolate workspaces using the `X-Session-ID` UUID request header (auto-generated and returned in `X-Session-ID` if omitted). Custom provider API keys can optionally be passed per request via `X-LLM-API-Key`.

| Method | Endpoint | Purpose |
| :--- | :--- | :--- |
| `GET` | `/health` | Service status, embedding load state, Gemini config flag, active sessions |
| `GET` | `/api/sample` | Metadata and suggested questions for the bundled sample PDF |
| `POST` | `/api/documents/upload` | Atomic upload of 1–5 PDFs (`multipart/form-data`) + tailored suggested questions |
| `POST` | `/api/documents/sample` | Load `NovaSphere_AI_Engineering_Handbook.pdf` into the caller's session |
| `POST` | `/api/documents/suggestions` | Refresh document-specific suggested questions using active LLM |
| `GET` | `/api/documents` | List caller's documents, counts, vector count, chat history & suggested questions |
| `DELETE` | `/api/documents/{id}` | Delete a document from caller's session and rebuild the FAISS index |
| `POST` | `/api/chat` | Hybrid/Semantic retrieval + grounded synthesis with telemetry |
| `POST` | `/api/chat/stream` | Server-Sent Events (`meta`, `delta`, `done`, `error`) streaming RAG endpoint |
| `POST` | `/api/llm/verify` | Verify connectivity for Gemini, OpenAI, Claude, or custom endpoints |
| `POST` | `/api/session/clear-chat` | Clear conversation history while retaining indexed documents |
| `POST` | `/api/session/reset` | Purge all documents, embeddings, vectors, and history for the session |

---

## Environment Variables

See [`.env.example`](.env.example) for all options:
- `GEMINI_API_KEY`: Backend-only Google Gemini API key (never exposed to browser).
- `GEMINI_MODEL`: Gemini model identifier (default `gemini-3.5-flash-lite`).
- `EMBEDDING_MODEL`: Sentence Transformers model (default `all-MiniLM-L6-v2`).
- `DEFAULT_CHUNK_SIZE` / `DEFAULT_CHUNK_OVERLAP` / `DEFAULT_TOP_K`: Defaults `500` / `100` / `5`.
- `DEFAULT_RETRIEVAL_MODE`: `hybrid` (FAISS + BM25 RRF) or `semantic` (FAISS only).
- `MIN_SIMILARITY_THRESHOLD`: Abstention threshold (default `0.20`).
- `MAX_UPLOAD_MB` / `MAX_DOCS_PER_SESSION` / `SESSION_TTL_SECONDS`: Defaults `15` / `10` / `3600`.
- `CORS_ORIGINS`: Comma-separated allowed frontend origins.
- `NEXT_PUBLIC_API_URL`: Backend URL consumed by Next.js frontend.

---

## Deployment

- **Frontend**: Deploy `frontend/` to **Vercel** (`NEXT_PUBLIC_API_URL` pointing to your deployed backend).
- **Backend**: Standard Vercel Python serverless functions have 250–500 MB bundle limits that PyTorch + Sentence Transformers + FAISS CPU typically exceed, and cold starts reload ML weights repeatedly. Therefore, deploy the FastAPI backend via the included [`backend/Dockerfile`](backend/Dockerfile) and [`render.yaml`](render.yaml) on **Render** (or Cloud Run / Railway).

Full step-by-step details are documented in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

---

## Screenshots (Dark Mode 2x Retina HD Captures)

### 1. Architectural Hero Landing Page (`/`)
![DocuMind AI Hero Landing Page](docs/screenshots/hero-dark.png)

### 2. Grounded Document Q&A Workspace + Docked Split-View PDF Reader (`/workspace`)
![DocuMind AI Workspace Dark](docs/screenshots/workspace-dark.png)

### 3. Live RAG Pipeline Inspector (Hybrid FAISS + BM25 Telemetry)
![DocuMind AI Pipeline Inspector](docs/screenshots/workspace-inspector.png)

### 4. Full-Screen Highlighted PDF Reader Modal
![DocuMind AI PDF Preview](docs/screenshots/pdf-preview.png)

### 5. Multi-Provider Model & Custom API Key Modal
![DocuMind AI Model Picker](docs/screenshots/model-modal.png)

### 6. Clean Empty Workspace & Sample Prompts
![DocuMind AI Workspace Empty](docs/screenshots/workspace-empty.png)

### 7. Interactive "How It Works" Architecture & Telemetry Page
![DocuMind AI How It Works](docs/screenshots/how-it-works.png)

---

## Testing

```powershell
# Backend unit & API integration tests + linter
python -m pytest tests -v
python -m ruff check backend tests streamlit_app samples

# Frontend lint, TypeScript check & production build
cd frontend
npm run lint
npx tsc --noEmit
npm run build
```

---

## Limitations

1. **No OCR for Scanned PDFs**: Image-only PDFs without an embedded text layer are rejected cleanly rather than running OCR.
2. **Single-Node Session Storage**: Sessions persist to local server disk (`SESSION_STORAGE_DIR`) as JSON + `embeddings.npy`. Horizontal multi-replica scaling would require moving session state to shared storage (e.g., Redis / PostgreSQL + `pgvector` or S3).
3. **In-Memory Rate Limiter**: Sliding-window counters live in the FastAPI process memory; multi-worker deployments should back rate limiting with Redis.
4. **Chunking Tokenizer**: Uses deterministic whitespace token splitting (`\S+`) rather than model-specific subword tokenization; `all-MiniLM-L6-v2` truncates inputs beyond 256 WordPiece tokens.

---

## Future Improvements

- Cross-encoder reranking (e.g., `ms-marco-MiniLM-L-6-v2`) over top-20 hybrid candidates before passing top-5 to the LLM.
- Automated RAG evaluation suite (`Recall@K`, `MRR`, citation faithfulness) over golden Q&A pairs.
- Optional OCR fallback (`pytesseract` or Gemini multimodal PDF ingestion) for scanned documents.
- Redis-backed session store and `pgvector` persistence for multi-instance cloud scaling.

---

## Additional Documentation

- [Architecture Deep Dive](docs/ARCHITECTURE.md)
- [Code Walkthrough](docs/CODE_WALKTHROUGH.md)
- [Deployment Guide](docs/DEPLOYMENT.md)
- [Technical Interview Guide (32 Q&A)](docs/INTERVIEW_GUIDE.md)
