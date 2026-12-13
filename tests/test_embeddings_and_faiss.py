"""Tests for Sentence Transformers embeddings and FAISS CPU similarity search."""

from __future__ import annotations

import numpy as np

from backend.app.models.schemas import ChunkRecord
from backend.app.rag.retriever import DocumentRetriever
from backend.app.rag.vector_store import FaissVectorStore


def test_embedding_dimensions_and_normalization(shared_embedding_service):
    texts = [
        "FAISS IndexFlatIP performs exact inner product vector search.",
        "Chocolate cake recipes require flour, sugar, and cocoa powder.",
    ]
    vectors = shared_embedding_service.embed_texts(texts)

    assert vectors.dtype == np.float32
    assert vectors.shape == (2, 384)
    # Each vector must be L2-normalized (unit length)
    norms = np.linalg.norm(vectors, axis=1)
    assert np.allclose(norms, 1.0, atol=1e-4)


def test_faiss_retrieval_ranks_relevant_chunk_first(shared_embedding_service):
    corpus = [
        "Session workspaces expire after 3600 seconds of inactivity.",
        "The cafeteria serves South Indian filter coffee at 8 AM.",
        "PyMuPDF extracts text page by page while preserving page numbers.",
    ]
    vectors = shared_embedding_service.embed_texts(corpus)
    store = FaissVectorStore(dimension=384)
    store.add(vectors)

    assert store.total_vectors == 3

    query_vec = shared_embedding_service.embed_query("How long before an idle session expires?")
    hits = store.search(query_vec, top_k=2)

    assert len(hits) == 2
    top_idx, top_score = hits[0]
    assert top_idx == 0
    assert top_score > hits[1][1]
    assert -1.0 <= top_score <= 1.0


def test_hybrid_search_rescues_exact_id_and_number(shared_embedding_service):
    texts = [
        "NovaSphere Engineering Spec NS-ENG-2026-V2.4 defines escalation contact Priya Nair.",
        "General architecture guidelines cover cloud networking and stateless containers.",
        "Weekly team standups happen every Monday morning at ten.",
    ]
    records = [
        ChunkRecord(
            chunk_id=f"c{i}",
            document_id="doc1",
            filename="handbook.pdf",
            page_number=i + 1,
            chunk_index=i,
            token_count=len(t.split()),
            char_count=len(t),
            text=t,
            excerpt=t,
        )
        for i, t in enumerate(texts)
    ]
    vectors = shared_embedding_service.embed_texts(texts)
    store = FaissVectorStore.from_embeddings(vectors, dimension=384)
    retriever = DocumentRetriever(shared_embedding_service)

    # Exact identifier query should rank chunk 0 first and pass via BM25 lexical rescue even with high dense threshold
    res = retriever.retrieve(
        query="NS-ENG-2026-V2.4 Priya Nair",
        vector_store=store,
        chunk_records=records,
        top_k=2,
        min_similarity_threshold=0.80,
        retrieval_mode="hybrid",
    )
    assert res.chunks[0].chunk_id == "c0"
    assert res.chunks[0].bm25_score > 0.0
    assert res.lexical_rescue_triggered is True
    assert res.insufficient_evidence is False

    # Unrelated query must still fail both dense and BM25 gates
    unrelated = retriever.retrieve(
        query="chocolate chip cookie baking temperature",
        vector_store=store,
        chunk_records=records,
        top_k=2,
        min_similarity_threshold=0.50,
        retrieval_mode="hybrid",
    )
    assert unrelated.insufficient_evidence is True


def test_long_chunk_subwindow_pooling_preserves_tail_semantics(shared_embedding_service):
    import numpy as np

    from backend.app.rag.vector_store import FaissVectorStore

    # 360+ boilerplate words push the key payload far past MiniLM's 256-WordPiece (~190-word) limit
    prefix = " ".join(["system telemetry queue buffer sequence packet heartbeat"] * 60)
    tail_fact = (
        "Emergency aerospace satellite propulsion cryo-valve shutdown requires liquid nitrogen purge immediately."
    )
    long_chunk = f"{prefix} {tail_fact}"
    distractor_chunk = (
        "Cafeteria Tuesday lunch menu includes tomato basil soup, sourdough toast, and seasonal garden salad."
    )

    vectors = shared_embedding_service.embed_texts([long_chunk, distractor_chunk])
    assert vectors.shape == (2, 384)
    norms = np.linalg.norm(vectors, axis=1)
    assert np.allclose(norms, 1.0, atol=1e-4)

    store = FaissVectorStore(dimension=384)
    store.add(vectors)
    query_vec = shared_embedding_service.embed_query("aerospace satellite cryo-valve nitrogen purge")
    hits = store.search(query_vec, top_k=2)
    assert hits[0][0] == 0
    assert hits[0][1] > hits[1][1]
