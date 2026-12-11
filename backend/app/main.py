"""FastAPI application entrypoint for DocuMind AI."""

from __future__ import annotations

import logging
import threading
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from backend.app.api.routes import router
from backend.app.config import Settings, get_settings
from backend.app.rag.embeddings import EmbeddingService
from backend.app.rag.llm_client import GeminiLLMClient
from backend.app.rag.pipeline import RAGPipeline
from backend.app.services.security import SlidingWindowRateLimiter
from backend.app.services.session_store import SessionStore

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
)
logger = logging.getLogger("documind.main")


def create_app(
    custom_settings: Settings | None = None,
    embedding_service: EmbeddingService | None = None,
    llm_client: GeminiLLMClient | None = None,
) -> FastAPI:
    """Create and configure the FastAPI application instance."""
    settings = custom_settings or get_settings()
    emb = embedding_service or EmbeddingService(model_name=settings.embedding_model)
    llm = llm_client or GeminiLLMClient(
        api_key=settings.gemini_api_key,
        model_name=settings.gemini_model,
        timeout_seconds=settings.llm_timeout_seconds,
    )

    pipeline = RAGPipeline(
        embedding_service=emb,
        llm_client=llm,
        default_chunk_size=settings.default_chunk_size,
        default_chunk_overlap=settings.default_chunk_overlap,
        default_top_k=settings.default_top_k,
        min_similarity_threshold=settings.min_similarity_threshold,
        max_upload_bytes=settings.max_upload_bytes,
        max_history_turns=settings.max_history_turns,
    )

    session_store = SessionStore(
        storage_dir=settings.session_storage_dir,
        ttl_seconds=settings.session_ttl_seconds,
        embedding_dim=384,
        max_docs_per_session=settings.max_docs_per_session,
        max_chunks_per_session=settings.max_chunks_per_session,
    )
    rate_limiter = SlidingWindowRateLimiter(
        max_requests=settings.rate_limit_requests,
        window_seconds=settings.rate_limit_window_seconds,
    )

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        removed = session_store.cleanup_expired_sessions()
        if removed:
            logger.info("Cleaned up %d expired session(s) on startup.", removed)

        if not emb.is_loaded:
            def _warmup_embeddings() -> None:
                try:
                    emb._get_model()
                    logger.info("Preloaded embedding model '%s' in background.", emb.model_name)
                except Exception as exc:
                    logger.warning("Background embedding warmup skipped: %s", exc)

            threading.Thread(target=_warmup_embeddings, name="emb-warmup", daemon=True).start()
        yield

    app = FastAPI(
        title=settings.app_name,
        version=settings.app_version,
        description=(
            "Retrieval-Augmented Generation API powered by PyMuPDF, Sentence Transformers "
            "(all-MiniLM-L6-v2), FAISS CPU, and Google Gemini."
        ),
        lifespan=lifespan,
    )

    app.state.settings = settings
    app.state.session_store = session_store
    app.state.pipeline = pipeline
    app.state.rate_limiter = rate_limiter

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=False,
        allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
        allow_headers=["Content-Type", "X-Session-ID", "X-LLM-API-Key"],
        expose_headers=["X-Session-ID"],
    )

    @app.exception_handler(Exception)
    async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
        logger.exception("Unhandled server exception on %s %s", request.method, request.url.path)
        return JSONResponse(
            status_code=500,
            content={"detail": "An internal server error occurred while processing your request."},
        )

    app.include_router(router)
    return app


app = create_app()
