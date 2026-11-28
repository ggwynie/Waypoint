"""In-process sliding-window limits (§ 12.6). One API instance on Render, so memory is the shared state; the daily
submission limit per user is counted in the database instead, so it survives restarts."""

from __future__ import annotations

import threading
import time
from collections import defaultdict, deque

from .errors import ApiError

LIMITS = {"feed": (60, 60.0), "write": (120, 60.0), "submit_ip": (20, 86400.0)}


class Limiter:
    def __init__(self) -> None:
        self._hits: dict[tuple[str, str], deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def hit(self, bucket: str, key: str) -> None:
        limit, window = LIMITS[bucket]
        now = time.monotonic()
        with self._lock:
            q = self._hits[(bucket, key)]
            while q and now - q[0] > window:
                q.popleft()
            if len(q) >= limit:
                retry = max(1, int(window - (now - q[0])))
                raise ApiError(429, "rate_limited", "Too many requests. Try again shortly.", headers={"Retry-After": str(retry)})
            q.append(now)

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()


limiter = Limiter()
