
<div align="center">

# 🧠 DocuMind AI

### Intelligent Document Q&A powered by Hybrid RAG

Upload documents. Ask questions. Get grounded answers with verifiable citations.

![Python](https://img.shields.io/badge/Python-3776AB?style=for-the-badge&logo=python&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js-000000?style=for-the-badge&logo=nextdotjs&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?style=for-the-badge&logo=fastapi&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![Gemini](https://img.shields.io/badge/Google_Gemini-4285F4?style=for-the-badge&logo=googlegemini&logoColor=white)

![FAISS](https://img.shields.io/badge/FAISS-Vector_Search-6366F1?style=flat-square)
![BM25](https://img.shields.io/badge/BM25-Hybrid_Retrieval-orange?style=flat-square)
![Docker](https://img.shields.io/badge/Docker-2496ED?style=flat-square&logo=docker&logoColor=white)
![Vercel](https://img.shields.io/badge/Vercel-000000?style=flat-square&logo=vercel)
![Pytest](https://img.shields.io/badge/Testing-Pytest-green?style=flat-square)

**[Live Demo](YOUR_VERCEL_URL) · [Architecture](docs/ARCHITECTURE.md) · [Deployment](docs/DEPLOYMENT.md)**

<br/>

<img src="docs/screenshots/hero-dark.png" width="100%" alt="DocuMind AI"/>

</div>

---

## 📌 Overview

**DocuMind AI** is a full-stack Retrieval-Augmented Generation (RAG) application that transforms PDF documents into an interactive, searchable knowledge base.

Unlike conventional AI chatbots, DocuMind AI retrieves relevant document excerpts before generating answers, providing page-level citations and reducing hallucinations.

Built with a modular Python RAG pipeline, hybrid search, multi-provider LLM integration, real-time streaming, and a modern Next.js interface.

---

## ✨ Key Features

| Feature | Description |
|---|---|
| 📄 Multi-PDF Intelligence | Upload and query multiple PDF documents simultaneously. |
| 🔍 Hybrid Retrieval | Combines FAISS semantic search and BM25 keyword search using Reciprocal Rank Fusion. |
| 📚 Grounded Answers | Generates document-backed responses with page-level citations and source excerpts. |
| ⚡ Real-Time Streaming | Streams AI responses using Server-Sent Events (SSE). |
| 🤖 Multi-Model Support | Supports Gemini, OpenAI, Claude, and OpenAI-compatible providers with custom API keys. |
| 📊 Pipeline Inspector | Visualizes retrieval scores, embeddings, chunk counts, and actual processing latency. |
| 🛡️ Hallucination Guard | Abstains from answering when sufficient document evidence is unavailable. |
| 🔐 Secure Workspaces | Session isolation, upload validation, rate limiting, and prompt-injection safeguards. |
| 💡 Smart Suggestions | Automatically generates relevant questions from uploaded documents. |

---

## 🖥️ Application Preview

### Document Intelligence Workspace

Upload documents, ask questions, inspect citations, and read source PDFs within a unified workspace.

![Workspace](docs/screenshots/workspace-dark.png)

### Live RAG Pipeline Inspector

Inspect semantic similarity, BM25 scores, embedding dimensions, retrieval latency, and LLM response time.

![Pipeline Inspector](docs/screenshots/workspace-inspector.png)

<details>
<summary><b>📸 More Application Screenshots</b></summary>

### Multi-Provider Model Selection

![Model Picker](docs/screenshots/model-modal.png)

### Integrated PDF Reader

![PDF Reader](docs/screenshots/pdf-preview.png)

### Interactive Architecture Explorer

![How It Works](docs/screenshots/how-it-works.png)

### Document Workspace

![Empty Workspace](docs/screenshots/workspace-empty.png)

</details>

---

## 🏗️ System Architecture

```mermaid
flowchart TD
    A[User Interface - Next.js] --> B[FastAPI Backend]

    B --> C[PDF Ingestion]
    C --> D[PyMuPDF Text Extraction]
    D --> E[Overlapping Text Chunks]
    E --> F[Sentence Transformer Embeddings]
    F --> G[(FAISS Vector Index)]
    E --> H[(BM25 Lexical Index)]

    B --> I[User Question]
    I --> J[Hybrid Retriever]
    G --> J
    H --> J

    J --> K[Reciprocal Rank Fusion]
    K --> L{Sufficient Evidence?}

    L -->|Yes| M[Grounded Prompt]
    L -->|No| N[Abstain]

    M --> O[Gemini / OpenAI / Claude]
    O --> P[Streaming Answer + Citations]
    P --> A
    N --> A
```

### How It Works

1. **Ingestion** — Extracts PDF text while preserving filename and page metadata.
2. **Chunking** — Splits documents into overlapping text segments.
3. **Embedding** — Converts text into 384-dimensional semantic vectors.
4. **Retrieval** — Combines FAISS and BM25 results using Reciprocal Rank Fusion.
5. **Grounding** — Validates retrieved evidence and constructs a context-aware prompt.
6. **Generation** — Streams an AI-generated answer with document citations.

---

## ⚙️ Technical Highlights

| Component | Implementation |
|---|---|
| Embedding Model | `all-MiniLM-L6-v2` |
| Vector Dimensions | 384 |
| Vector Index | FAISS `IndexFlatIP` |
| Similarity Metric | Cosine similarity |
| Lexical Search | BM25Okapi |
| Rank Fusion | Reciprocal Rank Fusion (RRF) |
| Chunk Size | 500 whitespace tokens, configurable |
| Chunk Overlap | 100 tokens |
| Retrieval | Top-5 chunks by default |
| Evidence Threshold | 0.20 semantic similarity, with lexical evidence checks |
| Response Streaming | Server-Sent Events (SSE) |
| LLM Providers | Gemini, OpenAI, Anthropic, OpenAI-compatible APIs |

### Why Hybrid Search?

Semantic search understands meaning, while lexical search identifies exact keywords, identifiers, and technical terms.

DocuMind AI combines both approaches to improve retrieval across technical documents where either method alone may miss relevant information.

---

## 🛠️ Technology Stack

| Layer | Technologies |
|---|---|
| Frontend | Next.js, React, TypeScript, Tailwind CSS |
| Backend | Python, FastAPI, Pydantic, HTTPX |
| AI & NLP | Google Gemini, Sentence Transformers |
| Retrieval | FAISS, BM25, Reciprocal Rank Fusion |
| Document Processing | PyMuPDF |
| Companion Interface | Streamlit |
| Testing | Pytest, Ruff, ESLint, TypeScript |
| Deployment | Vercel, Docker, Render |

---

## 📂 Project Structure

```text
DocMindAI/
├── backend/
│   └── app/
│       ├── api/           # REST & streaming endpoints
│       ├── rag/           # Core RAG pipeline
│       ├── models/        # Request/response schemas
│       └── services/      # Security & session management
├── frontend/             # Next.js application
├── streamlit_app/        # Alternative Python interface
├── tests/                # Automated backend tests
├── samples/              # Sample PDF documents
├── docs/                 # Technical documentation
├── render.yaml
└── README.md
```

---

## 🚀 Getting Started

### 1. Clone the Repository

```bash
git clone https://github.com/Charan-Kadamati/DocMindAI.git
cd DocMindAI
```

### 2. Configure Environment Variables

Create a `.env` file using `.env.example`.

```env
GEMINI_API_KEY=your_api_key
```

### 3. Start the Backend

```bash
pip install -r backend/requirements.txt
python -m uvicorn backend.app.main:app --port 8000
```

### 4. Start the Frontend

```bash
cd frontend
npm install
npm run dev
```

| Service | URL |
|---|---|
| Web Application | http://localhost:3000 |
| Backend API | http://localhost:8000 |
| Swagger API Docs | http://localhost:8000/docs |

---

## 🧪 Testing

Automated tests cover PDF validation, chunking, embeddings, vector search, API integration, and prompt-injection safeguards.

```bash
python -m pytest tests -v
python -m ruff check backend tests
```

---

## ☁️ Deployment

| Component | Platform |
|---|---|
| Frontend | Vercel |
| Backend | Render / Docker |

The backend uses a containerized deployment to accommodate the runtime requirements of PyTorch, Sentence Transformers, and FAISS.

See the [Deployment Guide](docs/DEPLOYMENT.md) for configuration instructions.

---

## 🔮 Roadmap

- [ ] OCR support for scanned documents
- [ ] Cross-encoder retrieval reranking
- [ ] Automated RAG evaluation using Recall@K and MRR
- [ ] Distributed session storage
- [ ] Model-aware token chunking

---

## 📖 Documentation

- [System Architecture](docs/ARCHITECTURE.md)
- [Code Walkthrough](docs/CODE_WALKTHROUGH.md)
- [Deployment Guide](docs/DEPLOYMENT.md)

---

<div align="center">

## 👨‍💻 Author

**K.V.M. Sri Charan**

AI/ML Developer · Full-Stack Development · Generative AI

[![GitHub](https://img.shields.io/badge/GitHub-181717?style=for-the-badge&logo=github)](https://github.com/Charan-Kadamati)

⭐ Star this repository if you find it useful!

</div>
