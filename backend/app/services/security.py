"""Security utilities: session ID validation and sliding-window rate limiting."""

from __future__ import annotations

import importlib
import logging
import sqlite3
import threading
import time
import uuid
from collections import defaultdict, deque
from pathlib import Path
from typing import Deque, Dict, Protocol

from fastapi import HTTPException, Request, status

logger = logging.getLogger("documind.security")


class RateLimiter(Protocol):
    def check(self, key: str) -> None:
        ...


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


def _raise_rate_limited(max_requests: int, window_seconds: int, retry_after: int) -> None:
    raise HTTPException(
        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
        detail=f"Rate limit exceeded ({max_requests} requests per {window_seconds}s). Retry in {retry_after}s.",
        headers={"Retry-After": str(max(1, retry_after))},
    )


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
                _raise_rate_limited(self.max_requests, self.window_seconds, retry_after)

            bucket.append(now)


class SQLiteRateLimiter:
    """Process-safe sliding-window rate limiter backed by SQLite WAL on shared storage."""

    def __init__(
        self,
        db_path: Path,
        max_requests: int = 30,
        window_seconds: int = 60,
    ) -> None:
        self.db_path = Path(db_path)
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self._lock = threading.Lock()
        self._checks = 0
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        with sqlite3.connect(self.db_path, timeout=5.0) as conn:
            conn.execute("PRAGMA journal_mode=WAL;")
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS rate_limit_hits (
                    rate_key TEXT NOT NULL,
                    ts REAL NOT NULL
                )
                """
            )
            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_rate_limit_key_ts ON rate_limit_hits(rate_key, ts)"
            )

    def check(self, key: str) -> None:
        """Raise HTTP 429 if the caller exceeds max_requests inside window_seconds."""
        if self.max_requests <= 0:
            return
        now = time.time()
        cutoff = now - self.window_seconds

        with self._lock:
            conn = sqlite3.connect(self.db_path, timeout=5.0, isolation_level=None)
            try:
                conn.execute("BEGIN IMMEDIATE;")
                self._checks += 1
                if self._checks % 100 == 0:
                    conn.execute("DELETE FROM rate_limit_hits WHERE ts <= ?", (cutoff,))
                else:
                    conn.execute(
                        "DELETE FROM rate_limit_hits WHERE rate_key = ? AND ts <= ?",
                        (key, cutoff),
                    )
                row = conn.execute(
                    "SELECT COUNT(*), MIN(ts) FROM rate_limit_hits WHERE rate_key = ?",
                    (key,),
                ).fetchone()
                count = int(row[0] or 0) if row else 0
                oldest_ts = float(row[1]) if row and row[1] is not None else now
                if count >= self.max_requests:
                    conn.execute("ROLLBACK;")
                    retry_after = max(1, int(self.window_seconds - (now - oldest_ts)))
                    _raise_rate_limited(self.max_requests, self.window_seconds, retry_after)
                conn.execute(
                    "INSERT INTO rate_limit_hits (rate_key, ts) VALUES (?, ?)",
                    (key, now),
                )
                conn.execute("COMMIT;")
            except HTTPException:
                raise
            except Exception:
                try:
                    conn.execute("ROLLBACK;")
                except Exception:
                    pass
                raise
            finally:
                conn.close()


class RedisRateLimiter:
    """Multi-replica sliding-window rate limiter backed by Redis sorted sets."""

    def __init__(self, redis_client: object, max_requests: int = 30, window_seconds: int = 60) -> None:
        self._redis = redis_client
        self.max_requests = max_requests
        self.window_seconds = window_seconds

    def check(self, key: str) -> None:
        if self.max_requests <= 0:
            return
        now = time.time()
        cutoff = now - self.window_seconds
        redis_key = f"documind:ratelimit:{key}"
        member = f"{now:.6f}:{uuid.uuid4().hex[:8]}"

        pipe = self._redis.pipeline()  # type: ignore[attr-defined]
        pipe.zremrangebyscore(redis_key, 0, cutoff)
        pipe.zcard(redis_key)
        _, count = pipe.execute()

        if int(count) >= self.max_requests:
            oldest = self._redis.zrange(redis_key, 0, 0, withscores=True)  # type: ignore[attr-defined]
            oldest_ts = float(oldest[0][1]) if oldest else now
            retry_after = max(1, int(self.window_seconds - (now - oldest_ts)))
            _raise_rate_limited(self.max_requests, self.window_seconds, retry_after)

        pipe = self._redis.pipeline()  # type: ignore[attr-defined]
        pipe.zadd(redis_key, {member: now})
        pipe.expire(redis_key, self.window_seconds + 5)
        pipe.execute()


def create_rate_limiter(
    max_requests: int = 30,
    window_seconds: int = 60,
    db_path: Path | None = None,
    redis_url: str = "",
) -> RateLimiter:
    """Select Redis (when configured), SQLite WAL (shared disk), or in-memory limiter."""
    if redis_url.strip():
        try:
            redis_mod = importlib.import_module("redis")
            client = redis_mod.Redis.from_url(redis_url.strip(), socket_timeout=2.0, decode_responses=False)
            client.ping()
            logger.info("Using RedisRateLimiter for multi-replica rate limiting.")
            return RedisRateLimiter(client, max_requests=max_requests, window_seconds=window_seconds)
        except Exception as exc:
            logger.warning("REDIS_URL configured but unavailable (%s); falling back to local limiter.", exc)

    if db_path is not None:
        try:
            return SQLiteRateLimiter(db_path=db_path, max_requests=max_requests, window_seconds=window_seconds)
        except Exception as exc:
            logger.warning("SQLiteRateLimiter init failed (%s); falling back to in-memory limiter.", exc)

    return SlidingWindowRateLimiter(max_requests=max_requests, window_seconds=window_seconds)


def get_client_rate_key(request: Request, session_id: str) -> str:
    """Derive rate-limit key from client host and session ID."""
    forwarded = request.headers.get("x-forwarded-for", "").split(",")[0].strip()
    client_ip = forwarded or (request.client.host if request.client else "unknown")
    return f"{client_ip}:{session_id}"
