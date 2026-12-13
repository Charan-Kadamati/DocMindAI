"""Hybrid similarity retrieval combining FAISS dense search and BM25 lexical search."""

from __future__ import annotations

import threading
import time
from collections import OrderedDict
from dataclasses import dataclass
from typing import Dict, List, Sequence, Tuple

from ..models.schemas import ChunkRecord, RetrievedChunk
from .embeddings import EmbeddingService
from .lexical_search import BM25Hit, BM25LexicalIndex
from .vector_store import FaissVectorStore

_RRF_K = 60
_DENSE_WEIGHT = 0.6
_SPARSE_WEIGHT = 0.4


def describe_similarity_score(score: float, bm25_score: float = 0.0) -> tuple[str, str]:
    """Translate dense cosine similarity + lexical BM25 score into a human-readable band."""
    if score >= 0.55 or (score >= 0.35 and bm25_score >= 0.7):
        return (
            "High",
            "Strong semantic and/or exact term alignment with your question.",
        )
    if score >= 0.35 or bm25_score >= 0.45:
        return (
            "Moderate",
            "Relevant semantic or exact keyword overlap; verify excerpt details.",
        )
    return (
        "Low",
        "Weak alignment; the passage may only touch adjacent terms.",
    )


@dataclass(frozen=True)
class RetrievalResult:
    chunks: List[RetrievedChunk]
    retrieval_time_ms: float
    top_score: float
    top_bm25_score: float
    lexical_rescue_triggered: bool
    insufficient_evidence: bool


class DocumentRetriever:
    """Embeds queries and retrieves top-k chunks via Hybrid (FAISS + BM25 RRF) or Semantic search."""

    def __init__(self, embedding_service: EmbeddingService, bm25_cache_size: int = 32) -> None:
        self.embedding_service = embedding_service
        self._bm25_cache: OrderedDict[Tuple[str, ...], BM25LexicalIndex] = OrderedDict()
        self._bm25_cache_size = max(0, bm25_cache_size)
        self._cache_lock = threading.Lock()

    def _get_bm25_index(self, records: Sequence[ChunkRecord]) -> BM25LexicalIndex:
        key = tuple(chunk.chunk_id for chunk in records)
        if self._bm25_cache_size > 0 and key:
            with self._cache_lock:
                cached = self._bm25_cache.get(key)
                if cached is not None:
                    self._bm25_cache.move_to_end(key)
                    return cached

        built = BM25LexicalIndex(records)
        if self._bm25_cache_size > 0 and key:
            with self._cache_lock:
                self._bm25_cache[key] = built
                self._bm25_cache.move_to_end(key)
                while len(self._bm25_cache) > self._bm25_cache_size:
                    self._bm25_cache.popitem(last=False)
        return built

    def retrieve(
        self,
        query: str,
        vector_store: FaissVectorStore,
        chunk_records: Sequence[ChunkRecord],
        top_k: int = 5,
        min_similarity_threshold: float = 0.20,
        retrieval_mode: str = "hybrid",
        allowed_document_ids: Sequence[str] | None = None,
    ) -> RetrievalResult:
        """Retrieve top-k chunks and measure actual retrieval latency in milliseconds."""
        t0 = time.perf_counter()

        allowed_set = {doc_id for doc_id in (allowed_document_ids or []) if doc_id}
        if allowed_document_ids is not None and not allowed_set:
            elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
            return RetrievalResult(
                chunks=[],
                retrieval_time_ms=elapsed_ms,
                top_score=0.0,
                top_bm25_score=0.0,
                lexical_rescue_triggered=False,
                insufficient_evidence=True,
            )

        if vector_store.total_vectors == 0 or not chunk_records:
            elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
            return RetrievalResult(
                chunks=[],
                retrieval_time_ms=elapsed_ms,
                top_score=0.0,
                top_bm25_score=0.0,
                lexical_rescue_triggered=False,
                insufficient_evidence=True,
            )

        mode = (retrieval_mode or "hybrid").strip().lower()
        candidate_depth = (
            vector_store.total_vectors
            if allowed_set
            else min(vector_store.total_vectors, max(top_k * 4, 25))
        )

        query_vec = self.embedding_service.embed_query(query)
        raw_dense_hits = vector_store.search(query_vec, top_k=candidate_depth)
        dense_hits = [
            (idx, score)
            for idx, score in raw_dense_hits
            if 0 <= idx < len(chunk_records)
            and (not allowed_set or chunk_records[idx].document_id in allowed_set)
        ][: max(top_k * 4, 25)]
        dense_scores: Dict[int, float] = {idx: score for idx, score in dense_hits}
        dense_ranks: Dict[int, int] = {idx: rank for rank, (idx, _) in enumerate(dense_hits, start=1)}

        bm25_hits: List[BM25Hit] = []
        bm25_map: Dict[int, BM25Hit] = {}
        bm25_ranks: Dict[int, int] = {}

        if mode == "hybrid":
            if allowed_set:
                scoped_pairs = [
                    (orig_idx, chunk)
                    for orig_idx, chunk in enumerate(chunk_records)
                    if chunk.document_id in allowed_set
                ]
                scoped_records = [chunk for _, chunk in scoped_pairs]
                bm25_index = self._get_bm25_index(scoped_records)
                raw_bm25 = bm25_index.search(query, top_k=min(len(scoped_records), max(top_k * 4, 25)))
                bm25_hits = [
                    BM25Hit(
                        chunk_index=scoped_pairs[h.chunk_index][0],
                        raw_score=h.raw_score,
                        normalized_score=h.normalized_score,
                        term_coverage=h.term_coverage,
                    )
                    for h in raw_bm25
                ]
            else:
                bm25_index = self._get_bm25_index(chunk_records)
                bm25_hits = bm25_index.search(query, top_k=candidate_depth)
            bm25_map = {h.chunk_index: h for h in bm25_hits}
            bm25_ranks = {h.chunk_index: rank for rank, h in enumerate(bm25_hits, start=1)}

        # Fuse rankings via Reciprocal Rank Fusion (RRF) when hybrid, else pure dense order
        candidate_indices = set(dense_ranks.keys()) | set(bm25_ranks.keys())
        rrf_scores: Dict[int, float] = {}
        for idx in candidate_indices:
            if idx < 0 or idx >= len(chunk_records):
                continue
            d_rank = dense_ranks.get(idx)
            s_rank = bm25_ranks.get(idx)
            d_part = (_DENSE_WEIGHT / (_RRF_K + d_rank)) if d_rank is not None else 0.0
            s_part = (_SPARSE_WEIGHT / (_RRF_K + s_rank)) if s_rank is not None else 0.0
            rrf_scores[idx] = d_part + s_part

        if mode == "hybrid" and bm25_hits:
            ranked_indices = sorted(
                rrf_scores.keys(),
                key=lambda i: (rrf_scores[i], dense_scores.get(i, -1.0)),
                reverse=True,
            )[:top_k]
        else:
            ranked_indices = [idx for idx, _ in dense_hits[:top_k] if 0 <= idx < len(chunk_records)]

        retrieved: List[RetrievedChunk] = []
        for idx in ranked_indices:
            record = chunk_records[idx]
            cos_score = dense_scores.get(idx, 0.0)
            bm25_hit = bm25_map.get(idx)
            bm25_norm = bm25_hit.normalized_score if bm25_hit else 0.0
            rrf_val = round(rrf_scores.get(idx, 0.0), 6)

            if idx in dense_ranks and idx in bm25_ranks:
                match_source = "hybrid"
            elif idx in bm25_ranks:
                match_source = "lexical"
            else:
                match_source = "semantic"

            label, explanation = describe_similarity_score(cos_score, bm25_norm)
            retrieved.append(
                RetrievedChunk(
                    chunk_id=record.chunk_id,
                    document_id=record.document_id,
                    filename=record.filename,
                    page_number=record.page_number,
                    similarity_score=round(cos_score, 4),
                    bm25_score=round(bm25_norm, 4),
                    rrf_score=rrf_val,
                    match_source=match_source,
                    score_label=label,
                    score_explanation=explanation,
                    token_count=record.token_count,
                    text=record.text,
                    excerpt=record.excerpt,
                    injection_flagged=record.injection_flagged,
                )
            )

        elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        top_cos = max((rc.similarity_score for rc in retrieved), default=0.0)
        top_bm25 = max((rc.bm25_score for rc in retrieved), default=0.0)
        max_bm25_raw = max((h.raw_score for h in bm25_hits), default=0.0)
        max_bm25_cov = max((h.term_coverage for h in bm25_hits), default=0.0)

        dense_ok = top_cos >= min_similarity_threshold
        lexical_rescue = (
            mode == "hybrid"
            and not dense_ok
            and max_bm25_raw >= 1.2
            and max_bm25_cov >= 0.45
        )
        insufficient = len(retrieved) == 0 or not (dense_ok or lexical_rescue)

        return RetrievalResult(
            chunks=retrieved,
            retrieval_time_ms=elapsed_ms,
            top_score=top_cos,
            top_bm25_score=top_bm25,
            lexical_rescue_triggered=lexical_rescue,
            insufficient_evidence=insufficient,
        )
