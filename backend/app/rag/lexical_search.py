"""BM25 lexical search engine for hybrid retrieval alongside FAISS dense search."""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import List, Sequence

from rank_bm25 import BM25Okapi

from backend.app.models.schemas import ChunkRecord

_STOPWORDS = frozenset(
    {
        "a", "an", "and", "are", "as", "at", "be", "by", "do", "does", "for",
        "from", "how", "in", "is", "it", "of", "on", "or", "that", "the",
        "this", "to", "was", "what", "when", "where", "which", "who", "why",
        "with", "would", "could", "should", "can", "about", "into", "tell",
    }
)

_TOKEN_PATTERN = re.compile(r"[a-z0-9]+(?:[._-][a-z0-9]+)*")
_SUBTOKEN_PATTERN = re.compile(r"[a-z0-9]+")


def tokenize_for_bm25(text: str, drop_stopwords: bool = False) -> List[str]:
    """Tokenize text while preserving exact IDs/acronyms AND their sub-parts.

    For example, 'NS-ENG-2026-V2.4' emits both 'ns-eng-2026-v2.4' and
    ['ns', 'eng', '2026', 'v2', '4'] so both exact identifiers and partial
    numbers/acronyms match cleanly.
    """
    lowered = text.lower()
    tokens: List[str] = []
    for raw in _TOKEN_PATTERN.findall(lowered):
        if drop_stopwords and raw in _STOPWORDS:
            continue
        tokens.append(raw)
        parts = _SUBTOKEN_PATTERN.findall(raw)
        if len(parts) > 1:
            for part in parts:
                if not (drop_stopwords and part in _STOPWORDS):
                    tokens.append(part)
    return tokens


@dataclass(frozen=True)
class BM25Hit:
    chunk_index: int
    raw_score: float
    normalized_score: float
    term_coverage: float


class BM25LexicalIndex:
    """In-memory BM25Okapi scorer built over a session's ChunkRecord sequence."""

    def __init__(self, chunks: Sequence[ChunkRecord]) -> None:
        self._num_docs = len(chunks)
        self._tokenized_docs: List[List[str]] = [
            tokenize_for_bm25(chunk.text, drop_stopwords=False) for chunk in chunks
        ]
        self._doc_term_sets = [set(doc_tokens) for doc_tokens in self._tokenized_docs]
        non_empty = any(bool(doc) for doc in self._tokenized_docs)
        self._bm25 = BM25Okapi(self._tokenized_docs) if (self._num_docs > 0 and non_empty) else None

    def search(self, query: str, top_k: int = 15) -> List[BM25Hit]:
        """Return top_k positive-scoring BM25 hits sorted descending."""
        if self._bm25 is None or self._num_docs == 0 or top_k <= 0:
            return []

        query_terms = tokenize_for_bm25(query, drop_stopwords=True)
        if not query_terms:
            query_terms = tokenize_for_bm25(query, drop_stopwords=False)
        if not query_terms:
            return []

        unique_query_terms = set(query_terms)
        scores = self._bm25.get_scores(query_terms)
        max_score = float(max(scores)) if len(scores) > 0 else 0.0
        if max_score <= 0.0:
            return []

        scored_indices = sorted(
            (i for i, s in enumerate(scores) if float(s) > 0.0),
            key=lambda i: float(scores[i]),
            reverse=True,
        )[:top_k]

        hits: List[BM25Hit] = []
        for idx in scored_indices:
            raw = float(scores[idx])
            overlap = len(unique_query_terms.intersection(self._doc_term_sets[idx]))
            coverage = overlap / max(1, len(unique_query_terms))
            hits.append(
                BM25Hit(
                    chunk_index=idx,
                    raw_score=raw,
                    normalized_score=round(min(1.0, raw / max_score), 4),
                    term_coverage=round(coverage, 4),
                )
            )
        return hits
