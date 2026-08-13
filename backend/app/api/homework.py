"""
API для домашних заданий
"""
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select, and_
from sqlalchemy.ext.asyncio import AsyncSession
from pydantic import BaseModel, field_validator
from datetime import datetime, timezone, timedelta

from ..db.database import get_db
from ..models.models import (
    User, Homework, HomeworkAssignment, HomeworkSubmission,
    Task, Comment
)
from ..core.auth import get_current_user, get_current_teacher
from ..core.ownership import is_student_of_teacher
import sys
import os

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '../../..'))
from shared.models import (
    HomeworkSchema,
    HomeworkSubmissionSchema, CommentSchema
)
from shared.utils import evaluate_answers, get_task_scoring_rule, is_deadline_overdue

router = APIRouter()


MOSCOW_TZ = timezone(timedelta(hours=3))


def _to_moscow(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=MOSCOW_TZ)
    return dt


def _strip_tz(dt: datetime) -> str:
    if dt is None:
        return None
    if dt.tzinfo is not None and dt.tzinfo != MOSCOW_TZ:
        dt = dt.astimezone(MOSCOW_TZ)
    return dt.strftime('%Y-%m-%dT%H:%M')


class CreateHomeworkRequest(BaseModel):
    """Запрос на создание домашки"""
    title: str
    description: Optional[str] = None
    task_ids: List[int] = []
    custom_tasks: Optional[List[dict]] = None
    deadline: Optional[datetime] = None
    student_ids: List[int]  # Кому назначить

    @field_validator('deadline', mode='wrap')
    @classmethod
    def ensure_moscow(cls, v, handler):
        if isinstance(v, str):
            v = datetime.fromisoformat(v)
        if isinstance(v, datetime) and v.tzinfo is None:
            v = v.replace(tzinfo=MOSCOW_TZ)
        return v


class SubmitHomeworkRequest(BaseModel):
    """Запрос на отправку решения"""
    task_id: int
    answers: Optional[List[str]] = None
    code: Optional[str] = None
    student_comment: Optional[str] = None
    file_url: Optional[str] = None
    file_name: Optional[str] = None


class AddCommentRequest(BaseModel):
    """Запрос на добавление комментария"""
    text: Optional[str] = None
    audio_url: Optional[str] = None


# === Преподаватель ===

@router.post("/", response_model=HomeworkSchema)
async def create_homework(
    request: CreateHomeworkRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Создать домашнее задание и назначить ученикам"""

    all_task_ids = list(request.task_ids)

    # Сохраняем кастомные задания как настоящие
    if request.custom_tasks:
        for ct in request.custom_tasks:
            new_task = Task(
                number=ct.get('number', 1),
                title=ct.get('title', 'Задание'),
                description=ct.get('description', ''),
                task_type=ct.get('task_type', 'short_answer'),
                difficulty=ct.get('difficulty', 'easy'),
                topic=ct.get('topic', ''),
                max_score=ct.get('max_score', 1),
                correct_answers=ct.get('correct_answers', []),
                is_code_task=ct.get('is_code_task', False),
                is_file_task=ct.get('is_file_task', False),
                is_case_sensitive=ct.get('is_case_sensitive'),
                is_order_important=ct.get('is_order_important'),
                test_cases=ct.get('test_cases'),
                images=ct.get('images'),
                attachments=ct.get('attachments'),
                answer_table_rows=ct.get('answer_table_rows'),
                hints=ct.get('hints'),
                author_id=current_user.id,
                is_public=False
            )
            db.add(new_task)
            await db.flush()
            all_task_ids.append(new_task.id)

    # Проверяем что все задания существуют
    for task_id in all_task_ids:
        result = await db.execute(select(Task).where(Task.id == task_id))
        if not result.scalar_one_or_none():
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Task {task_id} not found"
            )

    # Создаём домашку
    homework = Homework(
        teacher_id=current_user.id,
        title=request.title,
        description=request.description,
        task_ids=all_task_ids,
        deadline=request.deadline,
        is_active=True
    )
    db.add(homework)
    await db.flush()

    # IDOR-защита: назначать ДЗ можно только своим ученикам
    for student_id in request.student_ids:
        if not await is_student_of_teacher(db, current_user.id, student_id):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Ученик {student_id} не привязан к вашему аккаунту"
            )

    # Назначаем ученикам
    for student_id in request.student_ids:
        assignment = HomeworkAssignment(
            homework_id=homework.id,
            student_id=student_id,
            status="pending"
        )
        db.add(assignment)

    await db.commit()
    await db.refresh(homework)

    return homework


@router.get("/", response_model=List[HomeworkSchema])
async def get_my_homeworks(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Получить все домашки преподавателя"""
    result = await db.execute(
        select(Homework)
        .where(Homework.teacher_id == current_user.id)
        .order_by(Homework.created_at.desc())
    )
    return result.scalars().all()


@router.get("/assignments")
async def get_my_assignments(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Получить плоский список всех выдач ДЗ ученикам"""

    # Получаем домашки преподавателя
    hw_result = await db.execute(
        select(Homework)
        .where(Homework.teacher_id == current_user.id)
        .order_by(Homework.created_at.desc())
    )
    homeworks = {hw.id: hw for hw in hw_result.scalars().all()}

    if not homeworks:
        return []

    # Получаем все назначения
    assign_result = await db.execute(
        select(HomeworkAssignment)
        .where(HomeworkAssignment.homework_id.in_(homeworks.keys()))
        .order_by(HomeworkAssignment.assigned_at.desc())
    )
    assignments = assign_result.scalars().all()

    result = []
    for assignment in assignments:
        hw = homeworks[assignment.homework_id]

        # Получаем ученика
        student_result = await db.execute(
            select(User).where(User.id == assignment.student_id)
        )
        student = student_result.scalar_one_or_none()

        # Получаем решения
        subs_result = await db.execute(
            select(HomeworkSubmission)
            .where(HomeworkSubmission.assignment_id == assignment.id)
        )
        submissions = subs_result.scalars().all()

        # Считаем баллы
        total_score = sum(s.score or 0 for s in submissions)
        max_score = len(hw.task_ids or [])  # упрощённо
        submitted_count = len(submissions)
        correct_count = sum(1 for s in submissions if s.is_correct)

        effective_deadline = assignment.custom_deadline or hw.deadline
        
        result.append({
            "assignment_id": assignment.id,
            "homework_id": hw.id,
            "homework_title": hw.title,
            "homework_description": hw.description,
            "task_count": len(hw.task_ids or []),
            "deadline": _strip_tz(effective_deadline),
            "student": {
                "id": student.id,
                "full_name": student.full_name,
                "username": student.username,
            } if student else None,
            "status": assignment.status,
            "is_overdue": is_deadline_overdue(effective_deadline) if assignment.status != 'completed' else False,
            "assigned_at": _strip_tz(assignment.assigned_at),
            "completed_at": _strip_tz(assignment.completed_at),
            "submitted_count": submitted_count,
            "correct_count": correct_count,
            "total_score": total_score,
            "max_score": max_score,
        })

    return result


@router.get("/{homework_id}/submissions")
async def get_homework_submissions(
    homework_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Получить решения учеников по домашке"""

    # Проверяем что домашка принадлежит преподавателю
    result = await db.execute(
        select(Homework).where(
            and_(
                Homework.id == homework_id,
                Homework.teacher_id == current_user.id
            )
        )
    )
    homework = result.scalar_one_or_none()
    if not homework:
        raise HTTPException(status_code=404, detail="Homework not found")

    # Получаем назначения с решениями
    assignments_result = await db.execute(
        select(HomeworkAssignment)
        .where(HomeworkAssignment.homework_id == homework_id)
    )
    assignments = assignments_result.scalars().all()

    result_data = []
    for assignment in assignments:
        # Получаем решения ученика
        subs_result = await db.execute(
            select(HomeworkSubmission, Task)
            .join(Task, HomeworkSubmission.task_id == Task.id)
            .where(HomeworkSubmission.assignment_id == assignment.id)
        )
        submissions = subs_result.all()

        # Получаем ученика
        student_result = await db.execute(
            select(User).where(User.id == assignment.student_id)
        )
        student = student_result.scalar_one_or_none()

        # Формируем данные о решениях с комментариями
        submissions_list = []
        for sub, task in submissions:
            # Получаем комментарии к этому решению
            comments_result = await db.execute(
                select(Comment, User)
                .join(User, Comment.author_id == User.id)
                .where(Comment.homework_submission_id == sub.id)
            )
            comments = [
                {"author": author.full_name, "text": comment.text}
                for comment, author in comments_result.all()
            ]

            submissions_list.append({
                "id": sub.id,
                "task_id": task.id,
                "task_number": task.number,
                "task_title": task.title,
                "task_topic": task.topic,
                "task_description": task.description,
                "task_images": task.images or [],
                "task_attachments": task.attachments or [],
                "answers": sub.answers,
                "correct_answers": task.correct_answers,
                "code": sub.code,
                "student_comment": sub.student_comment,
                "file_url": sub.file_url,
                "file_name": sub.file_name,
                "score": sub.score,
                "is_correct": sub.is_correct,
                "pep8_passed": sub.pep8_passed,
                "submitted_at": _strip_tz(sub.submitted_at),
                "comments": comments,
            })

        result_data.append({
            "assignment_id": assignment.id,
            "student": {
                "id": student.id,
                "full_name": student.full_name,
                "username": student.username,
            } if student else None,
            "status": assignment.status,
            "assigned_at": _strip_tz(assignment.assigned_at),
            "submissions": submissions_list,
        })

    return result_data


@router.post("/{homework_id}/submissions/{submission_id}/comment", response_model=CommentSchema)
async def add_comment(
    homework_id: int,
    submission_id: int,
    request: AddCommentRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Добавить комментарий к решению"""

    # Проверяем что решение принадлежит домашке преподавателя
    result = await db.execute(
        select(HomeworkSubmission)
        .join(HomeworkAssignment, HomeworkSubmission.assignment_id == HomeworkAssignment.id)
        .join(Homework, HomeworkAssignment.homework_id == Homework.id)
        .where(
            and_(
                HomeworkSubmission.id == submission_id,
                Homework.id == homework_id,
                Homework.teacher_id == current_user.id
            )
        )
    )
    if not result.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Submission not found")

    comment = Comment(
        homework_submission_id=submission_id,
        author_id=current_user.id,
        text=request.text,
        audio_url=request.audio_url
    )
    db.add(comment)
    await db.commit()
    await db.refresh(comment)

    return comment


# === Ученик ===

@router.get("/my", response_model=List[HomeworkSchema])
async def get_my_assigned_homeworks(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Получить назначенные ученику домашки"""

    assignments_result = await db.execute(
        select(HomeworkAssignment)
        .where(HomeworkAssignment.student_id == current_user.id)
        .order_by(HomeworkAssignment.assigned_at.desc())
    )
    assignments = assignments_result.scalars().all()

    homework_ids = [a.homework_id for a in assignments]
    if not homework_ids:
        return []

    homeworks_result = await db.execute(
        select(Homework).where(Homework.id.in_(homework_ids))
    )
    return homeworks_result.scalars().all()


@router.get("/my/active")
async def get_my_active_homeworks(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Получить активные домашки ученика с прогрессом"""

    assignments_result = await db.execute(
        select(HomeworkAssignment, Homework)
        .join(Homework, HomeworkAssignment.homework_id == Homework.id)
        .where(
            and_(
                HomeworkAssignment.student_id == current_user.id,
                Homework.is_active == True
            )
        )
        .order_by(Homework.created_at.desc())
    )
    rows = assignments_result.all()

    result = []
    for assignment, homework in rows:
        # Получаем решения
        subs_result = await db.execute(
            select(HomeworkSubmission)
            .where(HomeworkSubmission.assignment_id == assignment.id)
        )
        submissions = subs_result.scalars().all()

        # Формируем данные о решениях с комментариями
        submissions_data = []
        all_comments = []
        for s in submissions:
            # Получаем комментарии к этому решению
            comments_result = await db.execute(
                select(Comment, User)
                .join(User, Comment.author_id == User.id)
                .where(Comment.homework_submission_id == s.id)
            )
            sub_comments = []
            for comment, author in comments_result.all():
                comment_data = {
                    "submission_id": s.id,
                    "task_id": s.task_id,
                    "author": author.full_name,
                    "text": comment.text,
                    "created_at": _strip_tz(comment.created_at),
                }
                sub_comments.append(comment_data)
                all_comments.append(comment_data)

            submissions_data.append({
                "id": s.id,
                "task_id": s.task_id,
                "answers": s.answers,
                "code": s.code,
                "student_comment": s.student_comment,
                "file_url": s.file_url,
                "file_name": s.file_name,
                "score": s.score,
                "is_correct": s.is_correct,
                "status": s.status,
                "comments": sub_comments,
            })

        # Дедлайн: индивидуальный приоритетнее общего
        effective_deadline = assignment.custom_deadline or homework.deadline
        
        result.append({
            "id": homework.id,
            "assignment_id": assignment.id,
            "title": homework.title,
            "description": homework.description,
            "task_ids": homework.task_ids,
            "deadline": _strip_tz(effective_deadline),
            "status": assignment.status,
            "is_overdue": is_deadline_overdue(effective_deadline) if assignment.status != 'completed' else False,
            "submitted_tasks": [s.task_id for s in submissions],
            "submissions": submissions_data,
            "comments": all_comments,
        })

    return result


@router.post("/my/{assignment_id}/submit", response_model=HomeworkSubmissionSchema)
async def submit_homework_task(
    assignment_id: int,
    request: SubmitHomeworkRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Отправить решение по задаче из домашки"""

    # Проверяем назначение
    result = await db.execute(
        select(HomeworkAssignment).where(
            and_(
                HomeworkAssignment.id == assignment_id,
                HomeworkAssignment.student_id == current_user.id
            )
        )
    )
    assignment = result.scalar_one_or_none()
    if not assignment:
        raise HTTPException(status_code=404, detail="Assignment not found")

    # Проверяем что task_id входит в домашку
    homework_result = await db.execute(
        select(Homework).where(Homework.id == assignment.homework_id)
    )
    homework = homework_result.scalar_one_or_none()
    if request.task_id not in homework.task_ids:
        raise HTTPException(status_code=400, detail="Task not in this homework")

    # Проверяем дедлайн домашки (индивидуальный дедлайн приоритетнее общего)
    effective_deadline = assignment.custom_deadline or homework.deadline
    if effective_deadline and is_deadline_overdue(effective_deadline):
        raise HTTPException(status_code=403, detail="Дедлайн домашнего задания истёк")

    # Проверяем нет ли уже решения
    existing_result = await db.execute(
        select(HomeworkSubmission).where(
            and_(
                HomeworkSubmission.assignment_id == assignment_id,
                HomeworkSubmission.task_id == request.task_id
            )
        )
    )
    existing = existing_result.scalar_one_or_none()

    # Получаем задание для проверки
    task_result = await db.execute(select(Task).where(Task.id == request.task_id))
    task = task_result.scalar_one_or_none()

    # Автоматическая проверка ответа
    is_correct = False
    score = 0
    if task and request.answers:
        scoring_rule = get_task_scoring_rule(task.number, task.answer_table_rows or 0, task.max_score)
        is_correct, percentage, correct_units, total_units = evaluate_answers(
            request.answers,
            task.correct_answers,
            task.is_case_sensitive,
            task.is_order_important,
            task.answer_table_rows or 0,
            scoring_rule,
        )
        # Частичные баллы: доля правильных единиц (строк / ячеек / ответов) от максимума
        score = round(correct_units / total_units * task.max_score) if total_units > 0 else 0

    # Определяем статус
    has_submission = request.answers or request.code
    submission_status = "checked" if has_submission else "pending"

    if existing:
        # Обновляем существующее решение
        existing.answers = request.answers
        existing.code = request.code
        existing.student_comment = request.student_comment
        existing.file_url = request.file_url or existing.file_url
        existing.file_name = request.file_name or existing.file_name
        existing.submitted_at = datetime.utcnow()
        existing.is_correct = is_correct
        existing.score = score
        existing.status = submission_status
        submission = existing
    else:
        # Создаём новое решение
        submission = HomeworkSubmission(
            assignment_id=assignment_id,
            task_id=request.task_id,
            student_id=current_user.id,
            answers=request.answers,
            code=request.code,
            student_comment=request.student_comment,
            file_url=request.file_url,
            file_name=request.file_name,
            is_correct=is_correct,
            score=score,
            status=submission_status
        )
        db.add(submission)

    # Проверяем все ли задачи решены
    all_subs_result = await db.execute(
        select(HomeworkSubmission)
        .where(HomeworkSubmission.assignment_id == assignment_id)
    )
    all_subs = all_subs_result.scalars().all()
    submitted_task_ids = {s.task_id for s in all_subs}

    if all(task_id in submitted_task_ids for task_id in homework.task_ids):
        assignment.status = "completed"
        assignment.completed_at = datetime.utcnow()
    else:
        assignment.status = "in_progress"

    await db.commit()
    await db.refresh(submission)

    return submission


@router.get("/my/{assignment_id}/comments")
async def get_my_comments(
    assignment_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Получить комментарии преподавателя к решениям ученика"""

    # Проверяем назначение
    result = await db.execute(
        select(HomeworkAssignment).where(
            and_(
                HomeworkAssignment.id == assignment_id,
                HomeworkAssignment.student_id == current_user.id
            )
        )
    )
    if not result.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Assignment not found")

    # Получаем все комментарии
    comments_result = await db.execute(
        select(Comment, User, HomeworkSubmission)
        .join(User, Comment.author_id == User.id)
        .join(HomeworkSubmission, Comment.homework_submission_id == HomeworkSubmission.id)
        .where(HomeworkSubmission.assignment_id == assignment_id)
        .order_by(Comment.created_at.desc())
    )

    return [
        {
            "id": comment.id,
            "author": author.full_name,
            "text": comment.text,
            "audio_url": comment.audio_url,
            "task_id": sub.task_id,
            "created_at": _strip_tz(comment.created_at),
        }
        for comment, author, sub in comments_result.all()
    ]


class ExtendDeadlineRequest(BaseModel):
    deadline: datetime

    @field_validator('deadline', mode='wrap')
    @classmethod
    def ensure_moscow(cls, v, handler):
        if isinstance(v, str):
            v = datetime.fromisoformat(v)
        if isinstance(v, datetime) and v.tzinfo is None:
            v = v.replace(tzinfo=MOSCOW_TZ)
        return v


@router.put("/{homework_id}/deadline")
async def extend_homework_deadline(
    homework_id: int,
    request: ExtendDeadlineRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Продлить дедлайн домашки для всех учеников"""
    result = await db.execute(
        select(Homework).where(
            and_(Homework.id == homework_id, Homework.teacher_id == current_user.id)
        )
    )
    hw = result.scalar_one_or_none()
    if not hw:
        raise HTTPException(status_code=404, detail="Homework not found")

    hw.deadline = request.deadline
    await db.commit()

    return {"deadline": _strip_tz(hw.deadline)}


@router.put("/{homework_id}/assignments/{assignment_id}/deadline")
async def extend_assignment_deadline(
    homework_id: int,
    assignment_id: int,
    request: ExtendDeadlineRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Продлить дедлайн для конкретного ученика"""
    # Проверяем что домашка принадлежит преподавателю
    hw_result = await db.execute(
        select(Homework).where(
            and_(Homework.id == homework_id, Homework.teacher_id == current_user.id)
        )
    )
    hw = hw_result.scalar_one_or_none()
    if not hw:
        raise HTTPException(status_code=404, detail="Homework not found")

    # Проверяем назначение
    assign_result = await db.execute(
        select(HomeworkAssignment).where(
            and_(
                HomeworkAssignment.id == assignment_id,
                HomeworkAssignment.homework_id == homework_id
            )
        )
    )
    assignment = assign_result.scalar_one_or_none()
    if not assignment:
        raise HTTPException(status_code=404, detail="Assignment not found")

    assignment.custom_deadline = request.deadline
    await db.commit()

    return {"deadline": _strip_tz(assignment.custom_deadline)}