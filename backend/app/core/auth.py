"""
JWT аутентификация с поддержкой refresh токенов
"""
from datetime import datetime, timedelta, timezone
from typing import Optional, Tuple
import hashlib
import secrets
from jose import JWTError, jwt
from passlib.context import CryptContext
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..core.config import settings
from ..db.database import get_db
from ..models.models import User, RefreshToken

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
security = HTTPBearer()

# Тип токена для идентификации в payload
TOKEN_TYPE_ACCESS = "access"
TOKEN_TYPE_REFRESH = "refresh"


def create_access_token(data: dict, expires_delta: Optional[timedelta] = None) -> str:
    """
    Создать короткоживущий JWT access токен.

    Args:
        data: данные для payload (обязательно должен содержать user_id)
        expires_delta: время жизни (по умолчанию из настроек — 15 минут)
    """
    to_encode = data.copy()
    if expires_delta:
        expire = datetime.now(timezone.utc) + expires_delta
    else:
        expire = datetime.now(timezone.utc) + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)

    to_encode.update({
        "exp": expire,
        "token_type": TOKEN_TYPE_ACCESS,
        "iat": datetime.now(timezone.utc)
    })
    encoded_jwt = jwt.encode(to_encode, settings.JWT_SECRET, algorithm="HS256")
    return encoded_jwt


async def create_refresh_token(user_id: int, db: AsyncSession) -> Tuple[str, RefreshToken]:
    """
    Создать долгоживущий refresh токен и сохранить его хеш в БД.

    Returns:
        (raw_token, refresh_token_record)
    """
    # Генерируем случайный токен
    raw_token = secrets.token_urlsafe(48)
    token_hash = hashlib.sha256(raw_token.encode()).hexdigest()

    expires_at = datetime.now(timezone.utc) + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS)

    refresh_token = RefreshToken(
        user_id=user_id,
        token_hash=token_hash,
        expires_at=expires_at
    )
    db.add(refresh_token)
    await db.commit()
    await db.refresh(refresh_token)

    return raw_token, refresh_token


async def verify_refresh_token(raw_token: str, db: AsyncSession) -> User:
    """
    Проверить refresh токен и вернуть пользователя.

    Проверяет: существует ли токен, не просрочен, не отозван.
    """
    token_hash = hashlib.sha256(raw_token.encode()).hexdigest()

    result = await db.execute(
        select(RefreshToken).where(
            RefreshToken.token_hash == token_hash,
            RefreshToken.is_revoked == False
        )
    )
    token_record = result.scalar_one_or_none()

    if not token_record:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Refresh token not found or revoked",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if token_record.expires_at and token_record.expires_at < datetime.now(timezone.utc):
        # Токен просрочен — удаляем его
        await db.delete(token_record)
        await db.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Refresh token expired",
            headers={"WWW-Authenticate": "Bearer"},
        )

    # Получаем пользователя
    result = await db.execute(select(User).where(User.id == token_record.user_id))
    user = result.scalar_one_or_none()

    if not user:
        # Пользователь удалён — удаляем токен
        await db.delete(token_record)
        await db.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User not found",
            headers={"WWW-Authenticate": "Bearer"},
        )

    return user


async def revoke_refresh_token(raw_token: str, db: AsyncSession) -> None:
    """Отозвать refresh токен (при выходе или смене пароля)."""
    token_hash = hashlib.sha256(raw_token.encode()).hexdigest()

    result = await db.execute(
        select(RefreshToken).where(RefreshToken.token_hash == token_hash)
    )
    token_record = result.scalar_one_or_none()

    if token_record:
        token_record.is_revoked = True
        token_record.revoked_at = datetime.now(timezone.utc)
        await db.commit()


async def revoke_all_user_refresh_tokens(user_id: int, db: AsyncSession) -> None:
    """Отозвать все refresh токены пользователя (например, при смене пароля)."""
    result = await db.execute(
        select(RefreshToken).where(
            RefreshToken.user_id == user_id,
            RefreshToken.is_revoked == False
        )
    )
    for token in result.scalars().all():
        token.is_revoked = True
        token.revoked_at = datetime.now(timezone.utc)
    await db.commit()


async def refresh_access_token(raw_refresh_token: str, db: AsyncSession) -> Tuple[str, str, User]:
    """
    Обновить пару токенов по refresh токену (token rotation).

    Returns:
        (new_access_token, new_refresh_token, user)
    """
    # Проверяем refresh токен
    user = await verify_refresh_token(raw_refresh_token, db)

    # Отзываем старый refresh токен (rotation)
    await revoke_refresh_token(raw_refresh_token, db)

    # Создаём новую пару
    access_token = create_access_token(data={"user_id": user.id})
    new_refresh_token, _ = await create_refresh_token(user.id, db)

    # Обновляем last_active
    user.last_active = datetime.now(timezone.utc)
    await db.commit()

    return access_token, new_refresh_token, user


async def get_current_user(
    credentials: HTTPAuthorizationCredentials = Depends(security),
    db: AsyncSession = Depends(get_db)
) -> User:
    """Получить текущего пользователя из access токена и обновить last_active"""
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )

    try:
        token = credentials.credentials
        payload = jwt.decode(token, settings.JWT_SECRET, algorithms=["HS256"])

        # Проверяем, что это access токен, а не refresh
        # Для обратной совместимости: старые токены без token_type тоже принимаем
        token_type = payload.get("token_type")
        if token_type is not None and token_type != TOKEN_TYPE_ACCESS:
            raise credentials_exception

        user_id: int = payload.get("user_id")
        if user_id is None:
            raise credentials_exception
    except JWTError:
        raise credentials_exception

    result = await db.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()

    if user is None:
        raise credentials_exception

    # Обновляем last_active при каждом запросе
    user.last_active = datetime.now(timezone.utc)
    await db.commit()

    return user


async def get_current_teacher(current_user: User = Depends(get_current_user)) -> User:
    """Проверить что пользователь - преподаватель"""
    from shared.models import UserRole

    if current_user.role != UserRole.TEACHER:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied: teacher role required"
        )

    return current_user


async def get_current_root_teacher(current_user: User = Depends(get_current_teacher)) -> User:
    """Проверить что пользователь - первый преподаватель системы (root)"""
    if not current_user.is_root_teacher:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied: root teacher required"
        )

    return current_user

# trigger reload
