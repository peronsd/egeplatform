"""
Сервис для работы с Redis (кеширование)
"""
import json
from typing import Optional, Any
from redis import asyncio as aioredis
import sys
import os

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '../../..'))

from shared.constants import REDIS_CACHE_PREFIX
from ..core.config import settings


class RedisService:
    """Сервис для работы с Redis"""

    def __init__(self):
        self.redis: Optional[aioredis.Redis] = None

    async def connect(self):
        """Подключение к Redis"""
        self.redis = await aioredis.from_url(
            settings.REDIS_URL,
            encoding="utf-8",
            decode_responses=True
        )

    async def disconnect(self):
        """Отключение от Redis"""
        if self.redis:
            await self.redis.close()

    async def get(self, key: str) -> Optional[str]:
        """Получить значение по ключу"""
        return await self.redis.get(key)

    async def set(self, key: str, value: str, expire: Optional[int] = None):
        """Установить значение с опциональным TTL"""
        await self.redis.set(key, value, ex=expire)

    # Кэширование
    async def cache_set(self, key: str, value: Any, expire: int = 300):
        """Кэшировать данные"""
        cache_key = f"{REDIS_CACHE_PREFIX}{key}"
        await self.set(cache_key, json.dumps(value), expire=expire)

    async def cache_get(self, key: str) -> Optional[Any]:
        """Получить из кэша"""
        cache_key = f"{REDIS_CACHE_PREFIX}{key}"
        data = await self.get(cache_key)
        if data:
            return json.loads(data)
        return None


# Глобальный экземпляр
redis_service = RedisService()
