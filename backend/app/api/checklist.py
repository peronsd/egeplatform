"""
API чек-листа заданий по ученикам (только для преподавателя).

Ячейка (ученик × задание) может иметь статус:
  - 'done'        — зелёный, «прошли полностью»
  - 'in_progress' — жёлтый, «ещё проходим»
  - None          — не отмечено
И необязательный текстовый комментарий.
"""
from typing import List, Optional
from datetime import datetime
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select, and_, delete
from sqlalchemy.ext.asyncio import AsyncSession
from pydantic import BaseModel

from ..db.database import get_db
from ..models.models import TaskChecklistItem, AccessCode, User
from ..core.auth import get_current_teacher

router = APIRouter()

# Допустимые строки-номера заданий: 1..18, 19-21 (объединённая строка), 22..25, 26, 27
VALID_TASKS = [str(n) for n in range(1, 19)] + ['19-21'] + [str(n) for n in range(22, 26)] + ['26', '27']
VALID_STATUSES = (None, 'done', 'in_progress')


class ChecklistItemSchema(BaseModel):
    """Пункт чек-листа"""
    id: int
    student_id: int
    task_number: str
    status: Optional[str] = None
    comment: Optional[str] = None
    updated_at: Optional[datetime] = None

    class Config:
        from_attributes = True


class ChecklistUpdateRequest(BaseModel):
    """Полное новое состояние ячейки (status + comment)"""
    status: Optional[str] = None
    comment: Optional[str] = None


async def _student_belongs_to_teacher(db: AsyncSession, student_id: int, teacher_id: int) -> bool:
    """Ученик привязан к преподавателю через код доступа?"""
    result = await db.execute(
        select(AccessCode.id).where(
            and_(
                AccessCode.user_id == student_id,
                AccessCode.created_by == teacher_id
            )
        ).limit(1)
    )
    return result.scalar_one_or_none() is not None


@router.get("/", response_model=List[ChecklistItemSchema])
async def get_checklist(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Все пункты чек-листа для учеников текущего преподавателя"""
    result = await db.execute(
        select(TaskChecklistItem).where(
            TaskChecklistItem.teacher_id == current_user.id
        )
    )
    items = result.scalars().all()
    return [ChecklistItemSchema.model_validate(i) for i in items]


@router.put("/{student_id}/{task_number}", response_model=ChecklistItemSchema)
async def upsert_checklist_item(
    student_id: int,
    task_number: str,
    request: ChecklistUpdateRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Установить состояние ячейки чек-листа (ученик × задание)"""

    if task_number not in VALID_TASKS:
        raise HTTPException(status_code=400, detail="Недопустимый номер задания")

    if request.status not in VALID_STATUSES:
        raise HTTPException(status_code=400, detail="Недопустимый статус")

    if not await _student_belongs_to_teacher(db, student_id, current_user.id):
        raise HTTPException(status_code=404, detail="Ученик не найден")

    # Ячейка пуста (нет статуса и комментария) — удаляем строку, чтобы не копить мусор
    if request.status is None and not (request.comment or '').strip():
        result = await db.execute(
            delete(TaskChecklistItem).where(
                and_(
                    TaskChecklistItem.student_id == student_id,
                    TaskChecklistItem.teacher_id == current_user.id,
                    TaskChecklistItem.task_number == task_number,
                )
            )
        )
        await db.commit()
        if result.rowcount:
            return ChecklistItemSchema(
                id=0, student_id=student_id, task_number=task_number,
                status=None, comment=None, updated_at=None
            )
        raise HTTPException(status_code=404, detail="Ячейка не найдена")

    # Ищем существующую ячейку
    result = await db.execute(
        select(TaskChecklistItem).where(
            and_(
                TaskChecklistItem.student_id == student_id,
                TaskChecklistItem.teacher_id == current_user.id,
                TaskChecklistItem.task_number == task_number,
            )
        )
    )
    item = result.scalar_one_or_none()

    if item is None:
        item = TaskChecklistItem(
            student_id=student_id,
            teacher_id=current_user.id,
            task_number=task_number,
        )
        db.add(item)

    item.status = request.status
    item.comment = (request.comment or '').strip() or None
    item.updated_by = current_user.id
    item.updated_at = datetime.utcnow()

    await db.commit()
    await db.refresh(item)
    return ChecklistItemSchema.model_validate(item)
