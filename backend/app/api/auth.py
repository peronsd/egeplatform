"""
API для аутентификации с поддержкой refresh токенов
"""
from fastapi import APIRouter, Depends, HTTPException, status, Request
from sqlalchemy import select, func, and_, update
from sqlalchemy.ext.asyncio import AsyncSession
from pydantic import BaseModel
from datetime import datetime, timedelta, timezone
from typing import Optional
import hashlib
import secrets

import bcrypt

from ..db.database import get_db
from ..models.models import (
    User, TeacherInvite, AccessCode, Homework, Variant, Lesson,
    Submission, Attempt, HomeworkAssignment,
)
from ..core.auth import (
    create_access_token,
    create_refresh_token,
    refresh_access_token,
    revoke_refresh_token,
    revoke_all_user_refresh_tokens,
    get_current_user,
    get_current_root_teacher,
)
from ..core.config import settings
from ..core.rate_limit import rate_limiter, client_ip
import sys
import os

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '../../..'))
from shared.models import UserRole, UserSchema

router = APIRouter()

# Мастер-ключ для первого преподавателя (bootstrap). Далее — только коды приглашений.
# Читается из settings (backend/.env), без дефолта в коде.
TEACHER_REGISTRATION_KEY = settings.TEACHER_REGISTRATION_KEY

MIN_PASSWORD_LENGTH = 6


def _hash_password(password: str) -> str:
    """Захешировать пароль (bcrypt)."""
    return bcrypt.hashpw(password.encode('utf-8'), bcrypt.gensalt()).decode('utf-8')


def _verify_password(password: str, password_hash: str) -> bool:
    """Проверить пароль: bcrypt или старый sha256-формат (без соли)."""
    if not password_hash:
        return False
    if password_hash.startswith('$2'):  # bcrypt
        try:
            return bcrypt.checkpw(password.encode('utf-8'), password_hash.encode('utf-8'))
        except Exception:
            return False
    # Устаревший формат: sha256 без соли
    return hashlib.sha256(password.encode()).hexdigest() == password_hash


class AuthResponse(BaseModel):
    """Ответ с токенами"""
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    user: UserSchema


class RefreshRequest(BaseModel):
    """Запрос на обновление токенов"""
    refresh_token: str


class RefreshResponse(BaseModel):
    """Ответ с новыми токенами"""
    access_token: str
    refresh_token: str
    token_type: str = "bearer"


class LogoutRequest(BaseModel):
    """Запрос на выход (опционально - отозвать конкретный refresh токен)"""
    refresh_token: Optional[str] = None


class TeacherRegisterRequest(BaseModel):
    """Запрос регистрации преподавателя"""
    email: str
    password: str
    full_name: str
    registration_key: str


class TeacherLoginRequest(BaseModel):
    """Запрос входа преподавателя"""
    email: str
    password: str


class UpdateProfileRequest(BaseModel):
    """Запрос на обновление профиля"""
    full_name: Optional[str] = None
    email: Optional[str] = None
    pep8_check_enabled: Optional[bool] = None


class ChangePasswordRequest(BaseModel):
    """Запрос на смену пароля"""
    current_password: str
    new_password: str


async def _create_auth_response(user: User, db: AsyncSession) -> AuthResponse:
    """Создать access + refresh токены и вернуть ответ"""
    access_token = create_access_token(data={"user_id": user.id})
    raw_refresh_token, _ = await create_refresh_token(user.id, db)
    user_schema = UserSchema.model_validate(user)

    return AuthResponse(
        access_token=access_token,
        refresh_token=raw_refresh_token,
        user=user_schema
    )


@router.post("/refresh", response_model=RefreshResponse)
async def refresh_tokens(
    request: RefreshRequest,
    db: AsyncSession = Depends(get_db)
):
    """Обновить пару токенов по refresh токену (token rotation)"""
    try:
        access_token, new_refresh_token, user = await refresh_access_token(
            request.refresh_token, db
        )
        return RefreshResponse(
            access_token=access_token,
            refresh_token=new_refresh_token
        )
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid refresh token"
        )


@router.post("/logout")
async def logout(
    request: LogoutRequest = LogoutRequest(),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Выйти: отозвать refresh токен (или все токены пользователя)"""
    if request.refresh_token:
        await revoke_refresh_token(request.refresh_token, db)
    else:
        # Если токен не указан — отзываем все refresh токены пользователя
        await revoke_all_user_refresh_tokens(current_user.id, db)

    return {"message": "Logged out successfully"}


@router.get("/me", response_model=UserSchema)
async def get_me(current_user: User = Depends(get_current_user)):
    """Получить информацию о текущем пользователе"""
    return UserSchema.model_validate(current_user)


@router.put("/me", response_model=UserSchema)
async def update_me(
    request: UpdateProfileRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Обновить имя, email и настройки текущего пользователя"""
    if request.full_name is not None:
        current_user.full_name = request.full_name
    if request.email is not None and request.email != current_user.email:
        dup = await db.execute(select(User.id).where(User.email == request.email))
        if dup.scalar_one_or_none():
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Email already registered"
            )
        current_user.email = request.email
    if request.pep8_check_enabled is not None:
        current_user.pep8_check_enabled = request.pep8_check_enabled

    await db.commit()
    await db.refresh(current_user)

    return UserSchema.model_validate(current_user)


@router.put("/change-password")
async def change_password(
    request: ChangePasswordRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Сменить пароль (только для преподавателей). Отзывает все refresh токены."""
    # Проверяем текущий пароль (поддерживаем старые sha256-хеши)
    if not _verify_password(request.current_password, current_user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Неверный текущий пароль"
        )

    if len(request.new_password) < MIN_PASSWORD_LENGTH:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Новый пароль должен быть не короче {MIN_PASSWORD_LENGTH} символов"
        )

    # Обновляем пароль (bcrypt)
    current_user.password_hash = _hash_password(request.new_password)
    await db.commit()

    # Отзываем все refresh токены для безопасности
    await revoke_all_user_refresh_tokens(current_user.id, db)

    return {"message": "Пароль успешно изменён. Все сессии завершены."}


@router.post("/teacher/register", response_model=AuthResponse)
async def teacher_register(
    request: TeacherRegisterRequest,
    db: AsyncSession = Depends(get_db)
):
    """Регистрация преподавателя: первый — по мастер-ключу, далее — по коду приглашения"""

    # Проверяем не занят ли email
    result = await db.execute(
        select(User).where(User.email == request.email)
    )
    if result.scalar_one_or_none():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Email already registered"
        )

    if len(request.password) < MIN_PASSWORD_LENGTH:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Пароль должен быть не короче {MIN_PASSWORD_LENGTH} символов"
        )

    # Сколько преподавателей уже существует?
    teacher_count = (await db.execute(
        select(func.count()).select_from(User).where(User.role == UserRole.TEACHER)
    )).scalar_one()

    invite = None
    if teacher_count == 0:
        # Bootstrap: первый преподаватель — по мастер-ключу из env
        if not TEACHER_REGISTRATION_KEY:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Регистрация преподавателей отключена"
            )
        if request.registration_key != TEACHER_REGISTRATION_KEY:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Invalid registration key"
            )
    else:
        # Постоянный режим: только одноразовый код приглашения от преподавателя
        invite = (await db.execute(
            select(TeacherInvite).where(
                TeacherInvite.code == request.registration_key.strip().upper(),
                TeacherInvite.is_used == False,
            )
        )).scalar_one_or_none()

        if not invite:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Недействительный код приглашения"
            )
        if invite.expires_at and invite.expires_at < datetime.now(timezone.utc):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Срок действия кода приглашения истёк"
            )

    # Хешируем пароль (bcrypt)
    password_hash = _hash_password(request.password)

    user = User(
        email=request.email,
        full_name=request.full_name,
        role=UserRole.TEACHER,
        password_hash=password_hash,
        last_active=datetime.utcnow(),
        is_root_teacher=(teacher_count == 0),  # первый преподаватель системы — root
    )
    db.add(user)
    await db.flush()

    if invite:
        invite.is_used = True
        invite.used_by = user.id
        invite.used_at = datetime.now(timezone.utc)

    await db.commit()
    await db.refresh(user)

    return await _create_auth_response(user, db)


@router.post("/teacher/login-email", response_model=AuthResponse)
async def teacher_login_email(
    request: TeacherLoginRequest,
    http_request: Request,
    db: AsyncSession = Depends(get_db)
):
    """Вход преподавателя по email и паролю"""

    # Защита от брутфорса: 10 попыток / 15 минут по IP
    rate_limiter.check(f"teacher_login:{client_ip(http_request)}", max_hits=10, window_seconds=900)

    result = await db.execute(
        select(User).where(
            User.email == request.email,
            User.role == UserRole.TEACHER
        )
    )
    user = result.scalar_one_or_none()

    if not user or not _verify_password(request.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password"
        )

    # Ленивая миграция старых sha256-хешей на bcrypt
    if not user.password_hash.startswith('$2'):
        user.password_hash = _hash_password(request.password)

    user.last_active = datetime.utcnow()
    await db.commit()

    return await _create_auth_response(user, db)


@router.post("/teacher/invites")
async def create_teacher_invite(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_root_teacher)
):
    """Сгенерировать одноразовый код приглашения для нового преподавателя"""
    while True:
        code = secrets.token_hex(5).upper()
        exists = (await db.execute(
            select(TeacherInvite.id).where(TeacherInvite.code == code)
        )).scalar_one_or_none()
        if not exists:
            break

    invite = TeacherInvite(
        code=code,
        created_by=current_user.id,
        expires_at=datetime.now(timezone.utc) + timedelta(days=7)
    )
    db.add(invite)
    await db.commit()
    await db.refresh(invite)

    return {
        "id": invite.id,
        "code": invite.code,
        "expires_at": invite.expires_at.isoformat() if invite.expires_at else None,
        "created_at": invite.created_at.isoformat() if invite.created_at else None,
    }


@router.get("/teacher/invites")
async def get_teacher_invites(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_root_teacher)
):
    """Список активных кодов приглашений текущего преподавателя"""
    result = await db.execute(
        select(TeacherInvite)
        .where(
            TeacherInvite.created_by == current_user.id,
            TeacherInvite.is_used == False,
        )
        .order_by(TeacherInvite.created_at.desc())
    )
    invites = result.scalars().all()
    now = datetime.now(timezone.utc)

    return [
        {
            "id": inv.id,
            "code": inv.code,
            "expires_at": inv.expires_at.isoformat() if inv.expires_at else None,
            "created_at": inv.created_at.isoformat() if inv.created_at else None,
            "is_expired": inv.expires_at is not None and inv.expires_at < now,
        }
        for inv in invites
    ]


@router.delete("/teacher/invites/{invite_id}")
async def revoke_teacher_invite(
    invite_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_root_teacher)
):
    """Отозвать код приглашения (только свой)"""
    result = await db.execute(
        select(TeacherInvite).where(
            TeacherInvite.id == invite_id,
            TeacherInvite.created_by == current_user.id,
        )
    )
    invite = result.scalar_one_or_none()

    if not invite:
        raise HTTPException(status_code=404, detail="Invite not found")

    await db.delete(invite)
    await db.commit()

    return {"message": "Invite revoked"}


@router.get("/teacher/list")
async def get_teacher_list(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_root_teacher)
):
    """Список всех преподавателей (только для первого преподавателя системы)"""
    result = await db.execute(
        select(User)
        .where(User.role == UserRole.TEACHER)
        .order_by(User.id)
    )
    teachers = result.scalars().all()

    return [
        {
            "id": t.id,
            "full_name": t.full_name,
            "email": t.email,
            "created_at": t.created_at.isoformat() if t.created_at else None,
            "is_root_teacher": t.is_root_teacher,
        }
        for t in teachers
    ]


@router.get("/teacher/{teacher_id}")
async def get_teacher_detail(
    teacher_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_root_teacher)
):
    """Подробная информация о преподавателе + список его учеников (только root)"""
    teacher = await db.get(User, teacher_id)
    if not teacher or teacher.role != UserRole.TEACHER:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Преподаватель не найден")

    # Ученики преподавателя (через коды доступа)
    students_result = await db.execute(
        select(User).where(
            and_(
                User.role == UserRole.STUDENT,
                User.id.in_(
                    select(AccessCode.user_id).where(
                        and_(
                            AccessCode.created_by == teacher_id,
                            AccessCode.user_id.isnot(None)
                        )
                    )
                )
            )
        )
    )
    students = students_result.scalars().all()

    students_list = []
    for s in students:
        subs = (await db.execute(
            select(func.count(Submission.id)).where(Submission.user_id == s.id)
        )).scalar() or 0
        attempts = (await db.execute(
            select(func.count(Attempt.id)).where(
                and_(Attempt.user_id == s.id, Attempt.is_completed == True)
            )
        )).scalar() or 0
        hw_done = (await db.execute(
            select(func.count(HomeworkAssignment.id)).where(
                and_(HomeworkAssignment.student_id == s.id, HomeworkAssignment.status == 'completed')
            )
        )).scalar() or 0
        hw_total = (await db.execute(
            select(func.count(HomeworkAssignment.id)).where(HomeworkAssignment.student_id == s.id)
        )).scalar() or 0
        students_list.append({
            "id": s.id,
            "full_name": s.full_name,
            "last_active": s.last_active.isoformat() if s.last_active else None,
            "total_submissions": subs,
            "completed_attempts": attempts,
            "completed_homeworks": hw_done,
            "total_homeworks": hw_total,
        })

    # Счётчики
    async def _count(q):
        return (await db.execute(q)).scalar() or 0

    total_codes = await _count(select(func.count(AccessCode.id)).where(AccessCode.created_by == teacher_id))
    active_codes = await _count(select(func.count(AccessCode.id)).where(
        and_(AccessCode.created_by == teacher_id, AccessCode.is_active == True)
    ))
    homeworks = await _count(select(func.count(Homework.id)).where(Homework.teacher_id == teacher_id))
    variants = await _count(select(func.count(Variant.id)).where(Variant.teacher_id == teacher_id))
    lessons = await _count(select(func.count(Lesson.id)).where(Lesson.teacher_id == teacher_id))

    return {
        "id": teacher.id,
        "full_name": teacher.full_name,
        "email": teacher.email,
        "created_at": teacher.created_at.isoformat() if teacher.created_at else None,
        "last_active": teacher.last_active.isoformat() if teacher.last_active else None,
        "is_root_teacher": teacher.is_root_teacher,
        "counts": {
            "students": len(students_list),
            "codes_total": total_codes,
            "codes_active": active_codes,
            "homeworks": homeworks,
            "variants": variants,
            "lessons": lessons,
        },
        "students": students_list,
    }


@router.delete("/teacher/{teacher_id}")
async def delete_teacher(
    teacher_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_root_teacher)
):
    """Удалить учётку преподавателя (root).

    Ученики и их домашки переносятся root-у, чтобы не потерять данные учеников.
    """
    if teacher_id == current_user.id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Нельзя удалить свою учётную запись")

    teacher = await db.get(User, teacher_id)
    if not teacher or teacher.role != UserRole.TEACHER:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Преподаватель не найден")

    # Перенос учеников: их коды доступа привязываем к root
    await db.execute(
        update(AccessCode)
        .where(and_(AccessCode.created_by == teacher_id, AccessCode.user_id.isnot(None)))
        .values(created_by=current_user.id)
    )

    # Перенос домашек (сохраняет назначения и решения учеников)
    await db.execute(
        update(Homework)
        .where(Homework.teacher_id == teacher_id)
        .values(teacher_id=current_user.id)
    )

    # Остальное каскадируется: пресеты, занятия, чек-лист, приглашения, токены
    await db.delete(teacher)
    await db.commit()
    return {"ok": True}


@router.post("/teacher/{teacher_id}/make-root")
async def make_teacher_root(
    teacher_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_root_teacher)
):
    """Назначить преподавателя root-ом (полные права, можно нескольких)"""
    teacher = await db.get(User, teacher_id)
    if not teacher or teacher.role != UserRole.TEACHER:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Преподаватель не найден")
    if teacher.is_root_teacher:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Преподаватель уже root")
    teacher.is_root_teacher = True
    await db.commit()
    return {"ok": True, "is_root_teacher": True}


@router.post("/teacher/{teacher_id}/remove-root")
async def remove_teacher_root(
    teacher_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_root_teacher)
):
    """Снять статус root (останется обычным преподавателем)"""
    if teacher_id == current_user.id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Нельзя снять root с себя")
    teacher = await db.get(User, teacher_id)
    if not teacher or teacher.role != UserRole.TEACHER:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Преподаватель не найден")
    if not teacher.is_root_teacher:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Не root")
    teacher.is_root_teacher = False
    await db.commit()
    return {"ok": True, "is_root_teacher": False}

