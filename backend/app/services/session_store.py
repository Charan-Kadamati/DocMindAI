"""Session-isolated persistent store for documents, chunks, vectors, and chat history."""

from __future__ import annotations

import json
import logging
import shutil
import threading
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Dict, List

import numpy as np

from ..models.schemas import ChatHistoryItem, ChunkRecord, DocumentRecord
from ..rag.vector_store import FaissVectorStore

logger = logging.getLogger("documind.sessions")


@dataclass
class SessionWorkspace:
    session_id: str
    created_at: float
    last_accessed_at: float
    documents: List[DocumentRecord] = field(default_factory=list)
    chunks: List[ChunkRecord] = field(default_factory=list)
    embeddings: np.ndarray = field(default_factory=lambda: np.zeros((0, 384), dtype=np.float32))
    vector_store: FaissVectorStore = field(default_factory=lambda: FaissVectorStore(384))
    chat_history: List[ChatHistoryItem] = field(default_factory=list)
    suggested_questions: List[str] = field(default_factory=list)
    state_mtime: float = 0.0


class SessionStore:
    """Manages strictly isolated per-session RAG workspaces with disk persistence and TTL."""

    def __init__(
        self,
        storage_dir: Path,
        ttl_seconds: int = 3600,
        embedding_dim: int = 384,
        max_docs_per_session: int = 10,
        max_chunks_per_session: int = 2000,
    ) -> None:
        self.storage_dir = Path(storage_dir).resolve()
        self.storage_dir.mkdir(parents=True, exist_ok=True)
        self.ttl_seconds = ttl_seconds
        self.embedding_dim = embedding_dim
        self.max_docs_per_session = max_docs_per_session
        self.max_chunks_per_session = max_chunks_per_session
        self._cache: Dict[str, SessionWorkspace] = {}
        self._lock = threading.RLock()

    def _session_path(self, session_id: str) -> Path:
        # session_id is already UUID-validated, and we double-check path containment.
        candidate = (self.storage_dir / session_id).resolve()
        if candidate.parent != self.storage_dir:
            raise ValueError("Invalid session storage path.")
        return candidate

    def _persist_locked(self, ws: SessionWorkspace, save_embeddings: bool = True) -> None:
        sdir = self._session_path(ws.session_id)
        sdir.mkdir(parents=True, exist_ok=True)

        state = {
            "session_id": ws.session_id,
            "created_at": ws.created_at,
            "last_accessed_at": ws.last_accessed_at,
            "documents": [doc.model_dump() for doc in ws.documents],
            "chunks": [chunk.model_dump() for chunk in ws.chunks],
            "chat_history": [item.model_dump() for item in ws.chat_history],
            "suggested_questions": list(ws.suggested_questions),
        }
        state_tmp = sdir / "state.json.tmp"
        state_file = sdir / "state.json"
        state_tmp.write_text(json.dumps(state, ensure_ascii=False), encoding="utf-8")
        state_tmp.replace(state_file)
        try:
            ws.state_mtime = state_file.stat().st_mtime
        except OSError:
            pass

        if save_embeddings:
            emb_tmp = sdir / "embeddings.tmp.npy"
            emb_file = sdir / "embeddings.npy"
            np.save(emb_tmp, np.ascontiguousarray(ws.embeddings, dtype=np.float32), allow_pickle=False)
            emb_tmp.replace(emb_file)

    def _load_from_disk_locked(self, session_id: str) -> SessionWorkspace | None:
        sdir = self._session_path(session_id)
        state_file = sdir / "state.json"
        emb_file = sdir / "embeddings.npy"
        if not state_file.exists():
            return None

        try:
            state_mtime = state_file.stat().st_mtime
            raw = json.loads(state_file.read_text(encoding="utf-8"))
            now = time.time()
            last_access = float(raw.get("last_accessed_at", now))
            if self.ttl_seconds > 0 and (now - last_access) > self.ttl_seconds:
                shutil.rmtree(sdir, ignore_errors=True)
                return None

            documents = [DocumentRecord(**d) for d in raw.get("documents", [])]
            chunks = [ChunkRecord(**c) for c in raw.get("chunks", [])]
            chat_history = [ChatHistoryItem(**h) for h in raw.get("chat_history", [])]
            suggested_questions = [str(q) for q in raw.get("suggested_questions", [])]

            if emb_file.exists():
                loaded_emb = np.load(emb_file, allow_pickle=False)
                embeddings = np.ascontiguousarray(loaded_emb, dtype=np.float32)
            else:
                embeddings = np.zeros((0, self.embedding_dim), dtype=np.float32)

            if embeddings.ndim != 2 or (embeddings.size > 0 and embeddings.shape[1] != self.embedding_dim):
                embeddings = np.zeros((0, self.embedding_dim), dtype=np.float32)

            if len(chunks) != embeddings.shape[0]:
                # Consistency guard: truncate or reset mismatched state safely
                logger.warning("Session %s chunk/embedding count mismatch; resetting empty index.", session_id)
                documents = []
                chunks = []
                embeddings = np.zeros((0, self.embedding_dim), dtype=np.float32)

            vector_store = FaissVectorStore.from_embeddings(embeddings, dimension=self.embedding_dim)
            return SessionWorkspace(
                session_id=session_id,
                created_at=float(raw.get("created_at", now)),
                last_accessed_at=now,
                documents=documents,
                chunks=chunks,
                embeddings=embeddings,
                vector_store=vector_store,
                chat_history=chat_history,
                suggested_questions=suggested_questions,
                state_mtime=state_mtime,
            )
        except Exception as exc:
            logger.warning("Failed to load session %s from disk: %s", session_id, exc)
            return None

    def get_or_create(self, session_id: str) -> SessionWorkspace:
        """Fetch an active session workspace or initialize a fresh isolated one."""
        with self._lock:
            now = time.time()
            ws = self._cache.get(session_id)
            if ws is not None:
                if self.ttl_seconds > 0 and (now - ws.last_accessed_at) > self.ttl_seconds:
                    self.reset_session(session_id)
                    ws = None
                else:
                    # Reload from shared disk if another worker process updated or purged state.json.
                    state_file = self._session_path(session_id) / "state.json"
                    if state_file.exists():
                        try:
                            disk_mtime = state_file.stat().st_mtime
                        except OSError:
                            disk_mtime = ws.state_mtime
                        if disk_mtime != ws.state_mtime:
                            loaded = self._load_from_disk_locked(session_id)
                            if loaded is not None:
                                self._cache[session_id] = loaded
                                return loaded
                            self._cache.pop(session_id, None)
                            ws = None
                    elif ws.state_mtime > 0:
                        self._cache.pop(session_id, None)
                        ws = None

                    if ws is not None:
                        ws.last_accessed_at = now
                        return ws

            loaded = self._load_from_disk_locked(session_id)
            if loaded is not None:
                self._cache[session_id] = loaded
                return loaded

            ws = SessionWorkspace(
                session_id=session_id,
                created_at=now,
                last_accessed_at=now,
                embeddings=np.zeros((0, self.embedding_dim), dtype=np.float32),
                vector_store=FaissVectorStore(self.embedding_dim),
            )
            self._cache[session_id] = ws
            self._persist_locked(ws)
            return ws

    def _pdf_dir_locked(self, session_id: str) -> Path:
        pdir = self._session_path(session_id) / "pdfs"
        pdir.mkdir(parents=True, exist_ok=True)
        return pdir

    def save_pdf_bytes(self, session_id: str, document_id: str, raw_bytes: bytes) -> None:
        """Persist raw uploaded PDF bytes inside the isolated session directory for preview rendering."""
        if not document_id or not all(ch.isalnum() or ch in "-_" for ch in document_id):
            raise ValueError("Invalid document identifier.")
        with self._lock:
            pdir = self._pdf_dir_locked(session_id)
            target = (pdir / f"{document_id}.pdf").resolve()
            if target.parent != pdir.resolve():
                raise ValueError("Invalid PDF storage path.")
            target.write_bytes(raw_bytes)

    def get_pdf_path(self, session_id: str, document_id: str) -> Path | None:
        """Return stored PDF path for caller session if present on disk."""
        if not document_id or not all(ch.isalnum() or ch in "-_" for ch in document_id):
            return None
        with self._lock:
            pdir = (self._session_path(session_id) / "pdfs").resolve()
            candidate = (pdir / f"{document_id}.pdf").resolve()
            if candidate.parent == pdir and candidate.exists():
                return candidate
            return None

    def add_document_data(
        self,
        session_id: str,
        document: DocumentRecord,
        chunks: List[ChunkRecord],
        embeddings: np.ndarray,
    ) -> SessionWorkspace:
        """Append a newly processed document and its vectors to the session."""
        with self._lock:
            ws = self.get_or_create(session_id)

            if len(ws.documents) + 1 > self.max_docs_per_session:
                raise ValueError(
                    f"Session document limit reached ({self.max_docs_per_session} documents max). "
                    "Remove a document or reset your session."
                )

            if len(ws.chunks) + len(chunks) > self.max_chunks_per_session:
                raise ValueError(
                    f"Session chunk limit exceeded ({self.max_chunks_per_session} chunks max). "
                    "Increase chunk size or remove older documents."
                )

            arr = np.ascontiguousarray(embeddings, dtype=np.float32)
            ws.documents.append(document)
            ws.chunks.extend(chunks)
            if ws.embeddings.shape[0] == 0:
                ws.embeddings = arr
            else:
                ws.embeddings = np.vstack([ws.embeddings, arr])
            ws.vector_store.add(arr)
            ws.last_accessed_at = time.time()
            self._persist_locked(ws)
            return ws

    def delete_document(self, session_id: str, document_id: str) -> tuple[DocumentRecord | None, SessionWorkspace]:
        """Remove a document from the caller's session and rebuild its FAISS index."""
        with self._lock:
            ws = self.get_or_create(session_id)
            target = next((d for d in ws.documents if d.document_id == document_id), None)
            if target is None:
                return None, ws

            keep_indices = [idx for idx, c in enumerate(ws.chunks) if c.document_id != document_id]
            ws.documents = [d for d in ws.documents if d.document_id != document_id]
            ws.chunks = [ws.chunks[idx] for idx in keep_indices]

            if keep_indices and ws.embeddings.shape[0] > 0:
                ws.embeddings = np.ascontiguousarray(ws.embeddings[keep_indices], dtype=np.float32)
            else:
                ws.embeddings = np.zeros((0, self.embedding_dim), dtype=np.float32)

            ws.vector_store = FaissVectorStore.from_embeddings(ws.embeddings, dimension=self.embedding_dim)
            ws.last_accessed_at = time.time()
            pdf_file = self.get_pdf_path(session_id, document_id)
            if pdf_file is not None:
                pdf_file.unlink(missing_ok=True)
            self._persist_locked(ws)
            return target, ws

    def append_chat_turns(
        self,
        session_id: str,
        user_item: ChatHistoryItem,
        assistant_item: ChatHistoryItem,
    ) -> List[ChatHistoryItem]:
        """Persist a user/assistant exchange to the session's conversation history."""
        with self._lock:
            ws = self.get_or_create(session_id)
            ws.chat_history.append(user_item)
            ws.chat_history.append(assistant_item)
            ws.last_accessed_at = time.time()
            self._persist_locked(ws, save_embeddings=False)
            return list(ws.chat_history)

    def set_suggested_questions(self, session_id: str, questions: List[str]) -> List[str]:
        """Persist document-specific suggested questions for the session."""
        with self._lock:
            ws = self.get_or_create(session_id)
            ws.suggested_questions = list(questions)
            ws.last_accessed_at = time.time()
            self._persist_locked(ws, save_embeddings=False)
            return list(ws.suggested_questions)

    def clear_chat_history(self, session_id: str) -> None:
        """Clear chat history while retaining uploaded documents."""
        with self._lock:
            ws = self.get_or_create(session_id)
            ws.chat_history = []
            ws.last_accessed_at = time.time()
            self._persist_locked(ws, save_embeddings=False)

    def reset_session(self, session_id: str) -> None:
        """Delete all documents, vectors, and chat history for a session."""
        with self._lock:
            self._cache.pop(session_id, None)
            sdir = self._session_path(session_id)
            if sdir.exists():
                shutil.rmtree(sdir, ignore_errors=True)

    def cleanup_expired_sessions(self) -> int:
        """Purge expired sessions from memory and disk."""
        if self.ttl_seconds <= 0:
            return 0
        removed = 0
        now = time.time()
        with self._lock:
            expired_ids = [
                sid
                for sid, ws in self._cache.items()
                if (now - ws.last_accessed_at) > self.ttl_seconds
            ]
            for sid in expired_ids:
                self.reset_session(sid)
                removed += 1

            for entry in self.storage_dir.iterdir():
                if not entry.is_dir():
                    continue
                state_file = entry / "state.json"
                if not state_file.exists():
                    continue
                try:
                    raw = json.loads(state_file.read_text(encoding="utf-8"))
                    if (now - float(raw.get("last_accessed_at", 0))) > self.ttl_seconds:
                        shutil.rmtree(entry, ignore_errors=True)
                        self._cache.pop(entry.name, None)
                        removed += 1
                except Exception:
                    continue
        return removed

    def active_session_count(self) -> int:
        with self._lock:
            disk_dirs = sum(1 for p in self.storage_dir.iterdir() if p.is_dir())
            return max(len(self._cache), disk_dirs)
