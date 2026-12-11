# DocuMind AI — Deployment Guide

## 1. Architecture & Vercel Compatibility Evaluation

- **Frontend (`frontend/`) -> Vercel (Recommended)**: Next.js 16 App Router builds and serves statically/SSR cleanly on Vercel's edge network with zero Python ML dependencies.
- **Backend (`backend/`) -> Why Docker on Render (Fallback) is Used**:
  - Standard Vercel Python Serverless Functions enforce unzipped bundle limits (typically `250 MB–500 MB`, with Large Functions beta requiring special opt-in). Installing `torch` + `sentence-transformers` + `transformers` + `faiss-cpu` + `pymupdf` easily exceeds standard limits and adds cold-start model download latency on every cold invocation.
  - Deploying [`backend/Dockerfile`](../backend/Dockerfile) on **Render** (or Google Cloud Run / Railway / Fly.io) installs CPU-only PyTorch, pre-caches `all-MiniLM-L6-v2` at image build time, keeps the embedding model warm in memory, and preserves session files across requests on a single container instance.

---

## 2. Deploying the Backend to Render (Docker)

1. Push the repository to GitHub (ensure `.env` is NOT committed).
2. In **Render Dashboard**, click **New + -> Web Service** (or **Blueprint** using [`render.yaml`](../render.yaml)).
3. Configure:
   - **Runtime**: `Docker`
   - **Root Directory**: `.` (repository root, so both `backend/` and `samples/` are inside Docker build context)
   - **Dockerfile Path**: `./backend/Dockerfile`
   - **Health Check Path**: `/health`
4. Add Environment Variables in Render:
   - `GEMINI_API_KEY`: your real Gemini API key (marked Secret)
   - `GEMINI_MODEL`: `gemini-3.5-flash-lite`
   - `EMBEDDING_MODEL`: `all-MiniLM-L6-v2`
   - `CORS_ORIGINS`: `https://<your-vercel-domain>.vercel.app`
   - `MAX_UPLOAD_MB`: `15`
   - `SESSION_TTL_SECONDS`: `3600`
5. Wait for build & deploy, then verify `https://<your-render-service>.onrender.com/health` returns `"status": "ok"` and `"gemini_configured": true`.

---

## 3. Deploying the Frontend to Vercel

1. In **Vercel Dashboard**, import the same GitHub repository.
2. Set:
   - **Root Directory**: `frontend`
   - **Framework Preset**: `Next.js`
   - **Build Command**: `npm run build` (uses `next build --webpack`)
   - **Install Command**: `npm install`
3. Set Environment Variable:
   - `NEXT_PUBLIC_API_URL`: `https://<your-render-service>.onrender.com` (no trailing slash)
4. Deploy, copy your assigned Vercel URL (`https://...vercel.app`), and add it to `CORS_ORIGINS` on Render!

---

## 4. Local Windows Development Commands

### Backend
```powershell
python -m uvicorn backend.app.main:app --host 127.0.0.1 --port 8000 --reload
```

### Frontend
```powershell
cd frontend
npm run dev
```

### Streamlit Companion
```powershell
streamlit run streamlit_app/app.py
```

### Local Docker Verification (when Docker Desktop is installed)
```powershell
docker build -f backend/Dockerfile -t documind-backend .
docker run -p 8000:8000 --env-file .env documind-backend
```
