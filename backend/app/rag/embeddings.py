"""Sentence Transformers embedding generator producing L2-normalized vectors."""

from __future__ import annotations

import threading
from collections import OrderedDict
from typing import Sequence

import numpy as np
from sentence_transformers import SentenceTransformer

try:
    import torch
except ImportError:  # pragma: no cover - sentence-transformers depends on torch
    torch = None


class EmbeddingService:
    """Thread-safe wrapper around SentenceTransformer (all-MiniLM-L6-v2) with query caching."""

    def __init__(self, model_name: str = "all-MiniLM-L6-v2", query_cache_size: int = 128) -> None:
        self.model_name = model_name
        self._model: SentenceTransformer | None = None
        self._lock = threading.Lock()
        self._query_cache: OrderedDict[str, np.ndarray] = OrderedDict()
        self._query_cache_size = max(0, query_cache_size)

    @property
    def is_loaded(self) -> bool:
        return self._model is not None

    def _get_model(self) -> SentenceTransformer:
        if self._model is None:
            with self._lock:
                if self._model is None:
                    try:
                        # Prefer locally cached weights first to avoid Hub HTTP timeouts when offline
                        self._model = SentenceTransformer(self.model_name, local_files_only=True)
                    except Exception:
                        self._model = SentenceTransformer(self.model_name)
        return self._model

    @property
    def dimension(self) -> int:
        model = self._get_model()
        getter = getattr(model, "get_embedding_dimension", None) or getattr(
            model, "get_sentence_embedding_dimension"
        )
        dim = getter()
        return int(dim) if dim is not None else 384

    def embed_texts(self, texts: Sequence[str]) -> np.ndarray:
        """Encode passages into L2-normalized float32 embeddings of shape (N, D)."""
        if not texts:
            return np.zeros((0, self.dimension), dtype=np.float32)

        model = self._get_model()
        if torch is not None:
            with torch.inference_mode():
                vectors = model.encode(
                    list(texts),
                    convert_to_numpy=True,
                    normalize_embeddings=True,
                    show_progress_bar=False,
                )
        else:
            vectors = model.encode(
                list(texts),
                convert_to_numpy=True,
                normalize_embeddings=True,
                show_progress_bar=False,
            )
        return np.asarray(vectors, dtype=np.float32)

    def embed_query(self, query: str) -> np.ndarray:
        """Encode a single user query into an L2-normalized float32 vector of shape (1, D)."""
        cache_key = " ".join(query.split())
        if self._query_cache_size > 0 and cache_key:
            with self._lock:
                cached = self._query_cache.get(cache_key)
                if cached is not None:
                    self._query_cache.move_to_end(cache_key)
                    return cached.copy()

        vec = self.embed_texts([query])
        if self._query_cache_size > 0 and cache_key:
            with self._lock:
                self._query_cache[cache_key] = vec
                self._query_cache.move_to_end(cache_key)
                while len(self._query_cache) > self._query_cache_size:
                    self._query_cache.popitem(last=False)
        return vec.copy()
