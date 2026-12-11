"""Sentence Transformers embedding generator producing L2-normalized vectors."""

from __future__ import annotations

import threading
from typing import Sequence

import numpy as np
from sentence_transformers import SentenceTransformer


class EmbeddingService:
    """Thread-safe wrapper around SentenceTransformer (all-MiniLM-L6-v2)."""

    def __init__(self, model_name: str = "all-MiniLM-L6-v2") -> None:
        self.model_name = model_name
        self._model: SentenceTransformer | None = None
        self._lock = threading.Lock()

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
        vectors = model.encode(
            list(texts),
            convert_to_numpy=True,
            normalize_embeddings=True,
            show_progress_bar=False,
        )
        return np.asarray(vectors, dtype=np.float32)

    def embed_query(self, query: str) -> np.ndarray:
        """Encode a single user query into an L2-normalized float32 vector of shape (1, D)."""
        return self.embed_texts([query])
