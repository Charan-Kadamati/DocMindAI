"""Security utilities: session ID validation and sliding-window rate limiting."""

from __future__ import annotations

import threading
import time
import uuid
from collections import defaultdict, deque
from typing import Deque, Dict

from fastapi import HTTPException, Request, status


def resolve_session_id(raw_session_id: str | None) -> str:
    """Validate a caller-supplied UUID session ID or mint a new UUIDv4."""
    if not raw_session_id or not raw_session_id.strip():
        return str(uuid.uuid4())

    candidate = raw_session_id.strip()
    try:
        parsed = uuid.UUID(candidate)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid X-Session-ID header. Must be a valid UUID.",
        ) from exc

    return str(parsed)


class SlidingWindowRateLimiter:
    """Thread-safe in-memory sliding-window rate limiter."""

    def __init__(self, max_requests: int = 30, window_seconds: int = 60) -> None:
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self._buckets: Dict[str, Deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def check(self, key: str) -> None:
        """Raise HTTP 429 if the caller exceeds max_requests inside window_seconds."""
        if self.max_requests <= 0:
            return
        now = time.monotonic()
        cutoff = now - self.window_seconds

        with self._lock:
            if len(self._buckets) > 256:
                stale = [k for k, dq in self._buckets.items() if not dq or dq[-1] <= cutoff]
                for k in stale:
                    del self._buckets[k]

            bucket = self._buckets[key]
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()

            if len(bucket) >= self.max_requests:
                retry_after = max(1, int(self.window_seconds - (now - bucket[0])))
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail=f"Rate limit exceeded ({self.max_requests} requests per {self.window_seconds}s). Retry in {retry_after}s.",
                    headers={"Retry-After": str(retry_after)},
                )

            bucket.append(now)


def get_client_rate_key(request: Request, session_id: str) -> str:
    """Derive rate-limit key from client host and session ID."""
    forwarded = request.headers.get("x-forwarded-for", "").split(",")[0].strip()
    client_ip = forwarded or (request.client.host if request.client else "unknown")
    return f"{client_ip}:{session_id}"
