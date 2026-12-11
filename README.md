# DocuMind AI

Full-stack Retrieval-Augmented Generation (RAG) web application for querying PDF documents with page-level citations, **Hybrid Search (FAISS + BM25 RRF)**, **real-time SSE streaming**, and **multi-provider BYOK model support** (Google Gemini, OpenAI, Anthropic, or custom OpenAI-compatible endpoints).

---

## Screenshots (Dark Mode)

### 1. Grounded Document Q&A & Evidence Panel
![DocuMind AI Workspace](docs/screenshots/workspace-dark.png)

### 2. Live RAG Pipeline Inspector (FAISS + BM25 Telemetry)
![DocuMind AI Pipeline Inspector](docs/screenshots/workspace-inspector.png)

### 3. Multi-Provider Model & Custom API Key (BYOK) Modal
![DocuMind AI Model Picker](docs/screenshots/model-modal.png)

### 4. Interactive Architecture & RAG Glossary (`/how-it-works`)
![DocuMind AI How It Works](docs/screenshots/how-it-works.png)

---

## Core Capabilities

- **Hybrid Retrieval (FAISS + BM25 RRF)**: Encodes `500`-token chunks (`100`-token overlap) via `all-MiniLM-L6-v2` into `384`-d L2-normalized vectors indexed in FAISS `IndexFlatIP`, fused with BM25 lexical matching (`rank-bm25`) so both semantic concepts and exact IDs/acronyms match accurately.
- **Real-Time SSE Streaming (`POST /api/chat/stream`)**: Emits retrieved citations immediately (`meta`) and streams tokens live (`delta`) with Gemini `thinking_level="minimal"` optimization and pooled `httpx` connections.
- **Anti-Hallucination & Security Guardrails**: Skips LLM synthesis below the similarity threshold (`0.20`), escapes `<retrieved_context>` boundary spoofing tags, isolates sessions via `X-Session-ID`, and keeps server keys strictly backend-side.
- **PDF-Specific Suggested Questions**: Auto-generates answerable starter questions from any uploaded PDF, plus a bundled sample (`samples/NovaSphere_AI_Engineering_Handbook.pdf`).
- **BYOK Model Switching**: Defaults to server `.env` Gemini (`gemini-3.5-flash-lite`), or accepts session-scoped browser keys for OpenAI, Claude, or custom endpoints with live connection verification (`POST /api/llm/verify`).

---

## Architecture

```mermaid
flowchart LR
    U[Next.js Frontend] -->|POST /api/documents/upload| API[FastAPI + Session Isolation]
    ST[Streamlit UI] -->|Direct Import| RAG[RAGPipeline]
    API --> RAG

    subgraph Ingestion
        RAG --> PDF[PyMuPDF Extractor]
        PDF --> CHK[500/100 Token Chunker]
        CHK --> EMB[all-MiniLM-L6-v2 Embeddings]
        EMB --> IDX[FAISS IndexFlatIP + embeddings.npy]
    end

    subgraph Query & Streaming
        U -->|POST /api/chat/stream SSE| API
        API --> RET[FAISS + BM25 RRF Retriever]
        IDX --> RET
        RET -->|Below Threshold| ABSTAIN[Abstain: Skip LLM]
        RET -->|Grounded| LLM[Gemini Stream / BYOK OpenAI & Claude]
        LLM --> OUT[Streamed Markdown + Citations + Telemetry]
    end
```

---

## Tech Stack

| Layer | Stack |
| :--- | :--- |
| **Frontend** | Next.js 16, React 19, TypeScript, Tailwind CSS v4, Lucide Icons, `react-markdown` |
| **Backend** | Python, FastAPI, Uvicorn, Pydantic v2, `httpx` |
| **RAG Engine** | PyMuPDF, `sentence-transformers` (`all-MiniLM-L6-v2`), `faiss-cpu`, `rank-bm25` |
| **LLMs** | Google Gemini (`google-genai`), BYOK OpenAI / Anthropic / OpenAI-compatible APIs |
| **Companion UI** | Streamlit (`streamlit_app/app.py`) reusing `backend/app/rag/*` |
| **Deployment & QA** | Vercel (Frontend), Docker / Render (Backend), `pytest`, `ruff`, `eslint`, `tsc` |

---

## Project Structure

```text
DocMindAI/
├── backend/         # FastAPI API, security/session store, modular RAG pipeline, Dockerfile
├── frontend/        # Next.js 16 SaaS workspace + /how-it-works educational explorer
├── streamlit_app/   # Companion Streamlit app sharing backend.app.rag
├── samples/         # Bundled synthetic NovaSphere PDF + generator script
├── tests/           # Unit & integration tests (PDFs, chunking, FAISS+BM25, SSE, security)
└── docs/            # Architecture, Code Walkthrough, Deployment, 32-Q&A Interview Guide & screenshots
```

---

## Quick Start (Local)

**1. Configure `.env`** (copy from [`.env.example`](.env.example)):

```bash
GEMINI_API_KEY=your_actual_gemini_api_key
GEMINI_MODEL=gemini-3.5-flash-lite
```

**2. Start FastAPI Backend**:

```powershell
pip install -r backend/requirements.txt
python -m uvicorn backend.app.main:app --host 127.0.0.1 --port 8000 --reload
```

**3. Start Next.js Frontend**:

```powershell
cd frontend
npm install
npm run dev
```

Open `http://localhost:3000` (API docs at `http://127.0.0.1:8000/docs`; optional Streamlit UI via `streamlit run streamlit_app/app.py`).

---

## API Endpoints

| Method | Endpoint | Purpose |
| :--- | :--- | :--- |
| `GET` | `/health` | Health, embedding status, Gemini config, active sessions |
| `POST` | `/api/documents/upload` | Atomic multi-PDF upload (`multipart/form-data`) + tailored suggestions |
| `POST` | `/api/documents/sample` | Load bundled `NovaSphere_AI_Engineering_Handbook.pdf` |
| `GET` / `DELETE` | `/api/documents` / `/{id}` | List caller session documents or delete & rebuild FAISS index |
| `POST` | `/api/chat` / `/api/chat/stream` | Standard JSON or SSE-streamed RAG Q&A with citations & telemetry |
| `POST` | `/api/llm/verify` | Test connectivity for Gemini, OpenAI, Claude, or custom endpoints |
| `POST` | `/api/session/clear-chat` / `reset` | Clear chat history or purge all session documents & vectors |

---

## Testing & Deployment

```powershell
python -m pytest tests -v
python -m ruff check backend tests streamlit_app samples
cd frontend
npm run lint
npx tsc --noEmit
npm run build
```

- **Frontend** deploys on **Vercel** (`NEXT_PUBLIC_API_URL` -> backend URL).
- **Backend** deploys via [`backend/Dockerfile`](backend/Dockerfile) and [`render.yaml`](render.yaml) on **Render** (avoids serverless bundle size limits for PyTorch/FAISS). See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

---

## Further Reading

- [Architecture Deep Dive](docs/ARCHITECTURE.md)
- [Code Walkthrough](docs/CODE_WALKTHROUGH.md)
- [Deployment Guide](docs/DEPLOYMENT.md)
- [Technical Interview Guide (32 Q&A)](docs/INTERVIEW_GUIDE.md)
