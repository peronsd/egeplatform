"""
API для работы с вариантами
"""
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, status, Query
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload
from pydantic import BaseModel
from datetime import datetime, timezone, timedelta

MOSCOW_TZ = timezone(timedelta(hours=3))


def _strip_tz(dt):
    if dt is None:
        return None
    if dt.tzinfo is not None and dt.tzinfo != MOSCOW_TZ:
        dt = dt.astimezone(MOSCOW_TZ)
    return dt.strftime('%Y-%m-%dT%H:%M')


from ..db.database import get_db
from ..models.models import Variant, VariantTask, Task, User, Attempt, Submission
from ..core.auth import get_current_user, get_current_teacher
from ..core.cache import cache_get, cache_set
import sys
import os

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '../../..'))
from shared.models import VariantSchema, UserRole
from shared.utils import is_deadline_overdue

router = APIRouter()


class VariantAssignRequest(BaseModel):
    variant_id: int
    student_ids: List[int]
    deadline: Optional[str] = None


# === Назначение вариантов (ПЕРЕД /{variant_id}) ===

@router.post("/assign")
async def assign_variant(
    request: VariantAssignRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Назначить вариант ученикам"""

    result = await db.execute(select(Variant).where(Variant.id == request.variant_id))
    variant = result.scalar_one_or_none()
    if not variant:
        raise HTTPException(status_code=404, detail="Variant not found")

    deadline_dt = None
    if request.deadline:
        try:
            deadline_dt = datetime.fromisoformat(request.deadline.replace('Z', '+00:00'))
            if deadline_dt.tzinfo is None:
                deadline_dt = deadline_dt.replace(tzinfo=MOSCOW_TZ)
        except:
            pass

    created = []
    for student_id in request.student_ids:
        student_result = await db.execute(select(User).where(User.id == student_id))
        if not student_result.scalar_one_or_none():
            continue

        attempt = Attempt(
            user_id=student_id,
            variant_id=request.variant_id,
            assigned_by=current_user.id,
            status="assigned",
            is_completed=False,
            deadline=deadline_dt
        )
        db.add(attempt)
        created.append(student_id)

    await db.commit()
    return {"assigned": len(created), "student_ids": created}


@router.get("/assignments")
async def get_variant_assignments(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Получить плоский список всех выдач вариантов ученикам"""

    result = await db.execute(
        select(Attempt)
        .where(Attempt.assigned_by == current_user.id)
        .order_by(Attempt.started_at.desc())
    )
    attempts = result.scalars().all()

    if not attempts:
        return []

    SCORE_CONVERSION = {
        0:0,1:7,2:14,3:20,4:27,5:34,6:40,7:43,8:46,9:48,10:51,
        11:54,12:56,13:59,14:62,15:64,16:67,17:70,18:72,19:75,20:78,
        21:80,22:83,23:85,24:88,25:90,26:93,27:95,28:98,29:100
    }

    result_data = []
    for attempt in attempts:
        student_result = await db.execute(
            select(User).where(User.id == attempt.user_id)
        )
        student = student_result.scalar_one_or_none()

        variant_result = await db.execute(
            select(Variant).where(Variant.id == attempt.variant_id)
        )
        variant = variant_result.scalar_one_or_none()

        secondary = SCORE_CONVERSION.get(attempt.total_score, 0)

        result_data.append({
            "attempt_id": attempt.id,
            "variant_id": attempt.variant_id,
            "variant_title": variant.title if variant else "Неизвестный",
            "student": {
                "id": student.id,
                "full_name": student.full_name,
                "username": student.username,
            } if student else None,
            "status": attempt.status or ("completed" if attempt.is_completed else "in_progress" if attempt.total_score > 0 else "assigned"),
            "is_completed": attempt.is_completed,
            "is_overdue": is_deadline_overdue(attempt.deadline) if not attempt.is_completed else False,
            "started_at": _strip_tz(attempt.started_at),
            "completed_at": _strip_tz(attempt.completed_at),
            "deadline": _strip_tz(attempt.deadline),
            "total_score": attempt.total_score,
            "secondary_score": secondary,
            "total_time_seconds": attempt.total_time_seconds,
        })

    return result_data


@router.get("/student/{student_id}/stats")
async def get_student_variant_stats(
    student_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Получить статистику вариантов ученика"""

    result = await db.execute(
        select(Attempt)
        .where(
            Attempt.user_id == student_id,
            Attempt.assigned_by.isnot(None)
        )
        .order_by(Attempt.started_at.desc())
    )
    attempts = result.scalars().all()

    SCORE_CONVERSION = {
        0:0,1:7,2:14,3:20,4:27,5:34,6:40,7:43,8:46,9:48,10:51,
        11:54,12:56,13:59,14:62,15:64,16:67,17:70,18:72,19:75,20:78,
        21:80,22:83,23:85,24:88,25:90,26:93,27:95,28:98,29:100
    }

    return [
        {
            "attempt_id": a.id,
            "variant_id": a.variant_id,
            "status": a.status or ("completed" if a.is_completed else "in_progress"),
            "total_score": a.total_score,
            "secondary_score": SCORE_CONVERSION.get(a.total_score, 0),
            "completed_at": _strip_tz(a.completed_at),
            "deadline": _strip_tz(a.deadline),
        }
        for a in attempts
    ]


@router.get("/attempt/{attempt_id}/details")
async def get_attempt_details(
    attempt_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Получить детали попытки с ответами ученика"""

    # Получаем попытку
    result = await db.execute(
        select(Attempt).where(Attempt.id == attempt_id)
    )
    attempt = result.scalar_one_or_none()

    if not attempt:
        raise HTTPException(status_code=404, detail="Attempt not found")

    # Проверяем доступ (ученик видит свою, преподаватель — только назначенную им, root — любую)
    is_student = attempt.user_id == current_user.id
    is_teacher = attempt.assigned_by == current_user.id or current_user.is_root_teacher

    if not is_student and not is_teacher:
        raise HTTPException(status_code=403, detail="Access denied")

    # Эталоны ответов: ученику — только после завершения попытки (разбор); преподавателю/root — всегда
    reveal_answers = is_teacher or (is_student and attempt.is_completed)

    # Получаем.variant
    variant_result = await db.execute(
        select(Variant).where(Variant.id == attempt.variant_id)
    )
    variant = variant_result.scalar_one_or_none()

    # Получаем задания варианта
    vt_result = await db.execute(
        select(VariantTask.task_id, VariantTask.order)
        .where(VariantTask.variant_id == attempt.variant_id)
        .order_by(VariantTask.order)
    )
    task_ids = [(row[0], row[1]) for row in vt_result.all()]

    # Получаем решения
    submissions_result = await db.execute(
        select(Submission).where(Submission.attempt_id == attempt_id)
    )
    submissions = submissions_result.scalars().all()

    # Формируем данные по каждому заданию
    tasks_data = []
    for task_id, order in task_ids:
        # Получаем задание
        task_result = await db.execute(select(Task).where(Task.id == task_id))
        task = task_result.scalar_one_or_none()

        # Получаем решение ученика
        sub = next((s for s in submissions if s.task_id == task_id), None)

        tasks_data.append({
            "order": order,
            "task_id": task_id,
            "task_number": task.number if task else 0,
            "task_title": task.title if task else "",
            "task_description": task.description if task else "",
            "task_topic": task.topic if task else "",
            "task_images": task.images if task else [],
            "task_attachments": task.attachments if task else [],
            "correct_answers": task.correct_answers if (task and reveal_answers) else [],
            "is_code_task": task.is_code_task if task else False,
            "student_answers": sub.answers if sub else None,
            "student_code": sub.code if sub else None,
            "student_file_url": sub.file_url if sub else None,
            "student_file_name": sub.file_name if sub else None,
            "is_correct": sub.is_correct if sub else None,
            "score": sub.score if sub else 0,
            "max_score": task.max_score if task else 1,
        })

    SCORE_CONVERSION = {
        0:0,1:7,2:14,3:20,4:27,5:34,6:40,7:43,8:46,9:48,10:51,
        11:54,12:56,13:59,14:62,15:64,16:67,17:70,18:72,19:75,20:78,
        21:80,22:83,23:85,24:88,25:90,26:93,27:95,28:98,29:100
    }

    return {
        "attempt_id": attempt.id,
        "variant_id": attempt.variant_id,
        "variant_title": variant.title if variant else "",
        "is_completed": attempt.is_completed,
        "status": attempt.status,
        "total_score": attempt.total_score,
        "secondary_score": SCORE_CONVERSION.get(attempt.total_score, 0),
        "total_time_seconds": attempt.total_time_seconds or 0,
        "started_at": _strip_tz(attempt.started_at),
        "completed_at": _strip_tz(attempt.completed_at),
        "tasks": tasks_data,
    }


@router.get("/my-assigned")
async def get_my_assigned_variants(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Получить назначенные ученику варианты с прогрессом"""

    SCORE_CONVERSION = {
        0:0,1:7,2:14,3:20,4:27,5:34,6:40,7:43,8:46,9:48,10:51,
        11:54,12:56,13:59,14:62,15:64,16:67,17:70,18:72,19:75,20:78,
        21:80,22:83,23:85,24:88,25:90,26:93,27:95,28:98,29:100
    }

    # Получаем все попытки ученика (назначенные + начатые)
    result = await db.execute(
        select(Attempt)
        .where(Attempt.user_id == current_user.id)
        .order_by(Attempt.started_at.desc())
    )
    attempts = result.scalars().all()

    result_data = []
    for attempt in attempts:
        # Получаем вариант
        variant_result = await db.execute(
            select(Variant).where(Variant.id == attempt.variant_id)
        )
        variant = variant_result.scalar_one_or_none()

        # Получаем задания варианта
        vt_result = await db.execute(
            select(VariantTask.task_id)
            .where(VariantTask.variant_id == attempt.variant_id)
            .order_by(VariantTask.order)
        )
        task_ids = [row[0] for row in vt_result.all()]

        # Получаем решения
        subs_result = await db.execute(
            select(Submission)
            .where(Submission.attempt_id == attempt.id)
        )
        submissions = subs_result.scalars().all()

        submitted_count = len(submissions)
        correct_count = sum(1 for s in submissions if s.is_correct)

        result_data.append({
            "attempt_id": attempt.id,
            "variant_id": attempt.variant_id,
            "variant_title": variant.title if variant else "Неизвестный",
            "variant_description": variant.description if variant else None,
            "task_ids": task_ids,
            "task_count": len(task_ids),
            "status": attempt.status or ("completed" if attempt.is_completed else "in_progress" if submitted_count > 0 else "assigned"),
            "is_completed": attempt.is_completed,
            "is_overdue": is_deadline_overdue(attempt.deadline) if not attempt.is_completed else False,
            "assigned_by": attempt.assigned_by,
            "started_at": _strip_tz(attempt.started_at),
            "completed_at": _strip_tz(attempt.completed_at),
            "deadline": _strip_tz(attempt.deadline),
            "total_score": attempt.total_score,
            "secondary_score": SCORE_CONVERSION.get(attempt.total_score, 0),
            "submitted_count": submitted_count,
            "correct_count": correct_count,
            "total_time_seconds": attempt.total_time_seconds,
        })

    return result_data


# === Базовые CRUD операции ===

@router.get("/", response_model=List[VariantSchema])
async def get_variants(
    skip: int = Query(0, ge=0),
    limit: int = Query(20, ge=1, le=50),
    is_active: Optional[bool] = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Получить список вариантов"""

    is_teacher = current_user.role == UserRole.TEACHER
    cache_key = f"variants:list:{skip}:{limit}:{is_active}:{'t' if is_teacher else 's'}"
    cached = await cache_get(cache_key)
    if cached:
        return [VariantSchema(**v) for v in cached]

    query = select(Variant).options(selectinload(Variant.variant_tasks))

    if is_teacher:
        if is_active is not None:
            query = query.where(Variant.is_active == is_active)
    else:
        # Ученикам — только активные (публичные) варианты, черновики не показываем
        query = query.where(Variant.is_active == True)

    query = query.offset(skip).limit(limit).order_by(Variant.id.desc())

    result = await db.execute(query)
    variants = result.scalars().all()

    variant_schemas = []
    for variant in variants:
        task_ids = [vt.task_id for vt in sorted(variant.variant_tasks, key=lambda x: x.order)]
        if not task_ids:
            # Пропускаем пустые черновики/пресеты — VariantSchema требует task_ids >= 1
            continue
        variant_schemas.append(
            VariantSchema(
                id=variant.id,
                title=variant.title,
                description=variant.description,
                task_ids=task_ids,
                is_active=variant.is_active,
                created_at=variant.created_at,
                updated_at=variant.updated_at
            )
        )

    await cache_set(cache_key, [v.model_dump() for v in variant_schemas], ttl=60)

    return variant_schemas


@router.get("/{variant_id}", response_model=VariantSchema)
async def get_variant(
    variant_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Получить вариант по ID"""

    result = await db.execute(
        select(Variant)
        .options(selectinload(Variant.variant_tasks))
        .where(Variant.id == variant_id)
    )
    variant = result.scalar_one_or_none()

    if not variant:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Variant not found"
        )

    task_ids = [vt.task_id for vt in sorted(variant.variant_tasks, key=lambda x: x.order)]

    return VariantSchema(
        id=variant.id,
        title=variant.title,
        description=variant.description,
        task_ids=task_ids,
        is_active=variant.is_active,
        created_at=variant.created_at,
        updated_at=variant.updated_at
    )
