"""
API для заметок учеников и шаблонов преподавателей
"""
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select, and_
from sqlalchemy.ext.asyncio import AsyncSession
from pydantic import BaseModel

from ..db.database import get_db
from ..models.models import User, StudentNote, StudentGeneralNote, TeacherNoteTemplate
from ..core.auth import get_current_user, get_current_teacher
from ..core.ownership import is_student_of_teacher
from datetime import datetime, timezone, timedelta

router = APIRouter()

MOSCOW_TZ = timezone(timedelta(hours=3))


def _strip_tz(dt: datetime) -> str:
    if dt is None:
        return None
    if dt.tzinfo is not None and dt.tzinfo != MOSCOW_TZ:
        dt = dt.astimezone(MOSCOW_TZ)
    return dt.strftime('%Y-%m-%dT%H:%M')


class NoteRequest(BaseModel):
    task_number: int
    content: Optional[str] = None
    is_collapsed: bool = True


class GeneralNoteRequest(BaseModel):
    content: Optional[str] = None


class TemplateRequest(BaseModel):
    name: str
    task_number: Optional[int] = None
    content: Optional[str] = None
    is_default: bool = False


class TemplateImportRequest(BaseModel):
    templates: List[TemplateRequest]


# === Заметки ученика ===

@router.get("/my")
async def get_my_notes(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Получить все заметки ученика"""

    # Заметки по заданиям
    notes_result = await db.execute(
        select(StudentNote)
        .where(StudentNote.student_id == current_user.id)
        .order_by(StudentNote.task_number)
    )
    notes = notes_result.scalars().all()

    # Общая заметка
    gen_result = await db.execute(
        select(StudentGeneralNote)
        .where(StudentGeneralNote.student_id == current_user.id)
    )
    general = gen_result.scalar_one_or_none()

    return {
        "notes": [
            {
                "id": n.id,
                "task_number": n.task_number,
                "content": n.content,
                "is_collapsed": n.is_collapsed,
                "updated_at": _strip_tz(n.updated_at),
            }
            for n in notes
        ],
        "general": {
            "content": general.content if general else None,
        }
    }


@router.post("/my")
async def save_my_notes(
    notes: List[NoteRequest],
    general: Optional[GeneralNoteRequest] = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Сохранить все заметки ученика"""
    from datetime import datetime

    # Сохраняем заметки по заданиям
    for note in notes:
        result = await db.execute(
            select(StudentNote).where(
                and_(
                    StudentNote.student_id == current_user.id,
                    StudentNote.task_number == note.task_number
                )
            )
        )
        existing = result.scalar_one_or_none()

        if existing:
            existing.content = note.content
            existing.is_collapsed = note.is_collapsed
            existing.updated_at = datetime.utcnow()
        else:
            new_note = StudentNote(
                student_id=current_user.id,
                task_number=note.task_number,
                content=note.content,
                is_collapsed=note.is_collapsed
            )
            db.add(new_note)

    # Сохраняем общую заметку
    if general is not None:
        gen_result = await db.execute(
            select(StudentGeneralNote)
            .where(StudentGeneralNote.student_id == current_user.id)
        )
        gen_existing = gen_result.scalar_one_or_none()

        if gen_existing:
            gen_existing.content = general.content
            gen_existing.updated_at = datetime.utcnow()
        else:
            new_gen = StudentGeneralNote(
                student_id=current_user.id,
                content=general.content
            )
            db.add(new_gen)

    await db.commit()
    return {"ok": True}


# === Заметки ученика (для преподавателя) ===

@router.get("/student/{student_id}")
async def get_student_notes(
    student_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Получить заметки ученика (для преподавателя)"""

    # IDOR-защита: только заметки своего ученика
    if not await is_student_of_teacher(db, current_user.id, student_id):
        raise HTTPException(status_code=403, detail="Доступ запрещён")

    notes_result = await db.execute(
        select(StudentNote)
        .where(StudentNote.student_id == student_id)
        .order_by(StudentNote.task_number)
    )
    notes = notes_result.scalars().all()

    gen_result = await db.execute(
        select(StudentGeneralNote)
        .where(StudentGeneralNote.student_id == student_id)
    )
    general = gen_result.scalar_one_or_none()

    return {
        "notes": [
            {
                "id": n.id,
                "task_number": n.task_number,
                "content": n.content,
                "is_collapsed": n.is_collapsed,
                "updated_at": _strip_tz(n.updated_at),
            }
            for n in notes
        ],
        "general": {
            "content": general.content if general else None,
        }
    }


@router.post("/student/{student_id}")
async def save_student_notes(
    student_id: int,
    notes: List[NoteRequest],
    general: Optional[GeneralNoteRequest] = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Сохранить заметки ученика (для преподавателя)"""
    from datetime import datetime

    # Проверяем что ученик существует
    student_result = await db.execute(select(User).where(User.id == student_id))
    if not student_result.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Student not found")

    # IDOR-защита: только заметки своего ученика
    if not await is_student_of_teacher(db, current_user.id, student_id):
        raise HTTPException(status_code=403, detail="Доступ запрещён")

    # Защита от DoS: лимит на количество заметок за один запрос
    if len(notes) > 500:
        raise HTTPException(status_code=400, detail="Слишком много заметок в одном запросе")

    # Сохраняем заметки по заданиям
    for note in notes:
        result = await db.execute(
            select(StudentNote).where(
                and_(
                    StudentNote.student_id == student_id,
                    StudentNote.task_number == note.task_number
                )
            )
        )
        existing = result.scalar_one_or_none()

        if existing:
            existing.content = note.content
            existing.is_collapsed = note.is_collapsed
            existing.updated_at = datetime.utcnow()
        else:
            new_note = StudentNote(
                student_id=student_id,
                task_number=note.task_number,
                content=note.content,
                is_collapsed=note.is_collapsed
            )
            db.add(new_note)

    # Сохраняем общую заметку
    if general is not None:
        gen_result = await db.execute(
            select(StudentGeneralNote)
            .where(StudentGeneralNote.student_id == student_id)
        )
        gen_existing = gen_result.scalar_one_or_none()

        if gen_existing:
            gen_existing.content = general.content
            gen_existing.updated_at = datetime.utcnow()
        else:
            new_gen = StudentGeneralNote(
                student_id=student_id,
                content=general.content
            )
            db.add(new_gen)

    await db.commit()
    return {"ok": True}


# === Шаблоны преподавателя ===

@router.get("/templates")
async def get_my_templates(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Получить шаблоны преподавателя"""

    result = await db.execute(
        select(TeacherNoteTemplate)
        .where(TeacherNoteTemplate.teacher_id == current_user.id)
        .order_by(TeacherNoteTemplate.task_number)
    )
    templates = result.scalars().all()

    return [
        {
            "id": t.id,
            "name": t.name,
            "task_number": t.task_number,
            "content": t.content,
            "is_default": t.is_default,
        }
        for t in templates
    ]


@router.post("/templates")
async def create_template(
    request: TemplateRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Создать шаблон"""

    template = TeacherNoteTemplate(
        teacher_id=current_user.id,
        name=request.name,
        task_number=request.task_number,
        content=request.content,
        is_default=request.is_default
    )
    db.add(template)
    await db.commit()
    await db.refresh(template)

    return {
        "id": template.id,
        "name": template.name,
        "task_number": template.task_number,
        "content": template.content,
        "is_default": template.is_default,
    }


@router.put("/templates/{template_id}")
async def update_template(
    template_id: int,
    request: TemplateRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Обновить шаблон"""

    result = await db.execute(
        select(TeacherNoteTemplate).where(
            and_(
                TeacherNoteTemplate.id == template_id,
                TeacherNoteTemplate.teacher_id == current_user.id
            )
        )
    )
    template = result.scalar_one_or_none()

    if not template:
        raise HTTPException(status_code=404, detail="Template not found")

    template.name = request.name
    template.task_number = request.task_number
    template.content = request.content
    template.is_default = request.is_default

    await db.commit()
    await db.refresh(template)

    return {
        "id": template.id,
        "name": template.name,
        "task_number": template.task_number,
        "content": template.content,
        "is_default": template.is_default,
    }


@router.delete("/templates/{template_id}")
async def delete_template(
    template_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Удалить шаблон"""

    result = await db.execute(
        select(TeacherNoteTemplate).where(
            and_(
                TeacherNoteTemplate.id == template_id,
                TeacherNoteTemplate.teacher_id == current_user.id
            )
        )
    )
    template = result.scalar_one_or_none()

    if not template:
        raise HTTPException(status_code=404, detail="Template not found")

    await db.delete(template)
    await db.commit()

    return {"ok": True}


@router.post("/templates/import")
async def import_templates(
    request: TemplateImportRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Импортировать шаблоны из JSON"""

    # Удаляем старые шаблоны по умолчанию
    old_templates = await db.execute(
        select(TeacherNoteTemplate).where(
            and_(
                TeacherNoteTemplate.teacher_id == current_user.id,
                TeacherNoteTemplate.is_default == True
            )
        )
    )
    for old in old_templates.scalars().all():
        await db.delete(old)

    # Создаём новые шаблоны
    created = []
    for t in request.templates:
        template = TeacherNoteTemplate(
            teacher_id=current_user.id,
            name=t.name,
            task_number=t.task_number,
            content=t.content,
            is_default=t.is_default
        )
        db.add(template)
        created.append(template)

    await db.commit()

    return {"created": len(created)}


@router.post("/push-update/{task_number}")
async def push_template_update(
    task_number: int,
    content: str = "",
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Обновить шаблон задания у учеников преподавателя

    Если ученик менял шаблон — сохраняем и старую и новую версию
    """

    # Получаем учеников преподавателя
    from ..models.models import AccessCode
    student_ids_result = await db.execute(
        select(AccessCode.user_id).where(
            and_(
                AccessCode.created_by == current_user.id,
                AccessCode.user_id.isnot(None)
            )
        )
    )
    student_ids = [row[0] for row in student_ids_result.all()]

    if not student_ids:
        return {"updated": 0, "task_number": task_number}

    students_result = await db.execute(
        select(User).where(User.id.in_(student_ids))
    )
    students = students_result.scalars().all()

    updated = 0
    for student in students:
        note_result = await db.execute(
            select(StudentNote).where(
                and_(
                    StudentNote.student_id == student.id,
                    StudentNote.task_number == task_number
                )
            )
        )
        existing = note_result.scalar_one_or_none()

        if existing:
            if existing.content and content and existing.content != content:
                merged = existing.content.rstrip() + "\n\n---\n\n**Обновление от преподавателя:**\n\n" + content
                existing.content = merged
            else:
                existing.content = content
        else:
            new_note = StudentNote(
                student_id=student.id,
                task_number=task_number,
                content=content,
                is_collapsed=True
            )
            db.add(new_note)

        updated += 1

    await db.commit()

    # Обновляем шаблон преподавателя
    template_result = await db.execute(
        select(TeacherNoteTemplate).where(
            and_(
                TeacherNoteTemplate.teacher_id == current_user.id,
                TeacherNoteTemplate.task_number == task_number
            )
        )
    )
    template = template_result.scalar_one_or_none()

    if template:
        template.content = content
    else:
        new_template = TeacherNoteTemplate(
            teacher_id=current_user.id,
            name=f"Задание {task_number}",
            task_number=task_number,
            content=content,
            is_default=True
        )
        db.add(new_template)

    await db.commit()

    return {"updated": updated, "task_number": task_number}


@router.post("/push-general")
async def push_general_note(
    content: str = "",
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Обновить общую заметку у учеников преподавателя

    Если ученик менял — сохраняем и старую и новую версию
    """

    # Получаем учеников преподавателя
    from ..models.models import AccessCode
    student_ids_result = await db.execute(
        select(AccessCode.user_id).where(
            and_(
                AccessCode.created_by == current_user.id,
                AccessCode.user_id.isnot(None)
            )
        )
    )
    student_ids = [row[0] for row in student_ids_result.all()]

    if not student_ids:
        return {"updated": 0}

    students_result = await db.execute(
        select(User).where(User.id.in_(student_ids))
    )
    students = students_result.scalars().all()

    updated = 0
    for student in students:
        gen_result = await db.execute(
            select(StudentGeneralNote).where(StudentGeneralNote.student_id == student.id)
        )
        existing = gen_result.scalar_one_or_none()

        if existing:
            # Если ученик менял — дописываем снизу
            if existing.content and content and existing.content != content:
                merged = existing.content.rstrip() + "\n\n---\n\n**Обновление от преподавателя:**\n\n" + content
                existing.content = merged
            else:
                existing.content = content
        else:
            new_note = StudentGeneralNote(
                student_id=student.id,
                content=content
            )
            db.add(new_note)
        updated += 1

    await db.commit()

    # Обновляем шаблон преподавателя
    template_result = await db.execute(
        select(TeacherNoteTemplate).where(
            and_(
                TeacherNoteTemplate.teacher_id == current_user.id,
                TeacherNoteTemplate.task_number == None
            )
        )
    )
    template = template_result.scalar_one_or_none()

    if template:
        template.content = content
    else:
        new_template = TeacherNoteTemplate(
            teacher_id=current_user.id,
            name="general",
            task_number=None,
            content=content,
            is_default=True
        )
        db.add(new_template)

    await db.commit()

    return {"updated": updated}
