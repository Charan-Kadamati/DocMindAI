"""Application configuration loaded from environment variables."""

from __future__ import annotations

import os
from functools import lru_cache
from pathlib import Path
from typing import List

from dotenv import load_dotenv
from pydantic import BaseModel, Field

# Load root .env and backend/.env if present (never override explicit process env vars)
_BACKEND_DIR = Path(__file__).resolve().parents[1]
_ROOT_DIR = Path(__file__).resolve().parents[2]
load_dotenv(_ROOT_DIR / ".env", override=False)
load_dotenv(_BACKEND_DIR / ".env", override=False)


def _default_session_storage_dir() -> Path:
    explicit = os.getenv("SESSION_STORAGE_DIR", "").strip()
    if explicit:
        return Path(explicit).resolve()
    if os.getenv("VERCEL"):
        return Path("/tmp/documind_sessions").resolve()
    return (_BACKEND_DIR / "storage" / "sessions").resolve()


def _default_sample_pdf_path() -> Path:
    repo_sample = _ROOT_DIR / "samples" / "NovaSphere_AI_Engineering_Handbook.pdf"
    if repo_sample.exists():
        return repo_sample
    backend_sample = _BACKEND_DIR / "samples" / "NovaSphere_AI_Engineering_Handbook.pdf"
    return backend_sample if backend_sample.exists() else repo_sample


def _parse_cors_origins(raw: str) -> List[str]:
    origins = [origin.strip() for origin in raw.split(",") if origin.strip()]
    for env_host_key in ("VERCEL_URL", "VERCEL_BRANCH_URL", "VERCEL_PROJECT_PRODUCTION_URL"):
        host = os.getenv(env_host_key, "").strip().rstrip("/")
        if host:
            origin = host if host.startswith("http") else f"https://{host}"
            if origin not in origins:
                origins.append(origin)
    return origins or ["http://localhost:3000", "http://127.0.0.1:3000"]


class Settings(BaseModel):
    """Runtime settings for DocuMind AI backend."""

    app_name: str = "DocuMind AI API"
    app_version: str = "1.0.0"

    gemini_api_key: str = Field(default_factory=lambda: os.getenv("GEMINI_API_KEY", "").strip())
    gemini_model: str = Field(default_factory=lambda: os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite").strip())
    embedding_model: str = Field(default_factory=lambda: os.getenv("EMBEDDING_MODEL", "all-MiniLM-L6-v2").strip())

    # Default RAG hyperparameters
    default_chunk_size: int = Field(default_factory=lambda: int(os.getenv("DEFAULT_CHUNK_SIZE", "500")))
    default_chunk_overlap: int = Field(default_factory=lambda: int(os.getenv("DEFAULT_CHUNK_OVERLAP", "100")))
    default_top_k: int = Field(default_factory=lambda: int(os.getenv("DEFAULT_TOP_K", "5")))
    default_retrieval_mode: str = Field(
        default_factory=lambda: os.getenv("DEFAULT_RETRIEVAL_MODE", "hybrid").strip().lower()
    )
    min_similarity_threshold: float = Field(
        default_factory=lambda: float(os.getenv("MIN_SIMILARITY_THRESHOLD", "0.20"))
    )

    # Security, upload & session limits
    max_upload_mb: int = Field(default_factory=lambda: int(os.getenv("MAX_UPLOAD_MB", "15")))
    max_files_per_upload: int = Field(default_factory=lambda: int(os.getenv("MAX_FILES_PER_UPLOAD", "5")))
    max_docs_per_session: int = Field(default_factory=lambda: int(os.getenv("MAX_DOCS_PER_SESSION", "10")))
    max_chunks_per_session: int = Field(default_factory=lambda: int(os.getenv("MAX_CHUNKS_PER_SESSION", "2000")))
    session_ttl_seconds: int = Field(default_factory=lambda: int(os.getenv("SESSION_TTL_SECONDS", "3600")))
    session_storage_dir: Path = Field(default_factory=_default_session_storage_dir)

    # Rate limiting & timeouts
    rate_limit_requests: int = Field(default_factory=lambda: int(os.getenv("RATE_LIMIT_REQUESTS", "30")))
    rate_limit_window_seconds: int = Field(default_factory=lambda: int(os.getenv("RATE_LIMIT_WINDOW_SECONDS", "60")))
    redis_url: str = Field(default_factory=lambda: os.getenv("REDIS_URL", "").strip())
    llm_timeout_seconds: int = Field(default_factory=lambda: int(os.getenv("LLM_TIMEOUT_SECONDS", "30")))
    max_history_turns: int = Field(default_factory=lambda: int(os.getenv("MAX_HISTORY_TURNS", "6")))

    cors_origins: List[str] = Field(
        default_factory=lambda: _parse_cors_origins(
            os.getenv("CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000")
        )
    )

    sample_pdf_path: Path = Field(default_factory=_default_sample_pdf_path)

    @property
    def max_upload_bytes(self) -> int:
        return self.max_upload_mb * 1024 * 1024


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return cached settings instance."""
    return Settings()
