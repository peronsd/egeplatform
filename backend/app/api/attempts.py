"""
API для работы с попытками прохождения вариантов
"""
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, status, Query
from sqlalchemy import select, and_
from sqlalchemy.ext.asyncio import AsyncSession
from datetime import datetime, timezone, timedelta
from pydantic import BaseModel, field_validator
import sys
import os

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '../../..'))

from ..db.database import get_db
from ..models.models import Attempt, Variant, User, Submission
from ..core.auth import get_current_user, get_current_teacher
from shared.models import AttemptSchema, UserRole
from shared.utils import calculate_total_score, is_deadline_overdue

MOSCOW_TZ = timezone(timedelta(hours=3))


def _strip_tz(dt: datetime) -> str:
    if dt is None:
        return None
    if dt.tzinfo is not None and dt.tzinfo != MOSCOW_TZ:
        dt = dt.astimezone(MOSCOW_TZ)
    return dt.strftime('%Y-%m-%dT%H:%M')

router = APIRouter()


@router.post("/", response_model=AttemptSchema, status_code=status.HTTP_201_CREATED)
async def create_attempt(
    variant_id: int,
    attempt_id: Optional[int] = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Начать попытку прохождения варианта (или продолжить назначенную)"""

    # Если передан attempt_id — начинаем конкретную попытку
    if attempt_id is not None:
        result = await db.execute(
            select(Attempt).where(
                and_(
                    Attempt.id == attempt_id,
                    Attempt.user_id == current_user.id,
                    Attempt.variant_id == variant_id
                )
            )
        )
        attempt = result.scalar_one_or_none()
        if not attempt:
            raise HTTPException(status_code=404, detail="Attempt not found")
        if attempt.is_completed:
            raise HTTPException(status_code=400, detail="Attempt already completed")
        
        attempt.status = "in_progress"
        await db.commit()
        await db.refresh(attempt)
        try:
            data = AttemptSchema.model_validate(attempt).model_dump()
            data['is_overdue'] = is_deadline_overdue(attempt.deadline) if not attempt.is_completed else False
            return data
        except Exception as e:
            print(f"[Attempts] Schema error for existing: {type(e).__name__}: {e}")
            import traceback; traceback.print_exc()
            raise

    # Старое поведение — ищем любую незавершённую попытку для этого варианта
    # Берём самую свежую (по дате создания), чтобы повторная выдача открывала новый attempt
    existing_result = await db.execute(
        select(Attempt).where(
            and_(
                Attempt.user_id == current_user.id,
                Attempt.variant_id == variant_id,
                Attempt.is_completed == False
            )
        ).order_by(Attempt.started_at.desc())
    )
    existing = existing_result.scalars().first()

    if existing:
        existing.status = "in_progress"
        await db.commit()
        await db.refresh(existing)
        try:
            data = AttemptSchema.model_validate(existing).model_dump()
            data['is_overdue'] = is_deadline_overdue(existing.deadline) if not existing.is_completed else False
            return data
        except Exception as e:
            print(f"[Attempts] Schema error for existing: {type(e).__name__}: {e}")
            import traceback; traceback.print_exc()
            raise

    # Проверяем что вариант существует
    result = await db.execute(select(Variant).where(Variant.id == variant_id))
    variant = result.scalar_one_or_none()

    if not variant:
        raise HTTPException(status_code=404, detail="Variant not found")

    # Ученик не может начать попытку по неактивному (черновому) варианту
    if not variant.is_active and current_user.role == UserRole.STUDENT:
        raise HTTPException(status_code=403, detail="Вариант недоступен")

    # Создаём новую попытку
    attempt = Attempt(
        user_id=current_user.id,
        variant_id=variant_id,
        status="in_progress",
        started_at=datetime.utcnow(),
        is_completed=False,
        total_time_seconds=0
    )

    db.add(attempt)
    await db.commit()
    await db.refresh(attempt)

    try:
        data = AttemptSchema.model_validate(attempt).model_dump()
        data['is_overdue'] = is_deadline_overdue(attempt.deadline) if not attempt.is_completed else False
        return data
    except Exception as e:
        print(f"[Attempts] Schema error for new: {type(e).__name__}: {e}")
        import traceback; traceback.print_exc()
        raise


@router.get("/{attempt_id}", response_model=AttemptSchema)
async def get_attempt(
    attempt_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Получить попытку по ID"""

    result = await db.execute(
        select(Attempt).where(
            and_(
                Attempt.id == attempt_id,
                Attempt.user_id == current_user.id
            )
        )
    )
    attempt = result.scalar_one_or_none()

    if not attempt:
        raise HTTPException(status_code=404, detail="Attempt not found")

    return AttemptSchema.model_validate(attempt)


@router.post("/{attempt_id}/pause")
async def pause_attempt(
    attempt_id: int,
    time_spent: int = 0,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Приостановить попытку и сохранить время"""

    result = await db.execute(
        select(Attempt).where(
            and_(
                Attempt.id == attempt_id,
                Attempt.user_id == current_user.id
            )
        )
    )
    attempt = result.scalar_one_or_none()

    if not attempt:
        raise HTTPException(status_code=404, detail="Attempt not found")

    if attempt.is_completed:
        raise HTTPException(status_code=400, detail="Attempt already completed")

    attempt.status = "paused"
    attempt.total_time_seconds = time_spent
    attempt.paused_at = datetime.utcnow()
    await db.commit()

    return {"status": "paused", "total_seconds": time_spent}


@router.post("/{attempt_id}/resume")
async def resume_attempt(
    attempt_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Возобновить попытку"""

    result = await db.execute(
        select(Attempt).where(
            and_(
                Attempt.id == attempt_id,
                Attempt.user_id == current_user.id
            )
        )
    )
    attempt = result.scalar_one_or_none()

    if not attempt:
        raise HTTPException(status_code=404, detail="Attempt not found")

    if attempt.is_completed:
        raise HTTPException(status_code=400, detail="Attempt already completed")

    attempt.status = "in_progress"
    attempt.paused_at = None
    await db.commit()

    return {"status": "resumed"}


@router.post("/{attempt_id}/complete", response_model=AttemptSchema)
async def complete_attempt(
    attempt_id: int,
    time_spent: int = 0,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Завершить попытку и подсчитать результаты"""

    result = await db.execute(
        select(Attempt).where(
            and_(
                Attempt.id == attempt_id,
                Attempt.user_id == current_user.id
            )
        )
    )
    attempt = result.scalar_one_or_none()

    if not attempt:
        raise HTTPException(status_code=404, detail="Attempt not found")

    if attempt.is_completed:
        raise HTTPException(status_code=400, detail="Attempt already completed")

    # Получаем все решения для этой попытки
    submissions_result = await db.execute(
        select(Submission).where(Submission.attempt_id == attempt_id)
    )
    submissions = submissions_result.scalars().all()

    # Учитываем только последнее решение по каждому заданию (защита от дублей)
    by_task = {}
    for s in submissions:
        by_task[s.task_id] = s
    submission_dicts = [{"score": s.score, "task_id": s.task_id} for s in by_task.values()]
    primary_score, secondary_score = calculate_total_score(submission_dicts)

    # Обновляем попытку
    attempt.is_completed = True
    attempt.status = "completed"
    attempt.completed_at = datetime.utcnow()
    attempt.total_time_seconds = time_spent
    attempt.total_score = primary_score
    attempt.secondary_score = secondary_score

    await db.commit()
    await db.refresh(attempt)

    data = AttemptSchema.model_validate(attempt).model_dump()
    data['is_overdue'] = False  # Завершённая попытка
    return data


@router.get("/{attempt_id}/timer")
async def get_timer(
    attempt_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Получить текущее значение таймера"""

    result = await db.execute(
        select(Attempt).where(
            and_(
                Attempt.id == attempt_id,
                Attempt.user_id == current_user.id
            )
        )
    )
    attempt = result.scalar_one_or_none()

    if not attempt:
        raise HTTPException(status_code=404, detail="Attempt not found")

    return {
        "total_seconds": attempt.total_time_seconds or 0,
        "is_running": attempt.status == "in_progress",
        "is_completed": attempt.is_completed
    }


@router.get("/")
async def get_attempts(
    variant_id: Optional[int] = None,
    is_completed: Optional[bool] = None,
    skip: int = Query(0, ge=0),
    limit: int = Query(20, ge=1, le=50),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Получить список попыток пользователя"""

    query = select(Attempt).where(Attempt.user_id == current_user.id)

    if variant_id:
        query = query.where(Attempt.variant_id == variant_id)
    if is_completed is not None:
        query = query.where(Attempt.is_completed == is_completed)

    query = query.offset(skip).limit(limit).order_by(Attempt.started_at.desc())

    result = await db.execute(query)
    attempts = result.scalars().all()

    out = []
    for a in attempts:
        d = AttemptSchema.model_validate(a).model_dump()
        d['is_overdue'] = is_deadline_overdue(a.deadline) if not a.is_completed else False
        out.append(d)
    return out


class ExtendDeadlineRequest(BaseModel):
    deadline: datetime

    @field_validator('deadline', mode='wrap')
    @classmethod
    def ensure_moscow(cls, v, handler):
        if isinstance(v, str):
            v = datetime.fromisoformat(v)
        if isinstance(v, datetime) and v.tzinfo is None:
            from datetime import timezone, timedelta
            v = v.replace(tzinfo=timezone(timedelta(hours=3)))
        return v


@router.put("/{attempt_id}/deadline")
async def extend_attempt_deadline(
    attempt_id: int,
    request: ExtendDeadlineRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Продлить дедлайн попытки (только преподаватель, назначивший вариант)"""
    result = await db.execute(
        select(Attempt).where(Attempt.id == attempt_id)
    )
    attempt = result.scalar_one_or_none()
    if not attempt:
        raise HTTPException(status_code=404, detail="Attempt not found")

    # Проверяем права: только преподаватель, назначивший эту попытку (ученик сам себе продлевать не может)
    if attempt.assigned_by != current_user.id and not current_user.is_root_teacher:
        raise HTTPException(status_code=403, detail="No access to this attempt")

    attempt.deadline = request.deadline
    await db.commit()

    return {"deadline": _strip_tz(attempt.deadline)}
