"""Sentence Transformers embedding generator producing L2-normalized vectors."""

from __future__ import annotations

import threading
from collections import OrderedDict
from typing import List, Sequence, Tuple

import numpy as np
from sentence_transformers import SentenceTransformer

try:
    import torch
except ImportError:  # pragma: no cover - sentence-transformers depends on torch
    torch = None

# all-MiniLM-L6-v2 truncates inputs past 256 WordPiece tokens (~190 English words).
# Passages exceeding _MAX_WINDOW_WORDS are encoded via overlapping sub-windows and mean-pooled.
_MAX_WINDOW_WORDS = 180
_WINDOW_OVERLAP_WORDS = 30


def _split_for_model_window(
    text: str,
    max_words: int = _MAX_WINDOW_WORDS,
    overlap_words: int = _WINDOW_OVERLAP_WORDS,
) -> List[str]:
    words = text.split()
    if len(words) <= max_words:
        return [text]
    step = max(1, max_words - overlap_words)
    windows: List[str] = []
    start = 0
    while start < len(words):
        end = min(start + max_words, len(words))
        windows.append(" ".join(words[start:end]))
        if end >= len(words):
            break
        start += step
    return windows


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

    def _encode_batch(self, texts: Sequence[str]) -> np.ndarray:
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

    def embed_texts(self, texts: Sequence[str]) -> np.ndarray:
        """Encode passages into L2-normalized float32 embeddings, mean-pooling sub-windows for long chunks."""
        if not texts:
            return np.zeros((0, self.dimension), dtype=np.float32)

        flat_windows: List[str] = []
        spans: List[Tuple[int, int]] = []
        needs_pooling = False

        for text in texts:
            sub_windows = _split_for_model_window(text)
            if len(sub_windows) > 1:
                needs_pooling = True
            start_idx = len(flat_windows)
            flat_windows.extend(sub_windows)
            spans.append((start_idx, len(flat_windows)))

        encoded = self._encode_batch(flat_windows)
        if not needs_pooling:
            return encoded

        pooled = np.zeros((len(texts), encoded.shape[1]), dtype=np.float32)
        for out_idx, (start_idx, end_idx) in enumerate(spans):
            if end_idx - start_idx == 1:
                pooled[out_idx] = encoded[start_idx]
            else:
                avg = np.mean(encoded[start_idx:end_idx], axis=0)
                norm = float(np.linalg.norm(avg))
                pooled[out_idx] = avg / norm if norm > 0.0 else avg
        return pooled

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
