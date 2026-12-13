"""End-to-end FastAPI tests for validation, session isolation, RAG retrieval, and error handling."""

from __future__ import annotations

import asyncio
import uuid
from pathlib import Path

import httpx
import pytest

from backend.app.config import Settings
from backend.app.main import create_app
from backend.app.rag.llm_client import (
    GeminiLLMClient,
    LLMGenerationResult,
    LLMTimeoutError,
    MissingAPIKeyError,
    QuotaExhaustedError,
)
from tests.conftest import build_synthetic_pdf_bytes


class ASGITestClient:
    """Socket-free synchronous wrapper over httpx.ASGITransport for FastAPI tests."""

    def __init__(self, app) -> None:
        self.app = app

    def request(self, method: str, url: str, **kwargs) -> httpx.Response:
        async def _send() -> httpx.Response:
            transport = httpx.ASGITransport(app=self.app)
            async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
                return await client.request(method, url, **kwargs)

        return asyncio.run(_send())

    def get(self, url: str, **kwargs) -> httpx.Response:
        return self.request("GET", url, **kwargs)

    def post(self, url: str, **kwargs) -> httpx.Response:
        return self.request("POST", url, **kwargs)

    def delete(self, url: str, **kwargs) -> httpx.Response:
        return self.request("DELETE", url, **kwargs)


class StubLLMClient(GeminiLLMClient):
    """Deterministic test double for external Gemini API calls."""

    def __init__(self, mode: str = "ok") -> None:
        super().__init__(api_key="test-key", model_name="gemini-3.5-flash-lite")
        self.mode = mode
        self.calls = 0
        self.suggestion_calls = 0

    def generate_answer(self, system_instruction: str, prompt: str, **kwargs) -> LLMGenerationResult:
        is_suggestion_req = "comprehension questions" in system_instruction
        if is_suggestion_req:
            self.suggestion_calls += 1
        else:
            self.calls += 1

        provider = kwargs.get("provider", "gemini")
        model = kwargs.get("model_override") or self.model_name
        custom_key = kwargs.get("custom_api_key")
        if self.mode == "missing_key" or (provider in ("openai", "anthropic") and not custom_key):
            label = "GEMINI_API_KEY" if provider == "gemini" else f"{provider} API key"
            raise MissingAPIKeyError(f"{label} is not configured.")
        if self.mode == "quota":
            raise QuotaExhaustedError("Gemini API quota exhausted.")
        if self.mode == "timeout":
            raise LLMTimeoutError("Gemini API request timed out.")
        if self.mode == "json_suggestions" and is_suggestion_req:
            return LLMGenerationResult(
                text='["What is the refund window?", "Who approves enterprise discounts?"]',
                model=model,
                llm_time_ms=15.0,
                provider=provider,
            )
        if "outside the topics covered" in system_instruction:
            return LLMGenerationResult(
                text=f"General AI Answer via {provider}:{model}: Croissants use laminated butter dough.",
                model=model,
                llm_time_ms=31.0,
                provider=provider,
            )
        return LLMGenerationResult(
            text=f"NovaSphere targets 99.95% monthly API availability via {provider}:{model} [sample.pdf, p. 1].",
            model=model,
            llm_time_ms=42.5,
            provider=provider,
        )


def make_test_client(
    tmp_path: Path, shared_embedding_service, llm_mode: str = "ok"
) -> tuple[ASGITestClient, StubLLMClient]:
    settings = Settings(
        gemini_api_key="test-key" if llm_mode != "missing_key" else "",
        session_storage_dir=tmp_path / "sessions",
        rate_limit_requests=100,
        rate_limit_window_seconds=60,
        min_similarity_threshold=0.22,
    )
    stub_llm = StubLLMClient(mode=llm_mode)
    app = create_app(
        custom_settings=settings,
        embedding_service=shared_embedding_service,
        llm_client=stub_llm,
    )
    return ASGITestClient(app), stub_llm


def test_health_and_sample_metadata(tmp_path: Path, shared_embedding_service):
    client, _ = make_test_client(tmp_path, shared_embedding_service)
    res = client.get("/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert body["embedding_model"] == "all-MiniLM-L6-v2"

    sample_res = client.get("/api/sample")
    assert sample_res.status_code == 200
    assert sample_res.json()["available"] is True
    assert len(sample_res.json()["suggested_questions"]) >= 3


def test_invalid_file_uploads_and_api_validation(tmp_path: Path, shared_embedding_service):
    client, _ = make_test_client(tmp_path, shared_embedding_service)
    sid = str(uuid.uuid4())

    # Invalid session UUID
    bad_sid = client.get("/api/documents", headers={"X-Session-ID": "not-a-uuid"})
    assert bad_sid.status_code == 400

    # Non-PDF upload
    bad_ext = client.post(
        "/api/documents/upload",
        headers={"X-Session-ID": sid},
        files=[("files", ("notes.txt", b"plain text", "text/plain"))],
    )
    assert bad_ext.status_code == 400

    # Invalid chunk_overlap >= chunk_size
    pdf_bytes = build_synthetic_pdf_bytes(["Valid PDF content here."])
    bad_chunk = client.post(
        "/api/documents/upload",
        headers={"X-Session-ID": sid},
        data={"chunk_size": "200", "chunk_overlap": "200"},
        files=[("files", ("valid.pdf", pdf_bytes, "application/pdf"))],
    )
    assert bad_chunk.status_code == 422

    # Batch upload with one valid PDF and one invalid file must fail atomically (0 docs stored)
    batch_res = client.post(
        "/api/documents/upload",
        headers={"X-Session-ID": sid},
        files=[
            ("files", ("first.pdf", pdf_bytes, "application/pdf")),
            ("files", ("second.txt", b"not a pdf", "text/plain")),
        ],
    )
    assert batch_res.status_code == 400
    assert client.get("/api/documents", headers={"X-Session-ID": sid}).json()["total_documents"] == 0

    # Empty chat question
    empty_q = client.post(
        "/api/chat",
        headers={"X-Session-ID": sid},
        json={"question": "   "},
    )
    assert empty_q.status_code == 422


def test_session_isolation_upload_delete_and_reset(tmp_path: Path, shared_embedding_service):
    client, stub_llm = make_test_client(tmp_path, shared_embedding_service)
    session_a = str(uuid.uuid4())
    session_b = str(uuid.uuid4())

    pdf_a = build_synthetic_pdf_bytes(
        ["NovaSphere Systems maintains a 99.95% monthly uptime SLA and 15 minute Sev-1 PagerDuty escalation."]
    )

    upload_a = client.post(
        "/api/documents/upload",
        headers={"X-Session-ID": session_a},
        files=[("files", ("sla_policy.pdf", pdf_a, "application/pdf"))],
    )
    assert upload_a.status_code == 201
    doc_a_id = upload_a.json()["uploaded_documents"][0]["document_id"]

    # Session B must see zero documents and fail to delete Session A's document
    list_b = client.get("/api/documents", headers={"X-Session-ID": session_b})
    assert list_b.status_code == 200
    assert list_b.json()["total_documents"] == 0

    del_b = client.delete(f"/api/documents/{doc_a_id}", headers={"X-Session-ID": session_b})
    assert del_b.status_code == 404

    # Session A can query its document and receive grounded response + telemetry
    chat_a = client.post(
        "/api/chat",
        headers={"X-Session-ID": session_a},
        json={"question": "What is NovaSphere's monthly uptime SLA?", "top_k": 3},
    )
    assert chat_a.status_code == 200
    chat_body = chat_a.json()
    assert stub_llm.calls == 1
    assert chat_body["grounded"] is True
    assert chat_body["telemetry"]["embedding_dimensions"] == 384
    assert chat_body["telemetry"]["indexed_vectors"] >= 1
    assert len(chat_body["citations"]) >= 1

    # Session B chatting sees zero docs & no leaked history from Session A
    chat_b = client.post(
        "/api/chat",
        headers={"X-Session-ID": session_b},
        json={"question": "What is NovaSphere's monthly uptime SLA?"},
    )
    assert chat_b.status_code == 200
    assert chat_b.json()["insufficient_evidence"] is True
    assert len(chat_b.json()["citations"]) == 0

    # Delete doc from Session A and verify vectors drop to 0
    del_a = client.delete(f"/api/documents/{doc_a_id}", headers={"X-Session-ID": session_a})
    assert del_a.status_code == 200
    assert del_a.json()["indexed_vectors"] == 0

    # Reset Session A clears history too
    reset_a = client.post("/api/session/reset", headers={"X-Session-ID": session_a})
    assert reset_a.status_code == 200
    after_reset = client.get("/api/documents", headers={"X-Session-ID": session_a})
    assert after_reset.json()["chat_history"] == []


def test_missing_answer_handling_skips_llm_when_below_threshold(tmp_path: Path, shared_embedding_service):
    client, stub_llm = make_test_client(tmp_path, shared_embedding_service)
    sid = str(uuid.uuid4())

    pdf_bytes = build_synthetic_pdf_bytes(
        ["Vector search uses FAISS IndexFlatIP with 384-dimensional normalized embeddings."]
    )
    client.post(
        "/api/documents/upload",
        headers={"X-Session-ID": sid},
        files=[("files", ("vectors.pdf", pdf_bytes, "application/pdf"))],
    )

    # Out-of-context query with high threshold uses AI general-knowledge fallback and flags insufficient_evidence
    res = client.post(
        "/api/chat",
        headers={"X-Session-ID": sid},
        json={
            "question": "How do you bake a classic French croissant with salted butter?",
            "min_similarity_threshold": 0.65,
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["insufficient_evidence"] is True
    assert body["grounded"] is False
    assert "General AI Answer" in body["answer"]
    assert "general knowledge" in body["evidence_note"].lower()
    assert stub_llm.calls == 1


@pytest.mark.parametrize(
    ("llm_mode", "expected_status", "expected_fragment"),
    [
        ("missing_key", 503, "GEMINI_API_KEY"),
        ("quota", 429, "quota"),
        ("timeout", 504, "timed out"),
    ],
)
def test_llm_errors_are_surfaced_never_faked(
    tmp_path: Path,
    shared_embedding_service,
    llm_mode: str,
    expected_status: int,
    expected_fragment: str,
):
    client, _ = make_test_client(tmp_path, shared_embedding_service, llm_mode=llm_mode)
    sid = str(uuid.uuid4())
    client.post("/api/documents/sample", headers={"X-Session-ID": sid})

    res = client.post(
        "/api/chat",
        headers={"X-Session-ID": sid},
        json={"question": "What are NovaSphere's production SLAs?"},
    )
    assert res.status_code == expected_status
    assert expected_fragment.lower() in res.json()["detail"].lower()


def test_custom_provider_byok_and_verify_endpoint(tmp_path: Path, shared_embedding_service):
    client, _ = make_test_client(tmp_path, shared_embedding_service, llm_mode="ok")
    sid = str(uuid.uuid4())
    client.post("/api/documents/sample", headers={"X-Session-ID": sid})

    # OpenAI without X-LLM-API-Key must fail clearly with 503
    no_key = client.post(
        "/api/llm/verify",
        headers={"X-Session-ID": sid},
        json={"llm_provider": "openai", "llm_model": "gpt-4o-mini"},
    )
    assert no_key.status_code == 503

    # With X-LLM-API-Key header, verify and chat succeed for OpenAI and Claude
    verify_ok = client.post(
        "/api/llm/verify",
        headers={"X-Session-ID": sid, "X-LLM-API-Key": "sk-test-openai"},
        json={"llm_provider": "openai", "llm_model": "gpt-4o-mini"},
    )
    assert verify_ok.status_code == 200
    assert verify_ok.json()["provider"] == "openai"
    assert verify_ok.json()["model"] == "gpt-4o-mini"

    chat_claude = client.post(
        "/api/chat",
        headers={"X-Session-ID": sid, "X-LLM-API-Key": "sk-ant-test"},
        json={
            "question": "What are NovaSphere's production SLAs?",
            "llm_provider": "anthropic",
            "llm_model": "claude-sonnet-4-20250514",
        },
    )
    assert chat_claude.status_code == 200
    body = chat_claude.json()
    assert body["telemetry"]["retrieval_config"]["llm_provider"] == "anthropic"
    assert body["telemetry"]["retrieval_config"]["llm_model"] == "claude-sonnet-4-20250514"
    assert "anthropic:claude-sonnet-4-20250514" in body["answer"]


def test_custom_pdf_upload_generates_relevant_suggested_questions(tmp_path: Path, shared_embedding_service):
    # 1) LLM JSON mode
    client, _ = make_test_client(tmp_path / "llm", shared_embedding_service, llm_mode="json_suggestions")
    sid = str(uuid.uuid4())
    custom_pdf = build_synthetic_pdf_bytes(
        [
            "Refund Policy: Customers may request a full refund within 30 calendar days of purchase.\n"
            "Enterprise Discounts: Volume discounts above 25% require VP Finance approval."
        ]
    )
    up = client.post(
        "/api/documents/upload",
        headers={"X-Session-ID": sid},
        files=[("files", ("billing_policy.pdf", custom_pdf, "application/pdf"))],
    )
    assert up.status_code == 201
    questions = up.json()["suggested_questions"]
    assert "What is the refund window?" in questions
    assert "Who approves enterprise discounts?" in questions

    # 2) Heuristic fallback mode when no API key is configured
    client_nokey, _ = make_test_client(tmp_path / "heur", shared_embedding_service, llm_mode="missing_key")
    sid2 = str(uuid.uuid4())
    up2 = client_nokey.post(
        "/api/documents/upload",
        headers={"X-Session-ID": sid2},
        files=[("files", ("billing_policy.pdf", custom_pdf, "application/pdf"))],
    )
    assert up2.status_code == 201
    heur_questions = up2.json()["suggested_questions"]
    assert len(heur_questions) >= 2
    assert any("billing_policy.pdf" in q for q in heur_questions)

    # Deleting document clears suggested_questions back to empty
    doc_id = up2.json()["uploaded_documents"][0]["document_id"]
    deleted = client_nokey.delete(f"/api/documents/{doc_id}", headers={"X-Session-ID": sid2})
    assert deleted.status_code == 200
    assert deleted.json()["suggested_questions"] == []


def _parse_sse_events(raw_body: str) -> list[tuple[str, dict]]:
    import json

    events: list[tuple[str, dict]] = []
    for block in raw_body.strip().split("\n\n"):
        if not block.strip():
            continue
        event_name = "message"
        data_lines: list[str] = []
        for line in block.splitlines():
            if line.startswith("event:"):
                event_name = line[6:].strip()
            elif line.startswith("data:"):
                data_lines.append(line[5:].strip())
        if data_lines:
            events.append((event_name, json.loads("\n".join(data_lines))))
    return events


def test_chat_stream_sse_and_gemini_thinking_config(tmp_path: Path, shared_embedding_service):
    from backend.app.rag.llm_client import _build_gemini_config

    cfg_v3 = _build_gemini_config("gemini-3.5-flash-lite", "sys", 0.2, 1200)
    assert cfg_v3.thinking_config is not None
    assert str(cfg_v3.thinking_config.thinking_level).lower().endswith("minimal")

    cfg_v25 = _build_gemini_config("gemini-2.5-flash", "sys", 0.2, 1200)
    assert cfg_v25.thinking_config is not None
    assert cfg_v25.thinking_config.thinking_budget == 0

    client, _ = make_test_client(tmp_path, shared_embedding_service, llm_mode="ok")
    sid = str(uuid.uuid4())
    client.post("/api/documents/sample", headers={"X-Session-ID": sid})

    stream_res = client.post(
        "/api/chat/stream",
        headers={"X-Session-ID": sid},
        json={"question": "What are NovaSphere's production SLAs?"},
    )
    assert stream_res.status_code == 200
    assert "text/event-stream" in stream_res.headers.get("content-type", "")
    parsed = _parse_sse_events(stream_res.text)
    event_names = [name for name, _ in parsed]
    assert event_names == ["meta", "delta", "done"]
    assert len(parsed[0][1]["citations"]) >= 1
    assert "99.95%" in parsed[1][1]["text"]
    assert len(parsed[2][1]["history"]) == 2

    # Out-of-context SSE query streams AI fallback answer cleanly while flagging insufficient_evidence=True
    oos_res = client.post(
        "/api/chat/stream",
        headers={"X-Session-ID": sid},
        json={"question": "How do you bake chocolate chip cookies?"},
    )
    assert oos_res.status_code == 200
    oos_events = _parse_sse_events(oos_res.text)
    assert [name for name, _ in oos_events] == ["meta", "delta", "done"]
    assert oos_events[0][1]["insufficient_evidence"] is True
    assert oos_events[2][1]["insufficient_evidence"] is True
    assert oos_events[2][1]["grounded"] is False
    assert "General AI Answer" in oos_events[2][1]["answer"]

    # LLM errors must emit explicit error event, never fake answers
    err_client, _ = make_test_client(tmp_path / "err", shared_embedding_service, llm_mode="quota")
    sid_err = str(uuid.uuid4())
    err_client.post("/api/documents/sample", headers={"X-Session-ID": sid_err})
    err_res = err_client.post(
        "/api/chat/stream",
        headers={"X-Session-ID": sid_err},
        json={"question": "What are NovaSphere's production SLAs?"},
    )
    err_events = _parse_sse_events(err_res.text)
    assert err_events[-1][0] == "error"
    assert err_events[-1][1]["status_code"] == 429


def test_pdf_page_preview_and_highlight_isolation(tmp_path: Path, shared_embedding_service):
    client, _ = make_test_client(tmp_path, shared_embedding_service, llm_mode="ok")
    sid_a = str(uuid.uuid4())
    sid_b = str(uuid.uuid4())
    pdf_bytes = build_synthetic_pdf_bytes(
        [
            "Page one introduces NovaSphere Meridian Search.",
            "Page two defines 500-token chunks with 100-token overlap.",
        ]
    )
    up = client.post(
        "/api/documents/upload",
        headers={"X-Session-ID": sid_a},
        files=[("files", ("preview_test.pdf", pdf_bytes, "application/pdf"))],
    )
    assert up.status_code == 201
    doc_id = up.json()["uploaded_documents"][0]["document_id"]

    # Render page 2 with excerpt highlight
    preview_res = client.get(
        f"/api/documents/{doc_id}/page/2",
        params={"highlight": "500-token chunks with 100-token overlap"},
        headers={"X-Session-ID": sid_a},
    )
    assert preview_res.status_code == 200
    assert preview_res.headers.get("content-type", "").startswith("image/png")
    assert preview_res.content[:8] == b"\x89PNG\r\n\x1a\n"

    # Session B cannot preview Session A's PDF
    isolated = client.get(f"/api/documents/{doc_id}/page/1", headers={"X-Session-ID": sid_b})
    assert isolated.status_code == 404

    # Invalid page number returns 400
    bad_page = client.get(f"/api/documents/{doc_id}/page/99", headers={"X-Session-ID": sid_a})
    assert bad_page.status_code == 400


def test_per_document_scope_filtering(tmp_path: Path, shared_embedding_service):
    client, _ = make_test_client(tmp_path, shared_embedding_service, llm_mode="ok")
    sid = str(uuid.uuid4())
    pdf_a = build_synthetic_pdf_bytes(["Alpha contract payment terms: Net 45 days."])
    pdf_b = build_synthetic_pdf_bytes(["Beta security audit cadence: quarterly SOC2 review."])
    up = client.post(
        "/api/documents/upload",
        headers={"X-Session-ID": sid},
        files=[
            ("files", ("alpha.pdf", pdf_a, "application/pdf")),
            ("files", ("beta.pdf", pdf_b, "application/pdf")),
        ],
    )
    assert up.status_code == 201
    docs = {d["filename"]: d["document_id"] for d in up.json()["uploaded_documents"]}

    scoped = client.post(
        "/api/chat",
        headers={"X-Session-ID": sid},
        json={
            "question": "What are the payment terms?",
            "document_ids": [docs["alpha.pdf"]],
        },
    )
    assert scoped.status_code == 200
    citations = scoped.json()["citations"]
    assert len(citations) >= 1
    assert all(c["document_id"] == docs["alpha.pdf"] for c in citations)


def test_multi_worker_session_reload_and_sqlite_rate_limiter(tmp_path: Path):
    import os

    import numpy as np
    from fastapi import HTTPException

    from backend.app.models.schemas import ChatHistoryItem
    from backend.app.services.security import SQLiteRateLimiter
    from backend.app.services.session_store import SessionStore

    storage_dir = tmp_path / "shared_sessions"
    sid = str(uuid.uuid4())

    worker_a = SessionStore(storage_dir=storage_dir, ttl_seconds=3600, embedding_dim=384)
    worker_b = SessionStore(storage_dir=storage_dir, ttl_seconds=3600, embedding_dim=384)

    # Both workers warm their in-memory cache first
    ws_a = worker_a.get_or_create(sid)
    ws_b = worker_b.get_or_create(sid)
    assert len(ws_a.chat_history) == 0
    assert len(ws_b.chat_history) == 0

    # Ensure mtime tick on slower filesystems if needed, then worker A persists a turn
    worker_a.append_chat_turns(
        sid,
        ChatHistoryItem(id="u1", role="user", content="Ping", timestamp="2026-01-01T00:00:00Z"),
        ChatHistoryItem(id="a1", role="assistant", content="Pong", timestamp="2026-01-01T00:00:01Z"),
    )
    # Bump disk mtime explicitly so even coarse timestamp resolution registers change
    state_file = storage_dir / sid / "state.json"
    st = state_file.stat()
    os.utime(state_file, (st.st_atime + 2.0, st.st_mtime + 2.0))

    ws_b_reloaded = worker_b.get_or_create(sid)
    assert len(ws_b_reloaded.chat_history) == 2
    assert ws_b_reloaded.chat_history[1].content == "Pong"
    assert isinstance(ws_b_reloaded.embeddings, np.ndarray)

    # Verify SQLiteRateLimiter shares sliding-window quota across separate worker instances
    db_path = tmp_path / ".rate_limits.sqlite3"
    limiter_a = SQLiteRateLimiter(db_path=db_path, max_requests=3, window_seconds=60)
    limiter_b = SQLiteRateLimiter(db_path=db_path, max_requests=3, window_seconds=60)
    limiter_a.check(f"127.0.0.1:{sid}")
    limiter_b.check(f"127.0.0.1:{sid}")
    limiter_a.check(f"127.0.0.1:{sid}")
    with pytest.raises(HTTPException) as exc_info:
        limiter_b.check(f"127.0.0.1:{sid}")
    assert exc_info.value.status_code == 429

