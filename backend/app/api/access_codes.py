"""
API для работы с кодами доступа
"""
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, status, Request
from sqlalchemy import select, and_
from sqlalchemy.ext.asyncio import AsyncSession
from datetime import datetime, timedelta
from pydantic import BaseModel
import secrets
import string

from ..db.database import get_db
from ..models.models import AccessCode, User
from ..core.auth import get_current_teacher, create_access_token, create_refresh_token
from ..core.rate_limit import rate_limiter, client_ip
import sys
import os

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '../../..'))
from shared.models import UserRole, UserSchema

router = APIRouter()


class AccessCodeSchema(BaseModel):
    """Схема кода доступа"""
    id: int
    code: str
    is_used: bool
    is_active: bool
    created_at: datetime
    used_at: Optional[datetime] = None
    expires_at: Optional[datetime] = None
    user_id: Optional[int] = None

    class Config:
        from_attributes = True


class GenerateCodeRequest(BaseModel):
    """Запрос на генерацию кода"""
    count: int = 1
    expires_in_days: Optional[int] = None


class CodeAuthRequest(BaseModel):
    """Запрос аутентификации по коду"""
    code: str
    full_name: str


class CodeAuthResponse(BaseModel):
    """Ответ аутентификации"""
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    user: UserSchema


def generate_code() -> str:
    """Генерация случайного 8-значного кода"""
    # Используем только буквы и цифры, исключая похожие символы (0, O, I, l)
    chars = string.ascii_uppercase.replace('O', '').replace('I', '') + string.digits.replace('0', '')
    return ''.join(secrets.choice(chars) for _ in range(8))


@router.post("/generate", response_model=List[AccessCodeSchema])
async def generate_codes(
    request: GenerateCodeRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Сгенерировать коды доступа (только для преподавателя)"""

    if request.count < 1 or request.count > 100:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Count must be between 1 and 100"
        )

    codes = []
    expires_at = None
    if request.expires_in_days:
        expires_at = datetime.utcnow() + timedelta(days=request.expires_in_days)

    for _ in range(request.count):
        # Генерируем уникальный код
        while True:
            code_str = generate_code()
            # Проверяем уникальность
            result = await db.execute(
                select(AccessCode).where(AccessCode.code == code_str)
            )
            if not result.scalar_one_or_none():
                break

        access_code = AccessCode(
            code=code_str,
            created_by=current_user.id,
            expires_at=expires_at,
            is_active=True,
            is_used=False
        )
        db.add(access_code)
        codes.append(access_code)

    await db.commit()

    # Обновляем объекты
    for code in codes:
        await db.refresh(code)

    return [AccessCodeSchema.model_validate(c) for c in codes]


@router.post("/auth", response_model=CodeAuthResponse)
async def authenticate_with_code(
    auth_data: CodeAuthRequest,
    http_request: Request,
    db: AsyncSession = Depends(get_db)
):
    """Аутентификация через код доступа"""

    # Защита от брутфорса кодов: 20 попыток / 15 минут по IP
    rate_limiter.check(f"code_auth:{client_ip(http_request)}", max_hits=20, window_seconds=900)

    # Ищем код
    result = await db.execute(
        select(AccessCode).where(
            and_(
                AccessCode.code == auth_data.code.upper(),
                AccessCode.is_active == True
            )
        )
    )
    access_code = result.scalar_one_or_none()

    if not access_code:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Invalid access code"
        )

    # Проверяем не истек ли код
    if access_code.expires_at and access_code.expires_at < datetime.utcnow():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Access code has expired"
        )

    # Проверяем не использован ли код
    if access_code.is_used and access_code.user_id:
        # Код уже использован - входим под существующим пользователем
        result = await db.execute(
            select(User).where(User.id == access_code.user_id)
        )
        user = result.scalar_one_or_none()

        if not user:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="User not found"
            )

        # Обновляем last_active
        user.last_active = datetime.utcnow()
        await db.commit()

        # Создаём токены
        access_token = create_access_token(data={"user_id": user.id})
        raw_refresh_token, _ = await create_refresh_token(user.id, db)
        user_schema = UserSchema.model_validate(user)

        return CodeAuthResponse(
            access_token=access_token,
            refresh_token=raw_refresh_token,
            user=user_schema
        )

    # Код не использован - создаём нового пользователя
    # Коды всегда создают STUDENT, независимо от того кто сгенерировал
    user = User(
        full_name=auth_data.full_name,
        role=UserRole.STUDENT,
        last_active=datetime.utcnow()
    )

    db.add(user)
    await db.flush()

    # Помечаем код как использованный
    access_code.is_used = True
    access_code.used_at = datetime.utcnow()
    access_code.user_id = user.id

    await db.commit()
    await db.refresh(user)

    # Применяем шаблоны по умолчанию от преподавателя, который создал код
    try:
        from ..models.models import TeacherNoteTemplate, StudentNote, StudentGeneralNote
        default_templates = await db.execute(
            select(TeacherNoteTemplate).where(
                and_(
                    TeacherNoteTemplate.is_default == True,
                    TeacherNoteTemplate.teacher_id == access_code.created_by
                )
            )
        )
        for template in default_templates.scalars().all():
            if template.task_number:
                note = StudentNote(
                    student_id=user.id,
                    task_number=template.task_number,
                    content=template.content,
                    is_collapsed=True
                )
                db.add(note)
            elif template.name == 'general' or template.task_number is None:
                gen_note = StudentGeneralNote(
                    student_id=user.id,
                    content=template.content
                )
                db.add(gen_note)
        await db.commit()
    except Exception:
        pass

    # Создаём токены
    access_token = create_access_token(data={"user_id": user.id})
    raw_refresh_token, _ = await create_refresh_token(user.id, db)
    user_schema = UserSchema.model_validate(user)

    return CodeAuthResponse(
        access_token=access_token,
        refresh_token=raw_refresh_token,
        user=user_schema
    )


@router.get("/", response_model=List[AccessCodeSchema])
async def get_codes(
    is_used: Optional[bool] = None,
    is_active: Optional[bool] = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Получить список кодов (только для преподавателя)"""

    query = select(AccessCode).where(AccessCode.created_by == current_user.id)

    if is_used is not None:
        query = query.where(AccessCode.is_used == is_used)
    if is_active is not None:
        query = query.where(AccessCode.is_active == is_active)

    query = query.order_by(AccessCode.created_at.desc())

    result = await db.execute(query)
    codes = result.scalars().all()

    return [AccessCodeSchema.model_validate(c) for c in codes]


@router.delete("/{code_id}", status_code=status.HTTP_204_NO_CONTENT)
async def deactivate_code(
    code_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Деактивировать код (только для преподавателя)"""

    result = await db.execute(
        select(AccessCode).where(
            and_(
                AccessCode.id == code_id,
                AccessCode.created_by == current_user.id
            )
        )
    )
    access_code = result.scalar_one_or_none()

    if not access_code:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Access code not found"
        )

    access_code.is_active = False
    await db.commit()


@router.post("/student/{student_id}/regenerate", response_model=AccessCodeSchema)
async def regenerate_student_code(
    student_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Сменить код доступа конкретного ученика (если старый скомпрометирован).

    Старый активный код деактивируется, создаётся новый, сразу привязанный к ученику.
    """
    # Ученик должен быть привязан к этому преподавателю через код доступа
    bound_result = await db.execute(
        select(AccessCode).where(
            and_(
                AccessCode.user_id == student_id,
                AccessCode.created_by == current_user.id
            )
        ).limit(1)
    )
    if bound_result.scalar_one_or_none() is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ученик не найден")

    # Проверяем, что это действительно ученик
    student_result = await db.execute(select(User).where(User.id == student_id))
    student = student_result.scalar_one_or_none()
    if not student or student.role != UserRole.STUDENT:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ученик не найден")

    # Деактивируем старые активные коды этого ученика у этого преподавателя
    old_codes_result = await db.execute(
        select(AccessCode).where(
            and_(
                AccessCode.user_id == student_id,
                AccessCode.created_by == current_user.id,
                AccessCode.is_active == True
            )
        )
    )
    for old_code in old_codes_result.scalars().all():
        old_code.is_active = False

    # Генерируем новый уникальный код
    while True:
        code_str = generate_code()
        exists = await db.execute(select(AccessCode).where(AccessCode.code == code_str))
        if not exists.scalar_one_or_none():
            break

    # Новый код сразу привязываем к ученику (is_used=True → вход под существующим пользователем)
    new_code = AccessCode(
        code=code_str,
        created_by=current_user.id,
        is_active=True,
        is_used=True,
        user_id=student_id,
        used_at=datetime.utcnow()
    )
    db.add(new_code)
    await db.commit()
    await db.refresh(new_code)
    return AccessCodeSchema.model_validate(new_code)


@router.get("/validate/{code}")
async def validate_code(
    code: str,
    http_request: Request,
    db: AsyncSession = Depends(get_db)
):
    """Проверить валидность кода (без регистрации)"""

    # Защита от перебора кодов: 30 проверок / 15 минут по IP
    rate_limiter.check(f"code_validate:{client_ip(http_request)}", max_hits=30, window_seconds=900)

    result = await db.execute(
        select(AccessCode).where(
            and_(
                AccessCode.code == code.upper(),
                AccessCode.is_active == True
            )
        )
    )
    access_code = result.scalar_one_or_none()

    if not access_code:
        return {"valid": False, "reason": "invalid"}

    if access_code.expires_at and access_code.expires_at < datetime.utcnow():
        return {"valid": False, "reason": "expired"}

    if access_code.is_used:
        # Получаем роль пользователя
        user_result = await db.execute(
            select(User).where(User.id == access_code.user_id)
        )
        user = user_result.scalar_one_or_none()
        role = user.role.value if user else "student"
        return {"valid": True, "is_used": True, "can_login": True, "role": role}

    return {"valid": True, "is_used": False}
