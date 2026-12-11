"""Lightweight Streamlit companion interface sharing DocuMind AI's core Python RAG pipeline."""

from __future__ import annotations

import sys
import uuid
from pathlib import Path

import streamlit as st

# Ensure repository root is importable when launched via `streamlit run streamlit_app/app.py`
REPO_ROOT = Path(__file__).resolve().parents[1]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from backend.app.config import get_settings
from backend.app.models.schemas import ChatHistoryItem
from backend.app.rag.embeddings import EmbeddingService
from backend.app.rag.llm_client import GeminiLLMClient, LLMError
from backend.app.rag.pdf_processor import PDFValidationError
from backend.app.rag.pipeline import RAGPipeline
from backend.app.rag.suggestions import generate_suggested_questions
from backend.app.services.session_store import SessionStore

SUGGESTED_QUESTIONS = [
    "What are NovaSphere's production SLAs for availability, retrieval latency, and max PDF upload size?",
    "Why does Meridian Search use 500-token chunks with 100-token overlap?",
    "How does NovaSphere enforce cosine similarity and FAISS index security?",
    "What happens when the top cosine similarity score falls below 0.22?",
]

st.set_page_config(
    page_title="DocuMind AI — Streamlit Companion",
    page_icon="📄",
    layout="wide",
)


@st.cache_resource
def get_shared_services():
    settings = get_settings()
    emb = EmbeddingService(model_name=settings.embedding_model)
    store = SessionStore(
        storage_dir=settings.session_storage_dir,
        ttl_seconds=settings.session_ttl_seconds,
        embedding_dim=384,
        max_docs_per_session=settings.max_docs_per_session,
        max_chunks_per_session=settings.max_chunks_per_session,
    )
    return settings, emb, store


settings, embedding_service, session_store = get_shared_services()
llm_client = GeminiLLMClient(
    api_key=settings.gemini_api_key,
    model_name=settings.gemini_model,
    timeout_seconds=settings.llm_timeout_seconds,
)
pipeline = RAGPipeline(
    embedding_service=embedding_service,
    llm_client=llm_client,
    default_chunk_size=settings.default_chunk_size,
    default_chunk_overlap=settings.default_chunk_overlap,
    default_top_k=settings.default_top_k,
    min_similarity_threshold=settings.min_similarity_threshold,
    max_upload_bytes=settings.max_upload_bytes,
    max_history_turns=settings.max_history_turns,
)

if "session_id" not in st.session_state:
    st.session_state.session_id = str(uuid.uuid4())

session_id: str = st.session_state.session_id
ws = session_store.get_or_create(session_id)

with st.sidebar:
    st.title("DocuMind AI")
    st.caption("Lightweight Streamlit Interface (Shared Core RAG)")

    if not llm_client.is_configured:
        st.warning("`GEMINI_API_KEY` is not set in `.env`. Retrieval works, but Gemini generation requires a valid key.")

    st.subheader("RAG Parameters")
    chunk_size = st.slider("Chunk Size (tokens)", min_value=100, max_value=1200, value=settings.default_chunk_size, step=50)
    chunk_overlap = st.slider(
        "Chunk Overlap (tokens)",
        min_value=0,
        max_value=max(0, chunk_size - 50),
        value=min(settings.default_chunk_overlap, max(0, chunk_size - 50)),
        step=25,
    )
    top_k = st.slider("Top-K Chunks", min_value=1, max_value=12, value=settings.default_top_k, step=1)
    retrieval_mode = st.radio(
        "Retrieval Mode",
        options=["hybrid", "semantic"],
        format_func=lambda m: "Hybrid (FAISS + BM25)" if m == "hybrid" else "Semantic Only (FAISS)",
        horizontal=True,
    )
    min_threshold = st.slider(
        "Grounding Threshold",
        min_value=0.05,
        max_value=0.50,
        value=float(settings.min_similarity_threshold),
        step=0.02,
    )

    st.divider()
    st.subheader("Upload PDFs")
    uploaded_files = st.file_uploader(
        "Choose PDF files",
        type=["pdf"],
        accept_multiple_files=True,
    )
    if uploaded_files and st.button("Process Uploaded PDFs", use_container_width=True, type="primary"):
        with st.spinner("Extracting text, chunking, and generating embeddings..."):
            for uf in uploaded_files:
                try:
                    ingested = pipeline.ingest_pdf(
                        raw_bytes=uf.getvalue(),
                        filename=uf.name,
                        chunk_size=chunk_size,
                        chunk_overlap=chunk_overlap,
                    )
                    ws = session_store.add_document_data(
                        session_id=session_id,
                        document=ingested.document,
                        chunks=ingested.chunks,
                        embeddings=ingested.embeddings,
                    )
                    st.success(f"Indexed {ingested.document.filename} ({ingested.document.page_count} pages, {ingested.document.chunk_count} chunks)")
                except (PDFValidationError, ValueError) as exc:
                    st.error(str(exc))
            if ws.documents:
                questions = generate_suggested_questions(ws.chunks, ws.documents, llm_client)
                session_store.set_suggested_questions(session_id, questions)

    if st.button("Load Sample PDF", use_container_width=True):
        if settings.sample_pdf_path.exists():
            with st.spinner("Indexing bundled sample PDF..."):
                existing_sample = next((d for d in ws.documents if d.is_sample), None)
                if existing_sample:
                    session_store.delete_document(session_id, existing_sample.document_id)
                ingested = pipeline.ingest_pdf(
                    raw_bytes=settings.sample_pdf_path.read_bytes(),
                    filename=settings.sample_pdf_path.name,
                    chunk_size=chunk_size,
                    chunk_overlap=chunk_overlap,
                    is_sample=True,
                )
                ws = session_store.add_document_data(
                    session_id=session_id,
                    document=ingested.document,
                    chunks=ingested.chunks,
                    embeddings=ingested.embeddings,
                )
            st.rerun()
        else:
            st.error("Bundled sample PDF missing.")

    st.divider()
    st.subheader(f"Indexed Documents ({len(ws.documents)})")
    total_pages = sum(d.page_count for d in ws.documents)
    st.caption(f"Pages: {total_pages} | Chunks: {len(ws.chunks)} | Vectors: {ws.vector_store.total_vectors}")

    for doc in ws.documents:
        col1, col2 = st.columns([4, 1])
        col1.markdown(f"**{doc.filename}**  \n`{doc.page_count}p · {doc.chunk_count} chunks`")
        if col2.button("✕", key=f"del_{doc.document_id}", help="Delete document"):
            session_store.delete_document(session_id, doc.document_id)
            st.rerun()

    st.divider()
    c1, c2 = st.columns(2)
    if c1.button("Clear Chat", use_container_width=True):
        session_store.clear_chat_history(session_id)
        st.rerun()
    if c2.button("Reset All", use_container_width=True):
        session_store.reset_session(session_id)
        st.session_state.session_id = str(uuid.uuid4())
        st.rerun()

st.header("Document Question Answering")
st.caption(
    "Answers are strictly grounded in retrieved PDF excerpts via FAISS cosine similarity + Gemini API."
)

if ws.documents and not ws.chat_history:
    active_suggestions = ws.suggested_questions or SUGGESTED_QUESTIONS
    st.markdown("**Suggested questions from your documents:**")
    q_cols = st.columns(2)
    for idx, q in enumerate(active_suggestions):
        if q_cols[idx % 2].button(q, key=f"sug_{idx}", use_container_width=True):
            st.session_state["pending_question"] = q
            st.rerun()

for msg in ws.chat_history:
    with st.chat_message(msg.role):
        st.markdown(msg.content)
        if msg.role == "assistant":
            if msg.insufficient_evidence:
                st.info("Insufficient evidence found in uploaded documents to ground a complete answer.")
            if msg.citations:
                with st.expander(f"Retrieved Evidence & Citations ({len(msg.citations)})"):
                    for cite in msg.citations:
                        st.markdown(
                            f"**{cite.filename}** — Page {cite.page_number} | "
                            f"Cosine Similarity: `{cite.similarity_score:.4f}` ({cite.score_label})"
                        )
                        st.caption(cite.excerpt)
            if msg.telemetry:
                with st.expander("RAG Pipeline Inspector"):
                    t = msg.telemetry
                    m1, m2, m3, m4 = st.columns(4)
                    m1.metric("Embedding Dim", t.embedding_dimensions)
                    m2.metric("Indexed Vectors", t.indexed_vectors)
                    m3.metric("Retrieval Time", f"{t.retrieval_time_ms} ms")
                    m4.metric("LLM Time", f"{t.llm_time_ms} ms")
                    st.json(t.model_dump())

prompt = st.chat_input("Ask a question about your uploaded PDFs...")
if "pending_question" in st.session_state:
    prompt = st.session_state.pop("pending_question")

if prompt:
    with st.chat_message("user"):
        st.markdown(prompt)

    with st.chat_message("assistant"):
        with st.spinner("Retrieving relevant chunks and generating grounded answer..."):
            try:
                result = pipeline.answer_question(
                    question=prompt,
                    vector_store=ws.vector_store,
                    chunks=ws.chunks,
                    documents=ws.documents,
                    history=ws.chat_history,
                    top_k=top_k,
                    min_similarity_threshold=min_threshold,
                    retrieval_mode=retrieval_mode,
                )
                session_store.append_chat_turns(
                    session_id,
                    ChatHistoryItem(id=f"u-{uuid.uuid4().hex[:8]}", role="user", content=prompt),
                    ChatHistoryItem(
                        id=f"a-{uuid.uuid4().hex[:8]}",
                        role="assistant",
                        content=result.answer,
                        citations=result.citations,
                        grounded=result.grounded,
                        insufficient_evidence=result.insufficient_evidence,
                        telemetry=result.telemetry,
                    ),
                )
                st.rerun()
            except LLMError as exc:
                st.error(f"AI Generation Error: {exc}")
