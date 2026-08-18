"""
API для работы с заданиями
"""
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, status, Query
from sqlalchemy import select, func
from sqlalchemy.orm import selectinload
from sqlalchemy.ext.asyncio import AsyncSession

from ..db.database import get_db
from ..models.models import Task, User
from ..core.auth import get_current_user, get_current_teacher
from ..core.cache import cache_get, cache_set
import sys
import os

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '../../..'))
from shared.models import TaskSchema, TaskDifficulty

router = APIRouter()


@router.get("/", response_model=List[TaskSchema])
async def get_tasks(
    skip: int = Query(0, ge=0),
    limit: int = Query(20, ge=1, le=100),
    number: Optional[int] = Query(None, ge=1, le=27),
    topic: Optional[str] = None,
    difficulty: Optional[TaskDifficulty] = None,
    author_id: Optional[int] = None,
    is_public: Optional[bool] = None,
    parent_id: Optional[int] = Query(None, description="ID родителя (только дочерние)"),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Получить список заданий с фильтрами
       По умолчанию возвращает только корневые задания (parent_id IS NULL)
    """

    # Кеш для публичных заданий без фильтров
    cache_key = f"tasks:list:{skip}:{limit}:{number}:{topic}:{difficulty}:{is_public}:{parent_id}"
    if not author_id:
        cached = await cache_get(cache_key)
        if cached:
            return [TaskSchema(**t) for t in cached]

    query = select(Task).options(selectinload(Task.children))

    # Фильтры
    if number:
        # Для номеров 19-21 — возвращаем все три (объединённая группа)
        number_filter = [number]
        if number == 19 or number == 20 or number == 21:
            number_filter = [19, 20, 21]
        query = query.where(Task.number.in_(number_filter))
    if topic:
        query = query.where(Task.topic == topic)
    if difficulty:
        query = query.where(Task.difficulty == difficulty)
    if author_id:
        query = query.where(Task.author_id == author_id)
    if parent_id is not None:
        query = query.where(Task.parent_id == parent_id)
    else:
        # По умолчанию — только корневые задания (без родителя)
        query = query.where(Task.parent_id.is_(None))
    if is_public is not None:
        query = query.where(Task.is_public == is_public)
    else:
        query = query.where(Task.is_public == True)

    query = query.offset(skip).limit(limit).order_by(Task.created_at.desc(), Task.id.desc())

    result = await db.execute(query)
    tasks = result.scalars().all()

    tasks_list = [TaskSchema.model_validate(task) for task in tasks]

    # Кешируем (только для публичных)
    if not author_id:
        try:
            await cache_set(cache_key, [t.model_dump() for t in tasks_list], ttl=60)
        except Exception:
            pass

    return tasks_list


@router.get("/count")
async def get_tasks_count(
    number: Optional[int] = Query(None, ge=1, le=27),
    topic: Optional[str] = None,
    difficulty: Optional[TaskDifficulty] = None,
    author_id: Optional[int] = None,
    is_public: Optional[bool] = None,
    parent_id: Optional[int] = Query(None, description="ID родителя (только дочерние)"),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Получить общее количество заданий с учетом фильтров"""
    query = select(func.count(Task.id))
    if number:
        number_filter = [number]
        if number in [19, 20, 21]:
            number_filter = [19, 20, 21]
        query = query.where(Task.number.in_(number_filter))
    if topic:
        query = query.where(Task.topic == topic)
    if difficulty:
        query = query.where(Task.difficulty == difficulty)
    if author_id:
        query = query.where(Task.author_id == author_id)
    if parent_id is not None:
        query = query.where(Task.parent_id == parent_id)
    else:
        query = query.where(Task.parent_id.is_(None))
    if is_public is not None:
        query = query.where(Task.is_public == is_public)
    else:
        query = query.where(Task.is_public == True)

    total = await db.scalar(query)
    return {"total": total or 0}


@router.get("/{task_id}", response_model=TaskSchema)
async def get_task(
    task_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Получить задание по ID"""

    # Кеш
    cache_key = f"task:{task_id}"
    cached = await cache_get(cache_key)
    if cached:
        return TaskSchema(**cached)

    result = await db.execute(
        select(Task)
        .options(selectinload(Task.children))
        .where(Task.id == task_id)
    )
    task = result.scalar_one_or_none()

    if not task:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Task not found"
        )

    task_schema = TaskSchema.model_validate(task)
    await cache_set(cache_key, task_schema.model_dump(), ttl=120)
    return task_schema


@router.post("/", response_model=TaskSchema, status_code=status.HTTP_201_CREATED)
async def create_task(
    task_data: TaskSchema,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Создать новое задание (только для преподавателя)"""

    # Создаём задание
    task = Task(
        number=task_data.number,
        title=task_data.title,
        description=task_data.description,
        task_type=task_data.task_type,
        difficulty=task_data.difficulty,
        topic=task_data.topic,
        max_score=task_data.max_score,
        correct_answers=task_data.correct_answers,
        is_case_sensitive=task_data.is_case_sensitive,
        is_order_important=task_data.is_order_important,
        is_code_task=task_data.is_code_task,
        test_cases=task_data.test_cases,
        images=task_data.images,
        tables=task_data.tables,
        attachments=task_data.attachments,
        hints=task_data.hints,
        author_id=current_user.id,
        is_public=task_data.is_public if task_data.is_public is not None else True,
        parent_id=task_data.parent_id,
        sub_index=task_data.sub_index,
        usage_count=0
    )

    db.add(task)
    await db.commit()
    await db.refresh(task)

    return TaskSchema.model_validate(task)


@router.put("/{task_id}", response_model=TaskSchema)
async def update_task(
    task_id: int,
    task_data: TaskSchema,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Обновить задание (только для преподавателя)"""

    result = await db.execute(select(Task).where(Task.id == task_id))
    task = result.scalar_one_or_none()

    if not task:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Task not found"
        )

    # Обновляем поля
    for field, value in task_data.model_dump(exclude_unset=True).items():
        if field not in ['id', 'created_at', 'updated_at']:
            setattr(task, field, value)

    await db.commit()
    await db.refresh(task)

    return TaskSchema.model_validate(task)


@router.delete("/{task_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_task(
    task_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Удалить задание (только для преподавателя)"""

    result = await db.execute(select(Task).where(Task.id == task_id))
    task = result.scalar_one_or_none()

    if not task:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Task not found"
        )

    await db.delete(task)
    await db.commit()


@router.get("/topics/list", response_model=List[str])
async def get_topics(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Получить список всех тем"""

    result = await db.execute(select(Task.topic).distinct())
    topics = [row[0] for row in result.all()]

    return sorted(topics)
