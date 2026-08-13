"""
API для статистики
"""
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select, func, and_
from sqlalchemy.ext.asyncio import AsyncSession
from collections import defaultdict
from datetime import datetime, timedelta, timezone
import sys
import os

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '../../..'))

from ..db.database import get_db
from ..models.models import User, Submission, Attempt, Task, AccessCode, HomeworkAssignment, HomeworkSubmission, Homework
from ..core.auth import get_current_user, get_current_teacher
from ..core.ownership import is_student_of_teacher
from ..core.cache import cache_get, cache_set
from shared.models import StatisticsSchema

router = APIRouter()

MOSCOW_TZ = timezone(timedelta(hours=3))


def _strip_tz(dt: datetime) -> str:
    if dt is None:
        return None
    if dt.tzinfo is not None and dt.tzinfo != MOSCOW_TZ:
        dt = dt.astimezone(MOSCOW_TZ)
    return dt.strftime('%Y-%m-%dT%H:%M')


@router.get("/me", response_model=StatisticsSchema)
async def get_my_statistics(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Получить статистику текущего пользователя"""
    # Пробуем кеш
    cache_key = f"stats:user:{current_user.id}"
    cached = await cache_get(cache_key)
    if cached:
        return StatisticsSchema(**cached)

    result = await _get_user_statistics(current_user.id, db)

    # Сохраняем в кеш (30 сек)
    await cache_set(cache_key, result.model_dump(), ttl=30)
    return result


@router.get("/user/{user_id}", response_model=StatisticsSchema)
async def get_user_statistics(
    user_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Получить статистику ученика (только для преподавателя)"""

    # IDOR-защита: преподаватель видит статистику только своих учеников
    if not await is_student_of_teacher(db, current_user.id, user_id):
        raise HTTPException(status_code=403, detail="Доступ запрещён")

    return await _get_user_statistics(user_id, db)


async def _get_user_statistics(user_id: int, db: AsyncSession) -> StatisticsSchema:
    """Вспомогательная функция для получения статистики"""

    # Получаем все решения пользователя
    submissions_result = await db.execute(
        select(Submission, Task)
        .join(Task, Submission.task_id == Task.id)
        .where(Submission.user_id == user_id)
    )
    submissions_with_tasks = submissions_result.all()

    if not submissions_with_tasks:
        # Если нет решений, возвращаем пустую статистику
        return StatisticsSchema(
            user_id=user_id,
            total_tasks_solved=0,
            total_variants_completed=0,
            average_score=0.0,
            average_time_per_task=0.0,
            topics_stats={},
            tasks_stats={},
            recent_attempts=[],
            score_distribution={}
        )

    # Общая статистика
    total_tasks = len(submissions_with_tasks)
    total_score = sum(s.score for s, _ in submissions_with_tasks)
    total_time = sum(s.time_spent or 0 for s, _ in submissions_with_tasks)

    avg_score = total_score / total_tasks if total_tasks > 0 else 0.0
    avg_time = total_time / total_tasks if total_tasks > 0 else 0.0

    # Статистика по темам
    topics_stats = defaultdict(lambda: {"correct": 0, "total": 0, "scores": []})
    for submission, task in submissions_with_tasks:
        topic = task.topic
        topics_stats[topic]["total"] += 1
        topics_stats[topic]["scores"].append(submission.score)
        if submission.is_correct:
            topics_stats[topic]["correct"] += 1

    # Конвертируем в финальный формат
    topics_final = {}
    for topic, data in topics_stats.items():
        topics_final[topic] = {
            "correct": data["correct"],
            "total": data["total"],
            "avg_score": sum(data["scores"]) / len(data["scores"]) if data["scores"] else 0.0
        }

    # Статистика по номерам заданий
    tasks_stats = defaultdict(lambda: {"correct": 0, "total": 0, "scores": []})
    for submission, task in submissions_with_tasks:
        number = task.number
        tasks_stats[number]["total"] += 1
        tasks_stats[number]["scores"].append(submission.score)
        if submission.is_correct:
            tasks_stats[number]["correct"] += 1

    tasks_final = {}
    for number, data in tasks_stats.items():
        tasks_final[number] = {
            "correct": data["correct"],
            "total": data["total"],
            "avg_score": sum(data["scores"]) / len(data["scores"]) if data["scores"] else 0.0
        }

    # Завершённые варианты
    completed_variants_result = await db.execute(
        select(func.count(Attempt.id))
        .where(
            and_(
                Attempt.user_id == user_id,
                Attempt.is_completed == True
            )
        )
    )
    total_variants = completed_variants_result.scalar() or 0

    # Последние попытки
    recent_attempts_result = await db.execute(
        select(Attempt)
        .where(
            and_(
                Attempt.user_id == user_id,
                Attempt.is_completed == True
            )
        )
        .order_by(Attempt.completed_at.desc())
        .limit(10)
    )
    recent_attempts = recent_attempts_result.scalars().all()

    recent_attempts_data = [
        {
            "attempt_id": attempt.id,
            "variant_id": attempt.variant_id,
            "primary_score": attempt.total_score,
            "secondary_score": attempt.secondary_score,
            "completed_at": _strip_tz(attempt.completed_at),
            "time_spent": attempt.total_time_seconds
        }
        for attempt in recent_attempts
    ]

    # Распределение баллов
    score_distribution = defaultdict(int)
    for attempt in recent_attempts:
        score_distribution[str(attempt.total_score)] += 1

    # Средний балл за последние 3 пробника (вторичные)
    SCORE_CONVERSION = {
        0:0,1:7,2:14,3:20,4:27,5:34,6:40,7:43,8:46,9:48,10:51,
        11:54,12:56,13:59,14:62,15:64,16:67,17:70,18:72,19:75,20:78,
        21:80,22:83,23:85,24:88,25:90,26:93,27:95,28:98,29:100
    }
    last_3_secondary = [
        SCORE_CONVERSION.get(a.total_score, 0) for a in recent_attempts[:3]
    ]
    variant_average = sum(last_3_secondary) / len(last_3_secondary) if last_3_secondary else 0.0

    # Прогресс по домашкам (набрано баллов / всех возможных)
    hw_result = await db.execute(
        select(HomeworkAssignment, Homework)
        .join(Homework, HomeworkAssignment.homework_id == Homework.id)
        .where(HomeworkAssignment.student_id == user_id)
    )
    hw_data = hw_result.all()

    total_hw_score = 0
    total_hw_max = 0
    for assignment, homework in hw_data:
        # Подсчитываем максимум по заданиям
        task_count = len(homework.task_ids) if homework.task_ids else 0
        total_hw_max += task_count
        # Подсчитываем набранные баллы
        subs_result = await db.execute(
            select(HomeworkSubmission)
            .where(HomeworkSubmission.assignment_id == assignment.id)
        )
        subs = subs_result.scalars().all()
        total_hw_score += sum(s.score or 0 for s in subs)

    homework_progress = total_hw_score / total_hw_max if total_hw_max > 0 else 0.0

    return StatisticsSchema(
        user_id=user_id,
        total_tasks_solved=total_tasks,
        total_variants_completed=total_variants,
        average_score=avg_score,
        average_time_per_task=avg_time,
        variant_average=variant_average,
        homework_progress=homework_progress,
        topics_stats=topics_final,
        tasks_stats=tasks_final,
        recent_attempts=recent_attempts_data,
        score_distribution=dict(score_distribution)
    )


@router.get("/teacher/dashboard")
async def get_teacher_dashboard(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Получить панель управления преподавателя со статистикой учеников"""

    # Только ученики, привязанные к этому преподавателю через коды доступа
    students_result = await db.execute(
        select(User).where(
            and_(
                User.role == 'STUDENT',
                User.id.in_(
                    select(AccessCode.user_id)
                    .where(
                        and_(
                            AccessCode.created_by == current_user.id,
                            AccessCode.user_id.isnot(None)
                        )
                    )
                )
            )
        )
    )
    students = students_result.scalars().all()

    # Статистика по каждому ученику
    students_stats = []
    for student in students:
        # Количество решений
        submissions_result = await db.execute(
            select(func.count(Submission.id))
            .where(Submission.user_id == student.id)
        )
        total_submissions = submissions_result.scalar() or 0

        # Количество правильных
        correct_result = await db.execute(
            select(func.count(Submission.id))
            .where(
                and_(
                    Submission.user_id == student.id,
                    Submission.is_correct == True
                )
            )
        )
        correct_submissions = correct_result.scalar() or 0

        # Количество попыток
        attempts_result = await db.execute(
            select(func.count(Attempt.id))
            .where(
                and_(
                    Attempt.user_id == student.id,
                    Attempt.is_completed == True
                )
            )
        )
        completed_attempts = attempts_result.scalar() or 0

        # Выданные варианты (назначенные преподавателем)
        assigned_result = await db.execute(
            select(func.count(Attempt.id))
            .where(
                and_(
                    Attempt.user_id == student.id,
                    Attempt.assigned_by.isnot(None)
                )
            )
        )
        assigned_variants = assigned_result.scalar() or 0

        # Средний балл
        avg_result = await db.execute(
            select(func.avg(Submission.score))
            .where(Submission.user_id == student.id)
        )
        avg_score = avg_result.scalar() or 0.0

        # Домашки ученика
        hw_assignments_result = await db.execute(
            select(func.count(HomeworkAssignment.id))
            .where(
                and_(
                    HomeworkAssignment.student_id == student.id,
                    HomeworkAssignment.status == 'completed'
                )
            )
        )
        completed_homeworks = hw_assignments_result.scalar() or 0

        hw_total_result = await db.execute(
            select(func.count(HomeworkAssignment.id))
            .where(HomeworkAssignment.student_id == student.id)
        )
        total_homeworks = hw_total_result.scalar() or 0

        # Баллы за домашки
        hw_score_result = await db.execute(
            select(func.sum(HomeworkSubmission.score))
            .join(HomeworkAssignment, HomeworkSubmission.assignment_id == HomeworkAssignment.id)
            .where(HomeworkAssignment.student_id == student.id)
        )
        hw_total_score = hw_score_result.scalar() or 0

        # Средний балл за последние 3 пробника (вторичные)
        SCORE_CONVERSION = {
            0:0,1:7,2:14,3:20,4:27,5:34,6:40,7:43,8:46,9:48,10:51,
            11:54,12:56,13:59,14:62,15:64,16:67,17:70,18:72,19:75,20:78,
            21:80,22:83,23:85,24:88,25:90,26:93,27:95,28:98,29:100
        }
        last_3_result = await db.execute(
            select(Attempt.total_score)
            .where(Attempt.user_id == student.id, Attempt.is_completed == True)
            .order_by(Attempt.completed_at.desc())
            .limit(3)
        )
        last_3_primary = [row[0] for row in last_3_result.all()]
        last_3_secondary = [SCORE_CONVERSION.get(p, 0) for p in last_3_primary]
        variant_average = sum(last_3_secondary) / len(last_3_secondary) if last_3_secondary else 0.0

        # Прогресс по домашкам (набрано баллов / всех возможных)
        hw_result = await db.execute(
            select(HomeworkAssignment, Homework)
            .join(Homework, HomeworkAssignment.homework_id == Homework.id)
            .where(HomeworkAssignment.student_id == student.id)
        )
        hw_data = hw_result.all()

        hw_earned = 0
        hw_max = 0
        for assignment, homework in hw_data:
            task_count = len(homework.task_ids) if homework.task_ids else 0
            hw_max += task_count
            subs_result = await db.execute(
                select(HomeworkSubmission)
                .where(HomeworkSubmission.assignment_id == assignment.id)
            )
            subs = subs_result.scalars().all()
            hw_earned += sum(s.score or 0 for s in subs)

        homework_progress = hw_earned / hw_max if hw_max > 0 else 0.0

        # Код доступа ученика (активный, самый свежий)
        code_result = await db.execute(
            select(AccessCode.code)
            .where(
                and_(
                    AccessCode.user_id == student.id,
                    AccessCode.created_by == current_user.id,
                    AccessCode.is_active == True
                )
            )
            .order_by(AccessCode.created_at.desc())
            .limit(1)
        )
        access_code = code_result.scalar_one_or_none()

        students_stats.append({
            "id": student.id,
            "full_name": student.full_name,
            "username": student.username,
            "email": student.email,
            "last_active": _strip_tz(student.last_active),
            "created_at": _strip_tz(student.created_at),
            "access_code": access_code,
            # Самостоятельные решения (из банка заданий)
            "total_submissions": total_submissions,
            "correct_submissions": correct_submissions,
            "accuracy": (correct_submissions / total_submissions * 100) if total_submissions > 0 else 0.0,
            # Варианты
            "completed_attempts": completed_attempts,
            "assigned_variants": assigned_variants,
            "average_score": round(float(avg_score), 1),
            "variant_average": round(variant_average, 1),
            # Домашки
            "completed_homeworks": completed_homeworks,
            "total_homeworks": total_homeworks,
            "hw_total_score": hw_total_score,
            "homework_progress": round(homework_progress * 100, 1),
            # Удаление
            "is_marked_for_deletion": student.is_marked_for_deletion or False,
            "deletion_date": _strip_tz(student.deletion_date),
        })

    # Общая статистика
    total_students = len(students)

    # Коды доступа
    codes_result = await db.execute(
        select(func.count(AccessCode.id))
        .where(AccessCode.created_by == current_user.id)
    )
    total_codes = codes_result.scalar() or 0

    used_codes_result = await db.execute(
        select(func.count(AccessCode.id))
        .where(
            and_(
                AccessCode.created_by == current_user.id,
                AccessCode.is_used == True
            )
        )
    )
    used_codes = used_codes_result.scalar() or 0

    # Активные ученики преподавателя (за последние 7 дней)
    week_ago = datetime.utcnow() - timedelta(days=7)
    student_ids = [s.id for s in students]
    if student_ids:
        active_result = await db.execute(
            select(func.count(func.distinct(Submission.user_id)))
            .where(
                and_(
                    Submission.submitted_at >= week_ago,
                    Submission.user_id.in_(student_ids)
                )
            )
        )
        active_students_week = active_result.scalar() or 0
    else:
        active_students_week = 0

    # Задания в базе
    tasks_result = await db.execute(select(func.count(Task.id)))
    total_tasks = tasks_result.scalar() or 0

    return {
        "summary": {
            "total_students": total_students,
            "active_students_week": active_students_week,
            "total_codes": total_codes,
            "used_codes": used_codes,
            "total_tasks": total_tasks,
        },
        "students": sorted(
            students_stats,
            # Стабильный порядок: по дате регистрации (новые справа);
            # «на удаление» — всегда в конце.
            key=lambda s: (s["is_marked_for_deletion"] or False, s["created_at"] or ""),
        ),
    }


@router.put("/teacher/students/{student_id}")
async def update_student_name(
    student_id: int,
    body: dict,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Изменить имя ученика (только своего)"""
    code_result = await db.execute(
        select(AccessCode).where(
            and_(
                AccessCode.created_by == current_user.id,
                AccessCode.user_id == student_id
            )
        )
    )
    if not code_result.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Ученик не найден")

    student = await db.get(User, student_id)
    if not student:
        raise HTTPException(status_code=404, detail="Ученик не найден")

    new_name = body.get("full_name", "").strip()
    if not new_name:
        raise HTTPException(status_code=400, detail="Имя не может быть пустым")

    student.full_name = new_name
    await db.commit()
    return {"success": True, "full_name": student.full_name}


@router.delete("/teacher/students/{student_id}")
async def delete_student(
    student_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Пометить ученика на удаление (через 30 дней)"""

    # Проверяем что ученик привязан к этому преподавателю
    code_result = await db.execute(
        select(AccessCode).where(
            and_(
                AccessCode.created_by == current_user.id,
                AccessCode.user_id == student_id
            )
        )
    )
    if not code_result.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Ученик не найден")

    student = await db.get(User, student_id)
    if not student:
        raise HTTPException(status_code=404, detail="Ученик не найден")

    if student.is_marked_for_deletion:
        # Уже помечен — удаляем сразу
        return await _hard_delete_student(student_id, db)

    # Помечаем на удаление через 30 дней
    from datetime import timedelta
    student.is_marked_for_deletion = True
    student.deletion_date = datetime.utcnow() + timedelta(days=30)
    await db.commit()

    return {
        "success": True,
        "marked": True,
        "message": f"Ученик {student.full_name} будет удалён через 30 дней",
        "deletion_date": _strip_tz(student.deletion_date),
    }


@router.post("/teacher/students/{student_id}/restore")
async def restore_student(
    student_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Восстановить ученика"""

    code_result = await db.execute(
        select(AccessCode).where(
            and_(
                AccessCode.created_by == current_user.id,
                AccessCode.user_id == student_id
            )
        )
    )
    if not code_result.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Ученик не найден")

    student = await db.get(User, student_id)
    if not student:
        raise HTTPException(status_code=404, detail="Ученик не найден")

    student.is_marked_for_deletion = False
    student.deletion_date = None
    await db.commit()

    return {"success": True, "message": f"Ученик {student.full_name} восстановлен"}


async def _hard_delete_student(student_id: int, db):
    """Фактическое удаление ученика со всеми данными"""

    # 1. Отвязываем коды доступа
    codes = await db.execute(
        select(AccessCode).where(AccessCode.user_id == student_id)
    )
    for code in codes.scalars().all():
        code.user_id = None
        code.is_used = False

    # 2. Удаляем попытки и сабмишены
    attempts = await db.execute(
        select(Attempt).where(Attempt.user_id == student_id)
    )
    for attempt in attempts.scalars().all():
        subs = await db.execute(
            select(Submission).where(Submission.attempt_id == attempt.id)
        )
        for sub in subs.scalars().all():
            await db.delete(sub)
        await db.delete(attempt)

    # 3. Удаляем оставшиеся сабмишены
    orphan_subs = await db.execute(
        select(Submission).where(Submission.user_id == student_id)
    )
    for sub in orphan_subs.scalars().all():
        await db.delete(sub)

    # 4. Удаляем домашние назначения и сабмишены
    hw_assignments = await db.execute(
        select(HomeworkAssignment).where(HomeworkAssignment.student_id == student_id)
    )
    for hw_a in hw_assignments.scalars().all():
        hw_subs = await db.execute(
            select(HomeworkSubmission).where(HomeworkSubmission.assignment_id == hw_a.id)
        )
        for hw_sub in hw_subs.scalars().all():
            await db.delete(hw_sub)
        await db.delete(hw_a)

    # 5. Удаляем шаблоны заметок
    from ..models.models import StudentNote, StudentGeneralNote
    notes = await db.execute(
        select(StudentNote).where(StudentNote.user_id == student_id)
    )
    for note in notes.scalars().all():
        await db.delete(note)

    gen_notes = await db.execute(
        select(StudentGeneralNote).where(StudentGeneralNote.user_id == student_id)
    )
    for note in gen_notes.scalars().all():
        await db.delete(note)

    # 6. Удаляем ученика
    student = await db.get(User, student_id)
    name = student.full_name if student else "Unknown"
    if student:
        await db.delete(student)
    await db.commit()

    return {"success": True, "message": f"Ученик {name} удалён"}
