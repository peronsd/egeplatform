"""
Простой in-memory rate limiter (sliding window).

Подходит для одного инстанса backend (docker-compose — один контейнер).
Для мульти-инстансных деплоев заменить на Redis-реализацию.
"""
import time
from collections import defaultdict, deque
from typing import Dict, Deque

from fastapi import HTTPException, status
from fastapi import Request


class _RateLimiter:
    def __init__(self) -> None:
        self._hits: Dict[str, Deque[float]] = defaultdict(deque)

    def check(self, key: str, max_hits: int, window_seconds: int) -> None:
        """Зафиксировать запрос; если лимит превышен — поднять 429."""
        now = time.monotonic()
        dq = self._hits[key]
        cutoff = now - window_seconds
        while dq and dq[0] <= cutoff:
            dq.popleft()
        if len(dq) >= max_hits:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Слишком много запросов. Попробуйте позже.",
            )
        dq.append(now)


rate_limiter = _RateLimiter()


def client_ip(request: Request) -> str:
    """Определить IP клиента (учитывая X-Forwarded-For за прокси)."""
    xff = request.headers.get("x-forwarded-for")
    if xff:
        return xff.split(",")[0].strip()
    return request.client.host if request.client else "unknown"
