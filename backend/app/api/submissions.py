"""
API для работы с решениями (submissions)
"""
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, status, Query
from sqlalchemy import select, and_
from sqlalchemy.ext.asyncio import AsyncSession
from datetime import datetime, timezone, timedelta
import sys
import os

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '../../..'))

from ..db.database import get_db
from ..models.models import Submission, Task, User, Attempt
from ..core.auth import get_current_user, get_current_teacher
from ..core.ownership import is_student_of_teacher
from shared.models import SubmissionSchema, SubmissionStatus
from shared.utils import evaluate_answers, get_task_scoring_rule, is_deadline_overdue

router = APIRouter()

MOSCOW_TZ = timezone(timedelta(hours=3))


def _strip_tz(dt: datetime) -> str:
    """Конвертирует UTC время в МСК и возвращает строку без таймзоны"""
    if dt is None:
        return None
    if dt.tzinfo is not None and dt.tzinfo != MOSCOW_TZ:
        dt = dt.astimezone(MOSCOW_TZ)
    return dt.strftime('%Y-%m-%dT%H:%M')


@router.post("/", response_model=SubmissionSchema, status_code=status.HTTP_201_CREATED)
async def create_submission(
    submission_data: SubmissionSchema,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Создать новое решение и проверить его"""

    # Проверяем что задание существует
    result = await db.execute(select(Task).where(Task.id == submission_data.task_id))
    task = result.scalar_one_or_none()

    if not task:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Task not found"
        )

    # Проверяем дедлайн попытки и принадлежность (IDOR-защита)
    if submission_data.attempt_id:
        attempt_result = await db.execute(
            select(Attempt).where(Attempt.id == submission_data.attempt_id)
        )
        attempt = attempt_result.scalar_one_or_none()
        if attempt and attempt.user_id != current_user.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Чужая попытка: решение можно привязывать только к своей попытке"
            )
        if attempt and attempt.deadline and not attempt.is_completed:
            if is_deadline_overdue(attempt.deadline):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Дедлайн варианта истёк"
                )

    # Автоматическая проверка ответа
    is_correct = False
    score = 0
    percentage = 0.0
    if submission_data.answers:
        scoring_rule = get_task_scoring_rule(task.number, task.answer_table_rows or 0, task.max_score)
        is_correct, percentage, correct_units, total_units = evaluate_answers(
            submission_data.answers,
            task.correct_answers,
            task.is_case_sensitive,
            task.is_order_important,
            task.answer_table_rows or 0,
            scoring_rule,
        )
        # Частичные баллы: доля правильных единиц (строк / ячеек / ответов) от максимума
        score = round(correct_units / total_units * task.max_score) if total_units > 0 else 0

    # Определяем статус
    if is_correct:
        submission_status = SubmissionStatus.CORRECT
    elif percentage > 0:
        submission_status = SubmissionStatus.PARTIAL
    elif submission_data.answers:
        submission_status = SubmissionStatus.INCORRECT
    else:
        submission_status = SubmissionStatus.PENDING

    # Проверяем нет ли уже решения для этой попытки (повторная отправка = обновление)
    existing_result = await db.execute(
        select(Submission).where(
            and_(
                Submission.user_id == current_user.id,
                Submission.task_id == submission_data.task_id,
                Submission.attempt_id == submission_data.attempt_id
            )
        ).order_by(Submission.id.desc())
    )
    existing = existing_result.scalars().first()

    if existing:
        # Обновляем существующее решение
        existing.answers = submission_data.answers
        existing.code = submission_data.code
        existing.file_url = getattr(submission_data, 'file_url', None)
        existing.file_name = getattr(submission_data, 'file_name', None)
        existing.status = submission_status
        existing.is_correct = is_correct
        existing.score = score
        existing.time_spent = getattr(submission_data, 'time_spent', None)
        existing.checked_at = datetime.utcnow()
        submission = existing
    else:
        # Создаём новое решение
        submission = Submission(
            user_id=current_user.id,
            task_id=submission_data.task_id,
            variant_id=submission_data.variant_id,
            attempt_id=getattr(submission_data, 'attempt_id', None),
            answers=submission_data.answers,
            code=submission_data.code,
            file_url=getattr(submission_data, 'file_url', None),
            file_name=getattr(submission_data, 'file_name', None),
            status=submission_status,
            is_correct=is_correct,
            score=score,
            time_spent=getattr(submission_data, 'time_spent', None),
            checked_at=datetime.utcnow()
        )
        db.add(submission)

    await db.commit()
    await db.refresh(submission)

    data = SubmissionSchema.model_validate(submission).model_dump()
    data['submitted_at'] = _strip_tz(submission.submitted_at)
    data['checked_at'] = _strip_tz(submission.checked_at)
    return data


@router.get("/{submission_id}", response_model=SubmissionSchema)
async def get_submission(
    submission_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Получить решение по ID"""

    result = await db.execute(
        select(Submission).where(
            and_(
                Submission.id == submission_id,
                Submission.user_id == current_user.id
            )
        )
    )
    submission = result.scalar_one_or_none()

    if not submission:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Submission not found"
        )

    data = SubmissionSchema.model_validate(submission).model_dump()
    data['submitted_at'] = _strip_tz(submission.submitted_at)
    data['checked_at'] = _strip_tz(submission.checked_at)
    return data


@router.get("/", response_model=List[SubmissionSchema])
async def get_submissions(
    task_id: Optional[int] = None,
    variant_id: Optional[int] = None,
    attempt_id: Optional[int] = None,
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Получить список решений пользователя"""

    query = select(Submission).where(Submission.user_id == current_user.id)

    if task_id:
        query = query.where(Submission.task_id == task_id)
    if variant_id:
        query = query.where(Submission.variant_id == variant_id)
    if attempt_id:
        query = query.where(Submission.attempt_id == attempt_id)

    query = query.offset(skip).limit(limit).order_by(Submission.submitted_at.desc())

    result = await db.execute(query)
    submissions = result.scalars().all()

    out = []
    for s in submissions:
        d = SubmissionSchema.model_validate(s).model_dump()
        d['submitted_at'] = _strip_tz(s.submitted_at)
        d['checked_at'] = _strip_tz(s.checked_at)
        out.append(d)
    return out


@router.get("/user/{user_id}", response_model=List[SubmissionSchema])
async def get_user_submissions(
    user_id: int,
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Получить решения ученика (только для преподавателя)"""

    # IDOR-защита: преподаватель видит решения только своих учеников
    if not await is_student_of_teacher(db, current_user.id, user_id):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Доступ запрещён")

    query = select(Submission).where(Submission.user_id == user_id)
    query = query.offset(skip).limit(limit).order_by(Submission.submitted_at.desc())

    result = await db.execute(query)
    submissions = result.scalars().all()

    out = []
    for s in submissions:
        d = SubmissionSchema.model_validate(s).model_dump()
        d['submitted_at'] = _strip_tz(s.submitted_at)
        d['checked_at'] = _strip_tz(s.checked_at)
        out.append(d)
    return out
