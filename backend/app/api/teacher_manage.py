"""
API для управления заданиями преподавателем
"""
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select, and_, or_
from sqlalchemy.orm import selectinload
from sqlalchemy.ext.asyncio import AsyncSession
from pydantic import BaseModel
from datetime import datetime, timezone, timedelta

from ..db.database import get_db
from ..models.models import Task, User, Homework, Variant, VariantTask, LessonPreset
from ..core.auth import get_current_teacher
from ..core.config import settings
from .lessons import _path_referenced_elsewhere
from pathlib import Path
import sys
import os

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '../../..'))
from shared.models import TaskSchema, TaskType, TaskDifficulty
from shared.constants import default_topic_for_task_number


def _with_default_topics(items: List[dict]) -> List[dict]:
    """Подставить стандартную тему по номеру задания, если topic пуст."""
    for item in items:
        if not (item.get('topic') or '').strip():
            item['topic'] = default_topic_for_task_number(item.get('number') or 0)
    return items

router = APIRouter()

MOSCOW_TZ = timezone(timedelta(hours=3))


def _strip_tz(dt: datetime) -> str:
    if dt is None:
        return None
    if dt.tzinfo is not None and dt.tzinfo != MOSCOW_TZ:
        dt = dt.astimezone(MOSCOW_TZ)
    return dt.strftime('%Y-%m-%dT%H:%M')


class TaskCreateRequest(BaseModel):
    """Запрос на создание задания"""
    number: int
    title: str
    description: str
    task_type: TaskType
    difficulty: TaskDifficulty
    topic: str
    max_score: int = 1
    correct_answers: List[str]
    is_case_sensitive: bool = False
    is_order_important: bool = True
    is_code_task: bool = False
    is_file_task: bool = False
    test_cases: Optional[List[dict]] = None
    images: Optional[List[str]] = None
    attachments: Optional[List[dict]] = None
    hints: Optional[List[str]] = None
    parent_id: Optional[int] = None
    sub_index: Optional[int] = None
    answer_table_rows: Optional[int] = None


class TaskUpdateRequest(BaseModel):
    """Запрос на обновление задания"""
    number: Optional[int] = None
    title: Optional[str] = None
    description: Optional[str] = None
    task_type: Optional[TaskType] = None
    difficulty: Optional[TaskDifficulty] = None
    topic: Optional[str] = None
    max_score: Optional[int] = None
    correct_answers: Optional[List[str]] = None
    is_case_sensitive: Optional[bool] = None
    is_order_important: Optional[bool] = None
    is_code_task: Optional[bool] = None
    is_file_task: Optional[bool] = None
    test_cases: Optional[List[dict]] = None
    images: Optional[List[str]] = None
    attachments: Optional[List[dict]] = None
    parent_id: Optional[int] = None
    sub_index: Optional[int] = None
    answer_table_rows: Optional[int] = None
    hints: Optional[List[str]] = None


class InlineTaskData(BaseModel):
    """Задание, добавленное напрямую (не из каталога)"""
    number: int
    title: str
    description: str
    task_type: str = "short_answer"
    difficulty: str = "easy"
    topic: str = ""
    max_score: int = 1
    correct_answers: List[str] = []
    is_code_task: bool = False
    is_file_task: bool = False
    is_case_sensitive: Optional[bool] = None
    is_order_important: Optional[bool] = None
    test_cases: Optional[List[dict]] = None
    images: Optional[List[str]] = None
    attachments: Optional[List[dict]] = None
    answer_table_rows: Optional[int] = None
    hints: Optional[List[str]] = None


def _task_from_inline(td: InlineTaskData, author_id: int, is_public: bool = False) -> Task:
    """Создать объект Task из InlineTaskData со всеми поддерживаемыми полями."""
    return Task(
        number=td.number,
        title=td.title,
        description=td.description,
        task_type=td.task_type,
        difficulty=td.difficulty,
        topic=td.topic or default_topic_for_task_number(td.number),
        max_score=td.max_score,
        correct_answers=td.correct_answers,
        is_code_task=td.is_code_task,
        is_file_task=td.is_file_task,
        is_case_sensitive=td.is_case_sensitive,
        is_order_important=td.is_order_important,
        test_cases=td.test_cases,
        images=td.images,
        attachments=td.attachments,
        answer_table_rows=td.answer_table_rows,
        hints=td.hints,
        author_id=author_id,
        is_public=is_public
    )


class HomeworkPresetRequest(BaseModel):
    """Запрос на создание/обновление пресета домашки"""
    name: str
    description: Optional[str] = None
    task_ids: List[int] = []
    custom_tasks: Optional[List[InlineTaskData]] = None
    task_order: Optional[List[int]] = None  # Единый порядок: положительные=каталог, отрицательные=индекс custom_tasks
    is_private: Optional[bool] = None  # None — по умолчанию приватный (True)
    deadline: Optional[datetime] = None


class AssignHomeworkRequest(BaseModel):
    """Запрос на назначение домашки ученику"""
    student_ids: List[int]
    title: Optional[str] = None
    description: Optional[str] = None
    task_ids: Optional[List[int]] = None
    custom_tasks: Optional[List[InlineTaskData]] = None
    deadline: Optional[datetime] = None
    # Переопределение для конкретного ученика
    student_overrides: Optional[dict] = None  # {student_id: {task_ids: [...], deadline: ...}}


class VariantPresetRequest(BaseModel):
    """Запрос на создание/обновление пресета варианта"""
    name: str
    description: Optional[str] = None
    task_ids: List[int] = []
    custom_tasks: Optional[List[InlineTaskData]] = None
    task_order: Optional[List[int]] = None  # Единый порядок: положительные=каталог, отрицательные=индекс custom_tasks
    is_private: Optional[bool] = None  # None — по умолчанию публичный (False)
    tasks: Optional[List[InlineTaskData]] = None  # Задания для автосоздания в каталоге


class LessonPresetRequest(BaseModel):
    """Запрос на создание/обновление пресета занятия"""
    name: str
    description: Optional[str] = None
    files: Optional[List[dict]] = None  # [{filename, path}] — файлы пресета
    is_private: Optional[bool] = None  # True — виден только создателю (как у домашек)


class ImportHomeworkRequest(BaseModel):
    """Запрос на импорт домашки с автосозданием заданий"""
    name: str
    description: Optional[str] = None
    task_ids: List[int] = []
    custom_tasks: Optional[List[InlineTaskData]] = None
    task_order: Optional[List[int]] = None
    tasks: Optional[List[InlineTaskData]] = None  # Задания для автосоздания в каталоге
    is_private: Optional[bool] = None  # None — по умолчанию приватный (True)
    deadline: Optional[datetime] = None


# === Управление заданиями ===

@router.get("/tasks/", response_model=List[TaskSchema])
async def get_all_tasks(
    skip: int = 0,
    limit: int = 100,
    number: Optional[int] = None,
    topic: Optional[str] = None,
    search: Optional[str] = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Получить все задания (для преподавателя) — исключая кастомные задания из домашек"""
    query = select(Task).options(selectinload(Task.children)).where(Task.is_public == True)

    if number:
        # Для номеров 19-21 — возвращаем все три (объединённая группа)
        number_filter = [number]
        if number == 19 or number == 20 or number == 21:
            number_filter = [19, 20, 21]
        query = query.where(Task.number.in_(number_filter))
    if topic:
        query = query.where(Task.topic == topic)
    if search:
        query = query.where(
            or_(
                Task.title.ilike(f"%{search}%"),
                Task.description.ilike(f"%{search}%")
            )
        )

    # По умолчанию — только корневые задания
    query = query.where(Task.parent_id.is_(None))

    query = query.offset(skip).limit(limit).order_by(Task.number, Task.id)
    result = await db.execute(query)
    tasks = result.scalars().all()
    return [TaskSchema.model_validate(t) for t in tasks]


@router.post("/tasks/", response_model=TaskSchema, status_code=status.HTTP_201_CREATED)
async def create_task(
    request: TaskCreateRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Создать задание"""
    task = Task(
        number=request.number,
        title=request.title,
        description=request.description,
        task_type=request.task_type,
        difficulty=request.difficulty,
        topic=request.topic,
        max_score=request.max_score,
        correct_answers=request.correct_answers,
        is_case_sensitive=request.is_case_sensitive,
        is_order_important=request.is_order_important,
        is_code_task=request.is_code_task,
        is_file_task=request.is_file_task,
        test_cases=request.test_cases,
        images=request.images,
        attachments=request.attachments,
        hints=request.hints,
        parent_id=request.parent_id,
        sub_index=request.sub_index,
        answer_table_rows=request.answer_table_rows,
        author_id=current_user.id,
        is_public=True
    )
    db.add(task)
    await db.commit()
    await db.refresh(task)
    return TaskSchema.model_validate(task)


@router.post("/tasks/bulk", status_code=status.HTTP_201_CREATED)
async def create_tasks_bulk(
    tasks: List[TaskCreateRequest],
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Создать задания пачкой (из JSON)"""
    if len(tasks) > 500:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Слишком много заданий в одном запросе (максимум 500)"
        )

    created = []
    for t in tasks:
        task = Task(
            number=t.number,
            title=t.title,
            description=t.description,
            task_type=t.task_type,
            difficulty=t.difficulty,
            topic=t.topic or default_topic_for_task_number(t.number),
            max_score=t.max_score,
            correct_answers=t.correct_answers,
            is_case_sensitive=t.is_case_sensitive,
            is_order_important=t.is_order_important,
            is_code_task=t.is_code_task,
            is_file_task=t.is_file_task,
            test_cases=t.test_cases,
            images=t.images,
            attachments=t.attachments,
            hints=t.hints,
            parent_id=t.parent_id,
            sub_index=t.sub_index,
            answer_table_rows=t.answer_table_rows,
            author_id=current_user.id,
            is_public=True
        )
        db.add(task)
        created.append(task)

    await db.commit()
    for task in created:
        await db.refresh(task)

    return {"created": len(created), "ids": [t.id for t in created]}


@router.put("/tasks/{task_id}", response_model=TaskSchema)
async def update_task(
    task_id: int,
    request: TaskUpdateRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Обновить задание"""
    result = await db.execute(select(Task).where(Task.id == task_id))
    task = result.scalar_one_or_none()

    if not task:
        raise HTTPException(status_code=404, detail="Task not found")

    # IDOR-защита: редактировать может только автор задания или root
    if task.author_id != current_user.id and not current_user.is_root_teacher:
        raise HTTPException(status_code=403, detail="Можно редактировать только свои задания")

    update_data = request.model_dump(exclude_unset=True)
    for key, value in update_data.items():
        setattr(task, key, value)

    task.updated_at = datetime.utcnow()
    await db.commit()
    await db.refresh(task)
    return TaskSchema.model_validate(task)


@router.delete("/tasks/{task_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_task(
    task_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Удалить задание"""
    result = await db.execute(select(Task).where(Task.id == task_id))
    task = result.scalar_one_or_none()

    if not task:
        raise HTTPException(status_code=404, detail="Task not found")

    # IDOR-защита: удалять может только автор задания или root
    if task.author_id != current_user.id and not current_user.is_root_teacher:
        raise HTTPException(status_code=403, detail="Можно удалять только свои задания")

    await db.delete(task)
    await db.commit()


# === Пресеты домашних заданий ===

@router.get("/homework-presets/")
async def get_homework_presets(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Получить все доступные пресеты домашек: все публичные + свои приватные"""
    query = select(Homework).options(selectinload(Homework.teacher), selectinload(Homework.updated_by_user)).where(
        and_(
            Homework.is_preset == True,
            Homework.is_active == True,
            # Публичные от всех ИЛИ приватные от текущего преподавателя
            ((Homework.is_private == False) | (Homework.teacher_id == current_user.id))
        )
    ).order_by(Homework.created_at.desc())

    result = await db.execute(query)
    presets = result.scalars().all()

    return [
        {
            "id": p.id,
            "name": p.preset_name or p.title,
            "description": p.description,
            "task_ids": p.task_ids or [],
            "task_order": p.task_order,
            "custom_tasks": p.custom_tasks or [],
            "is_private": p.is_private if p.is_private is not None else True,
            "teacher_id": p.teacher_id,
            "is_owner": p.teacher_id == current_user.id,
            "teacher_name": p.teacher.full_name if p.teacher else None,
            "updated_by_name": p.updated_by_user.full_name if p.updated_by_user else (p.teacher.full_name if p.teacher else None),
            "deadline": _strip_tz(p.deadline),
            "created_at": _strip_tz(p.created_at),
            "updated_at": _strip_tz(p.updated_at),
        }
        for p in presets
    ]


@router.post("/homework-presets/")
async def create_homework_preset(
    request: HomeworkPresetRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Создать пресет домашнего задания"""

    custom_data = _with_default_topics([t.model_dump() for t in request.custom_tasks]) if request.custom_tasks else None

    # Если task_order не указан, а есть только custom_tasks (без каталога) —
    # автогенерируем порядок: отрицательные индексы = -(i+1) для custom_tasks
    if not request.task_order and custom_data:
        auto_order = [-(i + 1) for i in range(len(custom_data))]
        if request.task_ids:
            auto_order = list(request.task_ids) + auto_order
    else:
        auto_order = request.task_order

    preset = Homework(
        teacher_id=current_user.id,
        title=request.name,
        description=request.description,
        task_ids=request.task_ids,
        custom_tasks=custom_data,
        task_order=auto_order,
        deadline=request.deadline,
        is_active=True,
        is_preset=True,
        is_private=request.is_private if request.is_private is not None else True,
        preset_name=request.name,
        updated_by=current_user.id
    )
    db.add(preset)
    await db.commit()
    await db.refresh(preset)

    return {
        "id": preset.id,
        "name": preset.preset_name,
        "description": preset.description,
        "task_ids": preset.task_ids or [],
        "custom_tasks": preset.custom_tasks or [],
        "is_private": preset.is_private if preset.is_private is not None else True,
        "updated_by_name": current_user.full_name,
        "created_at": _strip_tz(preset.created_at),
        "updated_at": _strip_tz(preset.updated_at),
    }


@router.put("/homework-presets/{preset_id}")
async def update_homework_preset(
    preset_id: int,
    request: HomeworkPresetRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Обновить пресет домашнего задания"""
    result = await db.execute(
        select(Homework).where(
            and_(
                Homework.id == preset_id,
                Homework.is_preset == True,
            )
        )
    )
    preset = result.scalar_one_or_none()

    if not preset:
        raise HTTPException(status_code=404, detail="Preset not found")

    is_owner = preset.teacher_id == current_user.id
    # Приватный пресет может редактировать только владелец; публичный — любой преподаватель
    if preset.is_private and not is_owner:
        raise HTTPException(status_code=404, detail="Preset not found")
    # Публичный пресет нельзя сделать приватным (созданные публичными — остаются публичными)
    if not preset.is_private and request.is_private is True:
        raise HTTPException(status_code=400, detail="Публичный пресет нельзя сделать приватным")

    preset.title = request.name
    preset.preset_name = request.name
    preset.description = request.description
    preset.task_ids = request.task_ids
    preset.custom_tasks = _with_default_topics([t.model_dump() for t in request.custom_tasks]) if request.custom_tasks else None
    # Автогенерация порядка, если не указан и есть только custom_tasks
    if not request.task_order and preset.custom_tasks:
        auto_order = [-(i + 1) for i in range(len(preset.custom_tasks))]
        if request.task_ids:
            auto_order = list(request.task_ids) + auto_order
        preset.task_order = auto_order
    else:
        preset.task_order = request.task_order
    if request.is_private is not None:
        preset.is_private = request.is_private
    preset.deadline = request.deadline
    preset.updated_by = current_user.id
    preset.updated_at = datetime.utcnow()

    await db.commit()
    await db.refresh(preset)

    return {
        "id": preset.id,
        "name": preset.preset_name,
        "description": preset.description,
        "task_ids": preset.task_ids or [],
        "task_order": preset.task_order,
        "custom_tasks": preset.custom_tasks or [],
        "is_private": preset.is_private or False,
        "updated_by_name": current_user.full_name,
        "updated_at": _strip_tz(preset.updated_at),
    }


@router.delete("/homework-presets/{preset_id}")
async def delete_homework_preset(
    preset_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Удалить пресет домашнего задания"""
    result = await db.execute(
        select(Homework).where(
            and_(
                Homework.id == preset_id,
                Homework.is_preset == True,
                Homework.teacher_id == current_user.id,  # только владелец может удалить
            )
        )
    )
    preset = result.scalar_one_or_none()

    if not preset:
        raise HTTPException(status_code=404, detail="Preset not found")

    preset.is_active = False
    await db.commit()


# === Пресеты вариантов ===

@router.get("/variant-presets/")
async def get_variant_presets(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Получить все доступные пресеты вариантов: все публичные + свои приватные"""
    query = select(Variant).options(selectinload(Variant.updated_by_user), selectinload(Variant.teacher)).where(
        and_(
            Variant.is_preset == True,
            Variant.is_active == True,
            # Публичные от всех ИЛИ приватные от текущего преподавателя
            ((Variant.is_private == False) | (Variant.teacher_id == current_user.id))
        )
    ).order_by(Variant.created_at.desc())

    result = await db.execute(query)
    presets = result.scalars().all()

    data = []
    for p in presets:
        # Получаем task_ids из variant_tasks
        vt_result = await db.execute(
            select(VariantTask.task_id)
            .where(VariantTask.variant_id == p.id)
            .order_by(VariantTask.order)
        )
        task_ids = [row[0] for row in vt_result.all()]

        # Получаем кастомные задания (is_public=False, author_id=teacher)
        custom_tasks_data = []
        custom_task_ids = []
        if task_ids:
            ct_result = await db.execute(
                select(Task).where(Task.id.in_(task_ids), Task.is_public == False, Task.author_id == current_user.id)
            )
            ct_tasks = ct_result.scalars().all()
            custom_task_ids = [t.id for t in ct_tasks]
            for t in ct_tasks:
                custom_tasks_data.append({
                    "number": t.number,
                    "title": t.title,
                    "description": t.description,
                    "task_type": t.task_type,
                    "difficulty": t.difficulty,
                    "topic": t.topic,
                    "max_score": t.max_score,
                    "correct_answers": t.correct_answers or [],
                    "is_code_task": t.is_code_task,
                    "is_file_task": t.is_file_task,
                })

        data.append({
            "id": p.id,
            "name": p.preset_name or p.title,
            "description": p.description,
            "is_private": p.is_private if p.is_private is not None else False,
            "is_owner": p.teacher_id == current_user.id,
            "teacher_name": p.teacher.full_name if p.teacher else None,
            "task_ids": task_ids,
            "custom_task_ids": custom_task_ids,
            "custom_tasks": custom_tasks_data,
            "updated_by_name": p.updated_by_user.full_name if p.updated_by_user else None,
            "created_at": _strip_tz(p.created_at),
            "updated_at": _strip_tz(p.updated_at),
        })

    return data


@router.post("/variant-presets/")
async def create_variant_preset(
    request: VariantPresetRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Создать пресет варианта"""

    # Создаём кастомные задания и получаем их реальные IDs
    custom_created_ids = []
    if request.custom_tasks:
        for ct in request.custom_tasks:
            new_task = _task_from_inline(ct, current_user.id, is_public=False)
            db.add(new_task)
            await db.flush()
            custom_created_ids.append(new_task.id)

    # Определяем финальный порядок: task_order или каталог+кастом
    if request.task_order:
        final_ids = []
        for ref in request.task_order:
            if ref >= 0:
                final_ids.append(ref)
            else:
                ci = -ref - 1
                if ci < len(custom_created_ids):
                    final_ids.append(custom_created_ids[ci])
        all_task_ids = final_ids
    else:
        all_task_ids = list(request.task_ids) + custom_created_ids

    variant = Variant(
        title=request.name,
        description=request.description,
        is_active=True,
        is_preset=True,
        preset_name=request.name,
        is_private=request.is_private if request.is_private is not None else False,
        teacher_id=current_user.id,
        updated_by=current_user.id
    )
    db.add(variant)
    await db.flush()

    for i, task_id in enumerate(all_task_ids):
        vt = VariantTask(
            variant_id=variant.id,
            task_id=task_id,
            order=i + 1
        )
        db.add(vt)

    await db.commit()
    await db.refresh(variant)

    return {
        "id": variant.id,
        "name": variant.preset_name,
        "description": variant.description,
        "task_ids": all_task_ids,
        "is_private": variant.is_private,
        "updated_by_name": current_user.full_name,
        "created_at": _strip_tz(variant.created_at),
        "updated_at": _strip_tz(variant.updated_at),
    }


@router.put("/variant-presets/{preset_id}")
async def update_variant_preset(
    preset_id: int,
    request: VariantPresetRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Обновить пресет варианта"""
    result = await db.execute(
        select(Variant).where(
            and_(
                Variant.id == preset_id,
                Variant.is_preset == True,
            )
        )
    )
    variant = result.scalar_one_or_none()

    if not variant:
        raise HTTPException(status_code=404, detail="Preset not found")

    is_owner = variant.teacher_id == current_user.id
    # Приватный пресет может редактировать только владелец; публичный — любой преподаватель
    if variant.is_private and not is_owner:
        raise HTTPException(status_code=404, detail="Preset not found")

    variant.title = request.name
    variant.preset_name = request.name
    variant.description = request.description
    variant.updated_by = current_user.id
    variant.updated_at = datetime.utcnow()

    # Приватность может менять только владелец
    if is_owner and request.is_private is not None:
        variant.is_private = request.is_private

    # Удаляем старые связи
    old_vt = await db.execute(
        select(VariantTask).where(VariantTask.variant_id == variant.id)
    )
    for vt in old_vt.scalars().all():
        await db.delete(vt)
    await db.flush()  # Фиксируем удаление перед добавлением новых

    # Создаём кастомные задания
    custom_created_ids = []
    if request.custom_tasks:
        for ct in request.custom_tasks:
            new_task = _task_from_inline(ct, current_user.id, is_public=False)
            db.add(new_task)
            await db.flush()
            custom_created_ids.append(new_task.id)

    # Определяем финальный порядок: task_order или каталог+кастом
    if request.task_order:
        final_ids = []
        for ref in request.task_order:
            if ref >= 0:
                final_ids.append(ref)
            else:
                ci = -ref - 1
                if ci < len(custom_created_ids):
                    final_ids.append(custom_created_ids[ci])
        all_task_ids = final_ids
    else:
        all_task_ids = list(request.task_ids) + custom_created_ids

    # Добавляем новые
    for i, task_id in enumerate(all_task_ids):
        vt = VariantTask(
            variant_id=variant.id,
            task_id=task_id,
            order=i + 1
        )
        db.add(vt)

    await db.commit()
    await db.refresh(variant)

    return {
        "id": variant.id,
        "name": variant.preset_name,
        "description": variant.description,
        "is_private": variant.is_private,
        "task_ids": all_task_ids,
        "updated_by_name": current_user.full_name,
        "updated_at": _strip_tz(variant.updated_at),
    }


@router.delete("/variant-presets/{preset_id}")
async def delete_variant_preset(
    preset_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Удалить пресет варианта"""
    result = await db.execute(
        select(Variant).where(
            and_(
                Variant.id == preset_id,
                Variant.is_preset == True,
                Variant.teacher_id == current_user.id,  # только владелец может удалить
            )
        )
    )
    variant = result.scalar_one_or_none()

    if not variant:
        raise HTTPException(status_code=404, detail="Preset not found")

    variant.is_active = False
    await db.commit()


# === Импорт пресетов с автосозданием заданий ===

async def _create_catalog_tasks(db, tasks_data, teacher_id):
    """Создать задания в каталоге (is_public=True) и вернуть их ID"""
    created_ids = []
    if not tasks_data:
        return created_ids
    for td in tasks_data:
        new_task = _task_from_inline(td, teacher_id, is_public=True)
        db.add(new_task)
        await db.flush()
        created_ids.append(new_task.id)
    return created_ids


@router.post("/import-variant/")
async def import_variant_preset(
    request: VariantPresetRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Импорт варианта с автосозданием заданий в каталоге"""
    # Создаём задания из tasks в каталоге
    catalog_ids = await _create_catalog_tasks(db, request.tasks, current_user.id)

    # task_order: каталог первые, потом остальные
    new_task_ids = catalog_ids + [i for i in (request.task_ids or []) if i not in catalog_ids]

    # Создаём кастомные задания
    custom_created_ids = []
    if request.custom_tasks:
        for ct in request.custom_tasks:
            new_task = _task_from_inline(ct, current_user.id, is_public=False)
            db.add(new_task)
            await db.flush()
            custom_created_ids.append(new_task.id)

    # Определяем финальный порядок
    if request.task_order:
        final_ids = []
        for ref in request.task_order:
            if ref >= 0:
                ci = ref - 1
                if 0 <= ci < len(catalog_ids):
                    final_ids.append(catalog_ids[ci])
            else:
                ci = -ref - 1
                if ci < len(custom_created_ids):
                    final_ids.append(custom_created_ids[ci])
        # Добавим catalog_ids которых нет в task_order
        for cid in catalog_ids:
            if cid not in final_ids:
                final_ids.append(cid)
        all_task_ids = final_ids
    else:
        all_task_ids = new_task_ids + custom_created_ids

    variant = Variant(
        title=request.name,
        description=request.description,
        is_active=True,
        is_preset=True,
        preset_name=request.name,
        is_private=request.is_private if request.is_private is not None else False,
        teacher_id=current_user.id,
        updated_by=current_user.id
    )
    db.add(variant)
    await db.flush()

    for i, task_id in enumerate(all_task_ids):
        vt = VariantTask(
            variant_id=variant.id,
            task_id=task_id,
            order=i + 1
        )
        db.add(vt)

    await db.commit()
    await db.refresh(variant)

    return {
        "id": variant.id,
        "name": variant.preset_name,
        "description": variant.description,
        "task_ids": all_task_ids,
        "is_private": variant.is_private,
        "created_catalog_tasks": len(catalog_ids),
        "updated_by_name": current_user.full_name,
        "created_at": _strip_tz(variant.created_at),
        "updated_at": _strip_tz(variant.updated_at),
    }


@router.post("/import-homework/")
async def import_homework_preset(
    request: ImportHomeworkRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Импорт домашки с автосозданием заданий в каталоге"""
    # Создаём задания из tasks в каталоге
    catalog_ids = await _create_catalog_tasks(db, request.tasks, current_user.id)

    # Создаём кастомные задания (is_public=False)
    custom_created_ids = []
    if request.custom_tasks:
        for ct in request.custom_tasks:
            new_task = _task_from_inline(ct, current_user.id, is_public=False)
            db.add(new_task)
            await db.flush()
            custom_created_ids.append(new_task.id)

    custom_data = _with_default_topics([t.model_dump() for t in request.custom_tasks]) if request.custom_tasks else None

    # Определяем финальный порядок
    if request.task_order:
        # task_order: положительные = порядковые номера заданий из tasks (1 = первое), отрицательные = -(index+1) в custom_tasks
        final_task_order = []
        for ref in request.task_order:
            if ref >= 0:
                ci = ref - 1
                if 0 <= ci < len(catalog_ids):
                    final_task_order.append(catalog_ids[ci])
            else:
                ci = -ref - 1
                if ci < len(custom_created_ids):
                    final_task_order.append(custom_created_ids[ci])
        # Добавим catalog_ids которых нет в task_order
        for cid in catalog_ids:
            if cid not in final_task_order:
                final_task_order.append(cid)
        task_ids_final = final_task_order
    else:
        task_ids_final = catalog_ids + [i for i in (request.task_ids or []) if i not in catalog_ids] + custom_created_ids
        final_task_order = None

    preset = Homework(
        teacher_id=current_user.id,
        title=request.name,
        description=request.description,
        task_ids=task_ids_final,
        custom_tasks=custom_data,
        task_order=final_task_order or task_ids_final,
        deadline=request.deadline,
        is_active=True,
        is_preset=True,
        is_private=request.is_private if request.is_private is not None else True,  # приватный по умолчанию
        preset_name=request.name,
        updated_by=current_user.id
    )
    db.add(preset)
    await db.commit()
    await db.refresh(preset)

    return {
        "id": preset.id,
        "name": preset.preset_name,
        "description": preset.description,
        "task_ids": preset.task_ids or [],
        "custom_tasks": preset.custom_tasks or [],
        "is_private": preset.is_private if preset.is_private is not None else True,
        "created_catalog_tasks": len(catalog_ids),
        "created_at": _strip_tz(preset.created_at),
    }


# === Пресеты занятий ===

@router.get("/lesson-presets/")
async def get_lesson_presets(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Получить пресеты занятий: все публичные + свои приватные (как у пресетов домашек)"""
    query = select(LessonPreset).options(selectinload(LessonPreset.teacher), selectinload(LessonPreset.updated_by_user)).where(
        and_(
            # Публичные от всех ИЛИ приватные от текущего преподавателя
            ((LessonPreset.is_private == False) | (LessonPreset.teacher_id == current_user.id))
        )
    ).order_by(LessonPreset.created_at.desc())

    result = await db.execute(query)
    presets = result.scalars().all()

    return [
        {
            "id": p.id,
            "name": p.name,
            "description": p.description,
            "files": p.files or [],
            "is_private": p.is_private if p.is_private is not None else True,
            "is_owner": p.teacher_id == current_user.id,
            "teacher_name": p.teacher.full_name if p.teacher else None,
            "updated_by_name": p.updated_by_user.full_name if p.updated_by_user else (p.teacher.full_name if p.teacher else None),
            "created_at": _strip_tz(p.created_at),
            "updated_at": _strip_tz(p.updated_at),
        }
        for p in presets
    ]


@router.post("/lesson-presets/")
async def create_lesson_preset(
    request: LessonPresetRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Создать пресет занятия"""
    preset = LessonPreset(
        teacher_id=current_user.id,
        name=request.name,
        description=request.description,
        files=request.files or [],
        # По умолчанию приватный — виден только мне (как у домашек)
        is_private=request.is_private if request.is_private is not None else True,
        updated_by=current_user.id
    )
    db.add(preset)
    await db.commit()
    await db.refresh(preset)

    return {
        "id": preset.id,
        "name": preset.name,
        "description": preset.description,
        "files": preset.files or [],
        "is_private": preset.is_private if preset.is_private is not None else True,
        "updated_by_name": current_user.full_name,
        "created_at": _strip_tz(preset.created_at),
        "updated_at": _strip_tz(preset.updated_at),
    }


@router.put("/lesson-presets/{preset_id}")
async def update_lesson_preset(
    preset_id: int,
    request: LessonPresetRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Обновить пресет занятия"""
    result = await db.execute(
        select(LessonPreset).where(LessonPreset.id == preset_id)
    )
    preset = result.scalar_one_or_none()
    if not preset:
        raise HTTPException(status_code=404, detail="Пресет занятия не найден")

    is_owner = preset.teacher_id == current_user.id
    # Приватный пресет может редактировать только владелец; публичный — любой преподаватель
    if preset.is_private and not is_owner:
        raise HTTPException(status_code=404, detail="Пресет занятия не найден")
    # Публичный пресет нельзя сделать приватным
    if not preset.is_private and request.is_private is True:
        raise HTTPException(status_code=400, detail="Публичный пресет нельзя сделать приватным")

    preset.name = request.name
    if request.description is not None:
        preset.description = request.description
    if request.files is not None:
        preset.files = request.files
    if request.is_private is not None:
        preset.is_private = request.is_private
    preset.updated_by = current_user.id

    await db.commit()
    await db.refresh(preset)

    return {
        "id": preset.id,
        "name": preset.name,
        "description": preset.description,
        "files": preset.files or [],
        "is_private": preset.is_private if preset.is_private is not None else True,
        "updated_by_name": current_user.full_name,
        "created_at": _strip_tz(preset.created_at),
        "updated_at": _strip_tz(preset.updated_at),
    }


@router.delete("/lesson-presets/{preset_id}")
async def delete_lesson_preset(
    preset_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Удалить пресет занятия (физические файлы — только если на них не ссылаются занятия)"""
    result = await db.execute(
        select(LessonPreset).where(
            and_(
                LessonPreset.id == preset_id,
                LessonPreset.teacher_id == current_user.id,
            )
        )
    )
    preset = result.scalar_one_or_none()
    if not preset:
        raise HTTPException(status_code=404, detail="Пресет занятия не найден")

    preset_files = list(preset.files or [])
    await db.delete(preset)
    await db.commit()

    # Файлы пресета удаляем с диска только если на них не ссылается ни одно занятие
    for f in preset_files:
        path = f.get("path") or f.get("file_path")
        if not path:
            continue
        if await _path_referenced_elsewhere(db, path):
            continue  # файл используется занятиями — оставляем
        if path.startswith('/uploads/'):
            path = path[len('/uploads/'):]
        full_path = Path(settings.UPLOAD_DIR) / path.lstrip('/')
        if full_path.exists():
            try:
                full_path.unlink()
            except Exception:
                pass

    return {"message": "Пресет занятия удалён"}
