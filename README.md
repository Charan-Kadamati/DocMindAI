
<div align="center">

# 🧠 DocuMind AI

### Intelligent Document Q&A Powered by Hybrid RAG

**Upload. Ask. Retrieve. Understand.**

Transform complex PDF documents into an interactive knowledge base with AI-powered answers, verifiable citations, and real-time retrieval insights.

[![Live Demo](https://img.shields.io/badge/🚀_Live_Demo-Visit_Application-6366F1?style=for-the-badge)](https://docmindai-ten.vercel.app/)
[![GitHub](https://img.shields.io/badge/GitHub-Repository-181717?style=for-the-badge&logo=github)](https://github.com/Charan-Kadamati/DocMindAI)

![Python](https://img.shields.io/badge/Python-3776AB?style=flat-square&logo=python&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js-000000?style=flat-square&logo=nextdotjs&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?style=flat-square&logo=fastapi&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Gemini](https://img.shields.io/badge/Gemini-4285F4?style=flat-square&logo=googlegemini&logoColor=white)
![FAISS](https://img.shields.io/badge/FAISS-6366F1?style=flat-square)
![BM25](https://img.shields.io/badge/BM25-orange?style=flat-square)
![Docker](https://img.shields.io/badge/Docker-2496ED?style=flat-square&logo=docker&logoColor=white)
![Vercel](https://img.shields.io/badge/Vercel-000000?style=flat-square&logo=vercel&logoColor=white)

**[🌐 Live Demo](https://docmindai-ten.vercel.app/) · [🏗️ Architecture](docs/ARCHITECTURE.md) · [📖 Documentation](docs/CODE_WALKTHROUGH.md)**

<br/>

<a href="https://docmindai-ten.vercel.app/">
  <img src="docs/screenshots/hero-dark.png" width="100%" alt="DocuMind AI Landing Page"/>
</a>

</div>

---

## 📌 Overview

**DocuMind AI** is an end-to-end Retrieval-Augmented Generation (RAG) application that enables users to upload PDF documents and ask natural-language questions to receive context-aware, citation-backed answers.

Unlike traditional AI chatbots, DocuMind AI retrieves relevant document evidence before generating responses, reducing hallucinations and improving answer traceability.

The application combines **semantic vector search, lexical retrieval, Reciprocal Rank Fusion, multi-provider LLM integration, and real-time streaming** within a modern full-stack architecture.

> Built to demonstrate practical AI engineering, information retrieval, backend development, and cloud deployment.

---

## ✨ Key Features

| Feature | Description |
| :--- | :--- |
| 📄 **Multi-PDF Intelligence** | Upload and query multiple PDF documents within an isolated workspace. |
| 🔍 **Hybrid RAG** | Combines FAISS semantic search and BM25 lexical search using Reciprocal Rank Fusion. |
| 📚 **Grounded Answers** | Page-level citations, source excerpts, and integrated PDF viewing. |
| ⚡ **Real-Time Streaming** | Live AI response generation using Server-Sent Events (SSE). |
| 🤖 **Multi-Provider LLMs** | Supports Gemini, OpenAI, Claude, and OpenAI-compatible APIs with BYOK. |
| 📊 **RAG Pipeline Inspector** | Displays retrieval scores, embedding dimensions, chunk statistics, and measured latency. |
| 🛡️ **Hallucination Guard** | Abstains from answering when retrieved evidence is insufficient. |
| 🔐 **Security & Isolation** | Session isolation, PDF validation, rate limiting, and prompt-injection safeguards. |
| 💡 **Smart Suggestions** | Automatically generates document-specific questions. |
| 🎛️ **Configurable Retrieval** | Adjustable chunk size, overlap, top-K, and retrieval strategy. |

---

## 🖥️ Application Preview

### 💬 Intelligent Document Workspace

Upload PDFs, ask questions, explore citations, and inspect source documents in a unified interface.

![Document Workspace](docs/screenshots/workspace-dark.png)

### 📊 Live RAG Pipeline Inspector

Visualize the actual retrieval pipeline, including cosine similarity, BM25 scores, vector dimensions, retrieval latency, and LLM response time.

![RAG Pipeline Inspector](docs/screenshots/workspace-inspector.png)

<details>
<summary><b>📸 Explore More Screenshots</b></summary>

<br/>

### Multi-Provider Model Selection

![Model Selection](docs/screenshots/model-modal.png)

### Integrated PDF Reader

![PDF Reader](docs/screenshots/pdf-preview.png)

### Interactive RAG Architecture Explorer

![Architecture Explorer](docs/screenshots/how-it-works.png)

### Document Workspace

![Empty Workspace](docs/screenshots/workspace-empty.png)

</details>

---

## 🏗️ System Architecture

```mermaid
flowchart TD
    A[Next.js Frontend] <--> B[FastAPI Backend]

    B --> C[PDF Ingestion]
    C --> D[PyMuPDF Extraction]
    D --> E[Overlapping Text Chunks]

    E --> F[MiniLM Embeddings]
    F --> G[(FAISS Vector Index)]
    E --> H[(BM25 Lexical Index)]

    B --> I[User Query]
    I --> Q[Query Embedding]
    Q --> G
    I --> H

    G --> J[Reciprocal Rank Fusion]
    H --> J

    J --> K{Sufficient Evidence?}

    K -->|Yes| L[Grounded Prompt]
    K -->|No| M[Abstain from Answering]

    L --> N[Gemini / OpenAI / Claude]
    N --> O[Streaming Answer + Citations]

    O --> A
    M --> A
```

### 🔄 RAG Workflow

| Stage | Process |
| :--- | :--- |
| **01 — Ingestion** | Extract PDF text with filename and page metadata. |
| **02 — Chunking** | Split documents into overlapping text segments. |
| **03 — Embedding** | Generate 384-dimensional semantic vectors using MiniLM. |
| **04 — Retrieval** | Retrieve relevant chunks using FAISS and BM25. |
| **05 — Rank Fusion** | Combine semantic and lexical rankings using RRF. |
| **06 — Grounding** | Check evidence relevance and construct a grounded prompt. |
| **07 — Generation** | Stream LLM-generated answers with page-level citations. |

---

## ⚙️ Technical Highlights

### 🔍 Why Hybrid Retrieval?

Traditional semantic search understands contextual meaning but may miss exact identifiers, numbers, or technical keywords.

DocuMind AI combines two complementary retrieval approaches:

- **FAISS:** Semantic similarity using dense vector embeddings.
- **BM25:** Lexical relevance using exact keyword matching.
- **Reciprocal Rank Fusion:** Combines both retrieval rankings into a unified result.

This approach is designed to improve retrieval relevance across technical documents containing both natural-language concepts and exact terminology.

### 🧠 RAG Configuration

| Component | Implementation |
| :--- | :--- |
| Embedding Model | `all-MiniLM-L6-v2` |
| Vector Dimensions | `384` |
| Vector Index | FAISS `IndexFlatIP` |
| Similarity Metric | Cosine similarity |
| Lexical Retrieval | `BM25Okapi` |
| Rank Fusion | Reciprocal Rank Fusion (RRF) |
| Default Chunk Size | 500 whitespace tokens |
| Default Chunk Overlap | 100 tokens |
| Default Retrieval | Top-5 chunks |
| Evidence Threshold | 0.20 with lexical evidence checks |
| Streaming Protocol | Server-Sent Events (SSE) |
| LLM Integration | Gemini, OpenAI, Claude, OpenAI-compatible APIs |

---

## 🛠️ Technology Stack

| Layer | Technologies |
| :--- | :--- |
| 🎨 Frontend | Next.js, React, TypeScript, Tailwind CSS |
| ⚙️ Backend | Python, FastAPI, Pydantic, HTTPX |
| 🧠 Generative AI | Google Gemini, OpenAI, Anthropic |
| 🔎 Information Retrieval | FAISS, BM25, Reciprocal Rank Fusion |
| 🔢 Embeddings | Sentence Transformers, MiniLM |
| 📄 Document Processing | PyMuPDF |
| 📊 Companion Interface | Streamlit |
| 🧪 Testing | Pytest, Ruff, ESLint, TypeScript |
| ☁️ Deployment | Vercel, Docker, Render |

---

## 🔐 Security & Reliability

- Session-isolated document storage using UUIDs.
- PDF signature, file size, and encryption validation.
- Server-side management of default API credentials.
- Custom API keys stored temporarily in browser session storage.
- Prompt-injection detection and context delimiter escaping.
- Sliding-window rate limiting.
- Evidence-based abstention for unsupported questions.
- Validated embedding storage without loading untrusted FAISS binaries.

---

## 📂 Project Structure

```text
DocMindAI/
├── backend/
│   ├── app/
│   │   ├── api/           # REST and streaming endpoints
│   │   ├── rag/           # Core RAG pipeline
│   │   ├── models/        # Request and response schemas
│   │   └── services/      # Security and session management
│   ├── Dockerfile
│   └── requirements.txt
├── frontend/             # Next.js and TypeScript application
├── streamlit_app/        # Alternative Python interface
├── tests/                # Automated backend tests
├── samples/              # Sample PDF documents
├── docs/                 # Architecture and documentation
├── .env.example
├── render.yaml
└── README.md
```

---

## 🚀 Getting Started

### Prerequisites

- Python 3.12+
- Node.js 20.9+
- Gemini API key

### 1. Clone the Repository

```bash
git clone https://github.com/Charan-Kadamati/DocMindAI.git
cd DocMindAI
```

### 2. Configure Environment Variables

Create a `.env` file in the repository root using `.env.example`.

```env
GEMINI_API_KEY=your_gemini_api_key
```

Get your Gemini API key from [Google AI Studio](https://aistudio.google.com/apikey).

### 3. Start the Backend

```bash
pip install -r backend/requirements.txt
python -m uvicorn backend.app.main:app --host 127.0.0.1 --port 8000
```

### 4. Start the Frontend

Create `frontend/.env.local`:

```env
NEXT_PUBLIC_API_URL=http://localhost:8000
```

Open a separate terminal:

```bash
cd frontend
npm install
npm run dev
```

### 5. Access the Application

| Service | URL |
| :--- | :--- |
| Frontend | http://localhost:3000 |
| Backend | http://localhost:8000 |
| Swagger API Docs | http://localhost:8000/docs |
| Health Check | http://localhost:8000/health |

---

## 🧪 Testing & Code Quality

Automated tests cover PDF processing, text chunking, embeddings, vector search, API integration, and prompt-injection safeguards.

**Backend**

```bash
python -m pytest tests -v
python -m ruff check backend tests
```

**Frontend**

```bash
cd frontend
npm run lint
npx tsc --noEmit
npm run build
```

---

## ☁️ Cloud Deployment

| Component | Platform |
| :--- | :--- |
| Frontend | Vercel |
| Backend | Docker / Render |
| LLM Services | Cloud-based APIs |
| Embeddings | Local CPU inference on backend |

The backend supports containerized deployment to accommodate the runtime requirements of PyTorch, Sentence Transformers, and FAISS.

**🌐 Live Application:** [docmindai-ten.vercel.app](https://docmindai-ten.vercel.app/)

For detailed instructions, see the [Deployment Guide](docs/DEPLOYMENT.md).

---

## 🔮 Future Improvements

- [ ] OCR support for scanned PDF documents.
- [ ] Cross-encoder reranking for improved retrieval relevance.
- [ ] Automated RAG evaluation using Recall@K, MRR, and citation faithfulness.
- [ ] Redis-backed distributed session management.
- [ ] Model-aware tokenization to prevent embedding truncation.
- [ ] Persistent vector storage for multi-instance scaling.

---

## 📖 Documentation

| Resource | Description |
| :--- | :--- |
| [🏗️ System Architecture](docs/ARCHITECTURE.md) | Detailed architecture and design decisions. |
| [💻 Code Walkthrough](docs/CODE_WALKTHROUGH.md) | Core modules and implementation details. |
| [☁️ Deployment Guide](docs/DEPLOYMENT.md) | Cloud deployment and configuration. |

---

<div align="center">

## 👨‍💻 Developer

### K.V.M. Sri Charan

**AI/ML · Generative AI · Full-Stack Development**

Building intelligent applications with practical AI engineering.

[![GitHub](https://img.shields.io/badge/GitHub-Charan--Kadamati-181717?style=for-the-badge&logo=github)](https://github.com/Charan-Kadamati)

---

**Experience DocuMind AI**

[![Launch Application](https://img.shields.io/badge/🚀_Launch-DocuMind_AI-6366F1?style=for-the-badge)](https://docmindai-ten.vercel.app/)

⭐ If you find this project useful, consider starring the repository.

</div>
