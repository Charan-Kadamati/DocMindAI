"""FAISS CPU vector store using exact Inner Product over L2-normalized vectors."""

from __future__ import annotations

from typing import List, Tuple

import faiss
import numpy as np


class FaissVectorStore:
    """Session-scoped FAISS IndexFlatIP store.

    Because embeddings are L2-normalized before insertion, inner product (IP)
    equals exact cosine similarity in [-1.0, 1.0]. We deliberately never load
    untrusted serialized `.faiss` binaries from disk or uploads; instead, the
    in-memory index is rebuilt deterministically from validated float32 arrays.
    """

    def __init__(self, dimension: int = 384) -> None:
        if dimension <= 0:
            raise ValueError("Embedding dimension must be positive.")
        self.dimension = dimension
        self._index = faiss.IndexFlatIP(dimension)

    @property
    def total_vectors(self) -> int:
        return int(self._index.ntotal)

    def add(self, vectors: np.ndarray) -> None:
        """Add float32 embeddings of shape (N, D) into the FAISS index."""
        if vectors.size == 0:
            return
        arr = np.ascontiguousarray(vectors, dtype=np.float32)
        if arr.ndim != 2 or arr.shape[1] != self.dimension:
            raise ValueError(
                f"Expected embeddings of shape (N, {self.dimension}), got {arr.shape}."
            )
        self._index.add(arr)

    def search(self, query_vector: np.ndarray, top_k: int = 5) -> List[Tuple[int, float]]:
        """Return up to top_k (vector_idx, cosine_similarity) pairs sorted descending."""
        if self.total_vectors == 0 or top_k <= 0:
            return []

        q = np.ascontiguousarray(query_vector, dtype=np.float32)
        if q.ndim == 1:
            q = q.reshape(1, -1)
        if q.shape[1] != self.dimension:
            raise ValueError(
                f"Query embedding dimension {q.shape[1]} does not match index dimension {self.dimension}."
            )

        k = min(top_k, self.total_vectors)
        scores, indices = self._index.search(q, k)

        results: List[Tuple[int, float]] = []
        for idx, score in zip(indices[0].tolist(), scores[0].tolist(), strict=True):
            if idx < 0:
                continue
            clamped = float(max(-1.0, min(1.0, score)))
            results.append((int(idx), clamped))
        return results

    @classmethod
    def from_embeddings(cls, vectors: np.ndarray, dimension: int = 384) -> "FaissVectorStore":
        """Reconstruct a fresh FAISS index from a validated float32 numpy array."""
        store = cls(dimension=dimension)
        if vectors.size > 0:
            store.add(vectors)
        return store
