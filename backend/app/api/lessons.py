"""
API для занятий (Lessons)
"""
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File
from sqlalchemy import select, and_, desc
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload
from pydantic import BaseModel, field_validator
from datetime import datetime, timezone, timedelta
import uuid
from pathlib import Path

from ..db.database import get_db
from ..models.models import (
    User, Lesson, LessonStudent, LessonNote, LessonAttachment, LessonPreset
)
from ..core.auth import get_current_user, get_current_teacher
from ..core.config import settings

router = APIRouter()


# ─── Pydantic-запросы ───────────────────────────────────────────

MOSCOW_TZ = timezone(timedelta(hours=3))


def _to_moscow(dt: datetime) -> datetime:
    """Если naive datetime — считаем московским временем (UTC+3)."""
    if dt.tzinfo is None:
        return dt.replace(tzinfo=MOSCOW_TZ)
    return dt


def _strip_tz(dt: datetime) -> str:
    """Вернуть строку YYYY-MM-DDTHH:MM в МСК (для фронтенда)."""
    if dt is None:
        return None
    if dt.tzinfo is not None and dt.tzinfo != MOSCOW_TZ:
        dt = dt.astimezone(MOSCOW_TZ)
    return dt.strftime('%Y-%m-%dT%H:%M')


class CreateLessonRequest(BaseModel):
    title: str
    description: Optional[str] = None
    scheduled_at: datetime
    student_ids: List[int]
    files: Optional[List[dict]] = None  # [{filename, path}] — файлы из пресета или вручную загруженные

    @field_validator('scheduled_at', mode='wrap')
    @classmethod
    def ensure_moscow(cls, v, handler):
        if isinstance(v, str):
            v = datetime.fromisoformat(v)
        if isinstance(v, datetime) and v.tzinfo is None:
            v = v.replace(tzinfo=MOSCOW_TZ)
        return v


class UpdateLessonRequest(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    scheduled_at: Optional[datetime] = None
    student_ids: Optional[List[int]] = None
    files: Optional[List[dict]] = None  # Если передан — заменяет текущие вложения

    @field_validator('scheduled_at', mode='wrap')
    @classmethod
    def ensure_moscow(cls, v, handler):
        if isinstance(v, str):
            v = datetime.fromisoformat(v)
        if isinstance(v, datetime) and v.tzinfo is None:
            v = v.replace(tzinfo=MOSCOW_TZ)
        return v


class AddNoteRequest(BaseModel):
    text: str


# ─── Вспомогательные функции ────────────────────────────────────

def _resolve_upload_path(path: str) -> Path:
    """Преобразовать путь вида /uploads/documents/xxx или documents/xxx в путь на диске."""
    if not path:
        return None
    if path.startswith('/uploads/'):
        path = path[len('/uploads/'):]
    return Path(settings.UPLOAD_DIR) / path.lstrip('/')


async def _attach_files_to_lesson(lesson_id: int, files: List[dict], db: AsyncSession):
    """Прикрепить файлы к занятию как вложения БЕЗ копирования — ссылки на исходные файлы (пресета/загрузки)."""
    if not files:
        return
    for f in files:
        path = f.get("path") or f.get("file_path")
        if not path:
            continue
        db.add(LessonAttachment(
            lesson_id=lesson_id,
            filename=f.get("filename") or Path(path).name,
            file_path=path,
        ))
    await db.flush()


async def _path_referenced_elsewhere(db: AsyncSession, path: str, exclude_lesson_id: int = None, exclude_attachment_id: int = None) -> bool:
    """Проверить, ссылается ли на файл другое занятие или пресет (общий файл нельзя удалять физически)."""
    q = select(LessonAttachment.id).where(LessonAttachment.file_path == path)
    if exclude_lesson_id is not None:
        q = q.where(LessonAttachment.lesson_id != exclude_lesson_id)
    if exclude_attachment_id is not None:
        q = q.where(LessonAttachment.id != exclude_attachment_id)
    res = await db.execute(q.limit(1))
    if res.scalar_one_or_none():
        return True
    # Проверяем пресеты занятий (files хранится как JSON)
    res = await db.execute(select(LessonPreset.files))
    for (files,) in res.all():
        for f in (files or []):
            fp = f.get("path") or f.get("file_path")
            if fp == path:
                return True
    return False


async def _get_lesson_or_404(lesson_id: int, db: AsyncSession) -> Lesson:
    """Получить занятие по ID (с загрузкой связей) или 404"""
    result = await db.execute(
        select(Lesson)
        .options(
            selectinload(Lesson.students).selectinload(LessonStudent.student),
            selectinload(Lesson.notes).selectinload(LessonNote.author),
            selectinload(Lesson.attachments),
            selectinload(Lesson.teacher),
        )
        .where(Lesson.id == lesson_id)
        .execution_options(populate_existing=True)  # принудительно свежие данные из БД (иначе identity map отдаёт устаревшие коллекции после commit)
    )
    lesson = result.scalar_one_or_none()
    if not lesson:
        raise HTTPException(status_code=404, detail="Занятие не найдено")
    return lesson


def _format_lesson(lesson: Lesson) -> dict:
    """Форматировать занятие для ответа"""
    now = datetime.utcnow()
    is_past = lesson.scheduled_at.replace(tzinfo=None) < now if lesson.scheduled_at.tzinfo else lesson.scheduled_at < now

    return {
        "id": lesson.id,
        "teacher_id": lesson.teacher_id,
        "teacher_name": lesson.teacher.full_name if lesson.teacher else None,
        "title": lesson.title,
        "description": lesson.description,
        "scheduled_at": _strip_tz(lesson.scheduled_at),
        "status": "past" if is_past else "upcoming",
        "created_at": _strip_tz(lesson.created_at),
        "updated_at": _strip_tz(lesson.updated_at),
        "students": [
            {
                "id": ls.student.id,
                "full_name": ls.student.full_name,
                "username": ls.student.username,
                "assigned_at": _strip_tz(ls.assigned_at),
            }
            for ls in (lesson.students if lesson.students else [])
        ],
        "notes": [
            {
                "id": note.id,
                "author_id": note.author_id,
                "author_name": note.author.full_name if note.author else None,
                "author_role": note.author.role.value if note.author and note.author.role else None,
                "text": note.text,
                "created_at": _strip_tz(note.created_at),
            }
            for note in (lesson.notes if lesson.notes else [])
        ],
        "attachments": [
            {
                "id": att.id,
                "filename": att.filename,
                "file_path": att.file_path,
                "uploaded_at": _strip_tz(att.uploaded_at),
            }
            for att in (lesson.attachments if lesson.attachments else [])
        ],
    }


# ═══════════════════════════════════════════════════════════════
# СНАЧАЛА статические маршруты (ученик), ПОТОМ динамические (преподаватель)
# FastAPI матчит маршруты в порядке объявления!
# ═══════════════════════════════════════════════════════════════

# ─── Ученик: просмотр занятий ──────────────────────────────────

@router.get("/my")
async def get_my_lessons_as_student(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Получить занятия, назначенные ученику"""
    result = await db.execute(
        select(Lesson)
        .options(
            selectinload(Lesson.students).selectinload(LessonStudent.student),
            selectinload(Lesson.notes).selectinload(LessonNote.author),
            selectinload(Lesson.attachments),
            selectinload(Lesson.teacher),
        )
        .join(LessonStudent, LessonStudent.lesson_id == Lesson.id)
        .where(LessonStudent.student_id == current_user.id)
        .order_by(desc(Lesson.scheduled_at))
    )
    lessons = result.scalars().all()
    return [_format_lesson(l) for l in lessons]


@router.get("/my/{lesson_id}")
async def get_my_lesson_detail(
    lesson_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Получить детали занятия для ученика"""
    lesson = await _get_lesson_or_404(lesson_id, db)

    # Проверяем что ученик назначен на это занятие
    is_student = any(
        ls.student_id == current_user.id
        for ls in (lesson.students or [])
    )
    if not is_student:
        raise HTTPException(status_code=403, detail="Доступ запрещён")

    return _format_lesson(lesson)


# ─── Преподаватель + ученик: заметки ────────────────────────────

@router.post("/{lesson_id}/notes")
async def add_note(
    lesson_id: int,
    request: AddNoteRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Добавить заметку к занятию (преподаватель или ученик)"""
    lesson = await _get_lesson_or_404(lesson_id, db)

    # Проверяем доступ: преподаватель-автор ИЛИ ученик из списка
    is_teacher = (current_user.role.value == "teacher" and lesson.teacher_id == current_user.id)
    is_student = any(
        ls.student_id == current_user.id
        for ls in (lesson.students or [])
    )

    if not is_teacher and not is_student:
        raise HTTPException(status_code=403, detail="Доступ запрещён")

    note = LessonNote(
        lesson_id=lesson_id,
        author_id=current_user.id,
        text=request.text,
    )
    db.add(note)
    await db.commit()
    await db.refresh(note)

    # Возвращаем заметку с именем автора
    author_result = await db.execute(select(User).where(User.id == current_user.id))
    author = author_result.scalar_one_or_none()

    return {
        "id": note.id,
        "author_id": note.author_id,
        "author_name": author.full_name if author else None,
        "author_role": author.role.value if author and author.role else None,
        "text": note.text,
        "created_at": _strip_tz(note.created_at),
    }


@router.delete("/{lesson_id}/notes/{note_id}")
async def delete_note(
    lesson_id: int,
    note_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Удалить свою заметку"""
    result = await db.execute(
        select(LessonNote).where(
            and_(
                LessonNote.id == note_id,
                LessonNote.lesson_id == lesson_id,
            )
        )
    )
    note = result.scalar_one_or_none()
    if not note:
        raise HTTPException(status_code=404, detail="Заметка не найдена")

    # Удалять может только автор
    if note.author_id != current_user.id:
        raise HTTPException(status_code=403, detail="Можно удалять только свои заметки")

    await db.delete(note)
    await db.commit()
    return {"message": "Заметка удалена"}


# ─── Преподаватель: вложения ────────────────────────────────────

@router.post("/{lesson_id}/attachments")
async def upload_attachment(
    lesson_id: int,
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Загрузить файл к занятию (только преподаватель)"""
    lesson = await _get_lesson_or_404(lesson_id, db)
    if lesson.teacher_id != current_user.id:
        raise HTTPException(status_code=403, detail="Доступ запрещён")

    # Blacklist опасных расширений (защита от Stored XSS через /uploads)
    DANGEROUS_EXTS = {
        '.svg', '.html', '.htm', '.xhtml', '.xml', '.js', '.mjs', '.php',
        '.exe', '.bat', '.cmd', '.sh', '.ps1', '.jar', '.apk', '.swf', '.wml',
    }
    ext_lower = (Path(file.filename or '').suffix or '').lower()
    if ext_lower in DANGEROUS_EXTS:
        raise HTTPException(status_code=400, detail="Недопустимый тип файла")

    # Проверяем размер (макс 50 МБ)
    content = await file.read()
    max_size = 50 * 1024 * 1024
    if len(content) > max_size:
        raise HTTPException(status_code=400, detail="Файл слишком большой (макс. 50 МБ)")

    # Сохраняем
    base_path = Path(settings.UPLOAD_DIR) / "lessons"
    base_path.mkdir(parents=True, exist_ok=True)

    ext = Path(file.filename).suffix
    unique_id = uuid.uuid4().hex[:12]
    filename = f"{unique_id}{ext}"
    file_path = base_path / filename

    with open(file_path, "wb") as f:
        f.write(content)

    relative_path = f"/uploads/lessons/{filename}"

    attachment = LessonAttachment(
        lesson_id=lesson_id,
        filename=file.filename,
        file_path=relative_path,
    )
    db.add(attachment)
    await db.commit()
    await db.refresh(attachment)

    return {
        "id": attachment.id,
        "filename": attachment.filename,
        "file_path": attachment.file_path,
        "uploaded_at": _strip_tz(attachment.uploaded_at),
    }


@router.delete("/{lesson_id}/attachments/{attachment_id}")
async def delete_attachment(
    lesson_id: int,
    attachment_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Удалить вложение из занятия"""
    result = await db.execute(
        select(LessonAttachment).where(
            and_(
                LessonAttachment.id == attachment_id,
                LessonAttachment.lesson_id == lesson_id,
            )
        )
    )
    attachment = result.scalar_one_or_none()
    if not attachment:
        raise HTTPException(status_code=404, detail="Файл не найден")

    # Проверяем что занятие принадлежит преподавателю
    lesson_result = await db.execute(select(Lesson).where(Lesson.id == lesson_id))
    lesson = lesson_result.scalar_one_or_none()
    if not lesson or lesson.teacher_id != current_user.id:
        raise HTTPException(status_code=403, detail="Доступ запрещён")

    # Удаляем физический файл только если на него больше никто не ссылается (пресеты/другие занятия)
    full_path = _resolve_upload_path(attachment.file_path)
    if full_path and full_path.exists() and not await _path_referenced_elsewhere(
        db, attachment.file_path, exclude_attachment_id=attachment.id
    ):
        try:
            full_path.unlink()
        except Exception:
            pass

    await db.delete(attachment)
    await db.commit()
    return {"message": "Файл удалён"}


# ─── Преподаватель: CRUD занятий ────────────────────────────────

@router.post("/")
async def create_lesson(
    request: CreateLessonRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Создать занятие и назначить ученикам"""

    if not request.student_ids:
        raise HTTPException(status_code=400, detail="Выберите хотя бы одного ученика")

    for student_id in request.student_ids:
        result = await db.execute(
            select(User).where(User.id == student_id)
        )
        student = result.scalar_one_or_none()
        if not student:
            raise HTTPException(status_code=404, detail=f"Ученик {student_id} не найден")

    lesson = Lesson(
        teacher_id=current_user.id,
        title=request.title,
        description=request.description,
        scheduled_at=request.scheduled_at,
    )
    db.add(lesson)
    await db.flush()

    for student_id in request.student_ids:
        ls = LessonStudent(lesson_id=lesson.id, student_id=student_id)
        db.add(ls)

    # Прикрепляем файлы к занятию (по ссылке, без копирования)
    await _attach_files_to_lesson(lesson.id, request.files or [], db)

    await db.commit()

    lesson = await _get_lesson_or_404(lesson.id, db)
    return _format_lesson(lesson)


@router.get("/")
async def get_my_lessons(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Получить все занятия преподавателя"""
    result = await db.execute(
        select(Lesson)
        .options(
            selectinload(Lesson.students).selectinload(LessonStudent.student),
            selectinload(Lesson.notes).selectinload(LessonNote.author),
            selectinload(Lesson.attachments),
            selectinload(Lesson.teacher),
        )
        .where(Lesson.teacher_id == current_user.id)
        .order_by(desc(Lesson.scheduled_at))
    )
    lessons = result.scalars().all()
    return [_format_lesson(l) for l in lessons]


@router.get("/{lesson_id}")
async def get_lesson_detail(
    lesson_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Получить детали занятия (только своё)"""
    lesson = await _get_lesson_or_404(lesson_id, db)
    if lesson.teacher_id != current_user.id:
        raise HTTPException(status_code=403, detail="Доступ запрещён")
    return _format_lesson(lesson)


@router.put("/{lesson_id}")
async def update_lesson(
    lesson_id: int,
    request: UpdateLessonRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Редактировать занятие"""
    lesson = await _get_lesson_or_404(lesson_id, db)
    if lesson.teacher_id != current_user.id:
        raise HTTPException(status_code=403, detail="Доступ запрещён")

    if request.title is not None:
        lesson.title = request.title
    if request.description is not None:
        lesson.description = request.description
    if request.scheduled_at is not None:
        lesson.scheduled_at = request.scheduled_at

    # Обновляем список учеников если передан
    if request.student_ids is not None:
        # Удаляем старые назначения
        old_result = await db.execute(
            select(LessonStudent).where(LessonStudent.lesson_id == lesson_id)
        )
        for old_ls in old_result.scalars().all():
            await db.delete(old_ls)
        await db.flush()

        # Добавляем новых
        for student_id in request.student_ids:
            result = await db.execute(select(User).where(User.id == student_id))
            if not result.scalar_one_or_none():
                raise HTTPException(status_code=404, detail=f"Ученик {student_id} не найден")
            db.add(LessonStudent(lesson_id=lesson_id, student_id=student_id))

    # Заменяем вложения если передан files
    if request.files is not None:
        incoming_paths = set()
        for f in request.files:
            p = f.get("path") or f.get("file_path")
            if p:
                incoming_paths.add(p)

        # Удаляем старые вложения, которых нет в новом списке
        for att in list(lesson.attachments or []):
            if att.file_path in incoming_paths:
                continue  # файл остаётся как есть
            full_path = _resolve_upload_path(att.file_path)
            if full_path and full_path.exists() and not await _path_referenced_elsewhere(
                db, att.file_path, exclude_lesson_id=lesson_id
            ):
                try:
                    full_path.unlink()
                except Exception:
                    pass
            await db.delete(att)
        await db.flush()

        # Прикрепляем только НОВЫЕ файлы (ещё не прикреплённые к занятию) — по ссылке, без копирования
        existing_paths = {a.file_path for a in (lesson.attachments or [])}
        to_attach = [
            f for f in request.files
            if (f.get("path") or f.get("file_path")) not in existing_paths
        ]
        await _attach_files_to_lesson(lesson.id, to_attach, db)
        await db.flush()

    await db.commit()
    updated_lesson = await _get_lesson_or_404(lesson_id, db)
    return _format_lesson(updated_lesson)


@router.delete("/{lesson_id}")
async def delete_lesson(
    lesson_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Удалить занятие (каскадно удалит связи, заметки, файлы)"""
    lesson = await _get_lesson_or_404(lesson_id, db)
    if lesson.teacher_id != current_user.id:
        raise HTTPException(status_code=403, detail="Доступ запрещён")

    # Удаляем физические файлы только если на них не ссылаются пресеты/другие занятия
    for att in (lesson.attachments or []):
        full_path = _resolve_upload_path(att.file_path)
        if full_path and full_path.exists() and not await _path_referenced_elsewhere(
            db, att.file_path, exclude_lesson_id=lesson_id
        ):
            try:
                full_path.unlink()
            except Exception:
                pass

    await db.delete(lesson)
    await db.commit()
    return {"message": "Занятие удалено"}
