"""
API для ссылок на личные доски учеников
"""
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from pydantic import BaseModel

from ..db.database import get_db
from ..models.models import User, WhiteboardLink
from ..core.auth import get_current_user, get_current_teacher
from ..core.ownership import is_student_of_teacher
import sys
import os

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '../../..'))
from shared.models import UserRole


class WhiteboardLinkRequest(BaseModel):
    student_id: int
    url: str


router = APIRouter()


@router.get("/student/{student_id}")
async def get_student_whiteboard(
    student_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Получить ссылку на доску ученика"""
    # IDOR-защита: ученик видит только свою доску; преподаватель — только своего ученика
    if current_user.role == UserRole.TEACHER:
        if not await is_student_of_teacher(db, current_user.id, student_id):
            raise HTTPException(status_code=403, detail="Доступ запрещён")
    elif current_user.id != student_id:
        raise HTTPException(status_code=403, detail="Доступ запрещён")

    result = await db.execute(
        select(WhiteboardLink).where(WhiteboardLink.student_id == student_id)
    )
    link = result.scalar_one_or_none()
    if not link:
        return {"url": None}
    return {"url": link.url}


@router.get("/my")
async def get_my_whiteboard(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Получить свою ссылку на доску"""
    result = await db.execute(
        select(WhiteboardLink).where(WhiteboardLink.student_id == current_user.id)
    )
    link = result.scalar_one_or_none()
    if not link:
        return {"url": None}
    return {"url": link.url}


@router.post("/")
async def set_whiteboard(
    request: WhiteboardLinkRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Установить ссылку на доску ученика (только преподаватель)"""
    # Проверяем что ученик существует
    student_result = await db.execute(
        select(User).where(User.id == request.student_id)
    )
    student = student_result.scalar_one_or_none()
    if not student:
        raise HTTPException(status_code=404, detail="Student not found")

    # IDOR-защита: только для своего ученика
    if not await is_student_of_teacher(db, current_user.id, request.student_id):
        raise HTTPException(status_code=403, detail="Доступ запрещён")

    # Валидация URL: только http/https (защита от javascript:/data: XSS)
    if not request.url.startswith(('http://', 'https://')):
        raise HTTPException(status_code=400, detail="Недопустимый URL. Разрешены только http/https ссылки")

    # Проверяем или создаём запись
    existing_result = await db.execute(
        select(WhiteboardLink).where(WhiteboardLink.student_id == request.student_id)
    )
    existing = existing_result.scalar_one_or_none()

    if existing:
        existing.url = request.url
    else:
        link = WhiteboardLink(
            student_id=request.student_id,
            url=request.url
        )
        db.add(link)

    await db.commit()
    return {"url": request.url}


@router.delete("/student/{student_id}")
async def delete_whiteboard(
    student_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Удалить ссылку на доску ученика (только преподаватель)"""
    # IDOR-защита: только для своего ученика
    if not await is_student_of_teacher(db, current_user.id, student_id):
        raise HTTPException(status_code=403, detail="Доступ запрещён")

    result = await db.execute(
        select(WhiteboardLink).where(WhiteboardLink.student_id == student_id)
    )
    link = result.scalar_one_or_none()
    if link:
        await db.delete(link)
        await db.commit()
    return {"ok": True}
