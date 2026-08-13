"""
Кеширование через Redis
"""
from typing import Optional, Any
from ..services.redis_service import redis_service


async def cache_get(key: str) -> Optional[Any]:
    """Получить из кеша"""
    try:
        data = await redis_service.cache_get(key)
        return data
    except Exception:
        return None


async def cache_set(key: str, value: Any, ttl: int = 30):
    """Сохранить в кеш"""
    try:
        await redis_service.cache_set(key, value, expire=ttl)
    except Exception:
        pass
