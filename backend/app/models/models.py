"""
Модели базы данных
"""
from sqlalchemy import (
    Column, Integer, String, Text, Boolean, Float,
    ForeignKey, DateTime, Enum as SQLEnum, JSON, UniqueConstraint, Index, Sequence
)
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
import sys
import os

# Добавляем путь к shared модулям
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '../../..'))

from shared.models import TaskType, TaskDifficulty, SubmissionStatus, UserRole
from ..db.database import Base


class AccessCode(Base):
    """Модель одноразового кода доступа"""
    __tablename__ = "access_codes"

    id = Column(Integer, primary_key=True, index=True)
    code = Column(String(8), unique=True, nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=True)

    # Статус
    is_used = Column(Boolean, default=False, index=True)
    is_active = Column(Boolean, default=True, index=True)

    # Информация о создании
    created_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    # Использование
    used_at = Column(DateTime(timezone=True), nullable=True)
    expires_at = Column(DateTime(timezone=True), nullable=True)

    # Связи
    user = relationship("User", foreign_keys=[user_id], back_populates="access_codes")
    creator = relationship("User", foreign_keys=[created_by])


class User(Base):
    """Модель пользователя"""
    __tablename__ = "users"

    id = Column(Integer, Sequence('users_id_seq', start=2280120, increment=1), primary_key=True, index=True)
    username = Column(String(255), nullable=True)
    email = Column(String(255), unique=True, nullable=True, index=True)
    full_name = Column(String(255), nullable=False)
    role = Column(SQLEnum(UserRole), default=UserRole.STUDENT, nullable=False)
    password_hash = Column(String(255), nullable=True)
    is_root_teacher = Column(Boolean, default=False, nullable=False)  # Первый преподаватель системы (выдаёт коды приглашений)

    # Настройки
    pep8_check_enabled = Column(Boolean, default=True, nullable=False)

    # Статистика
    total_attempts = Column(Integer, default=0)
    average_score = Column(Float, nullable=True)

    created_at = Column(DateTime(timezone=True), server_default=func.now())
    last_active = Column(DateTime(timezone=True), onupdate=func.now())

    # Мягкое удаление
    is_marked_for_deletion = Column(Boolean, default=False)
    deletion_date = Column(DateTime(timezone=True), nullable=True)

    # Итоговый комментарий преподавателя (попадает в PDF-отчёт, если заполнен)
    report_comment = Column(Text, nullable=True)

    # Связи
    submissions = relationship("Submission", back_populates="user", cascade="all, delete-orphan")
    attempts = relationship("Attempt", foreign_keys="[Attempt.user_id]", back_populates="user", cascade="all, delete-orphan")
    access_codes = relationship("AccessCode", foreign_keys="AccessCode.user_id", back_populates="user", cascade="all, delete-orphan")


class Task(Base):
    """Модель задания"""
    __tablename__ = "tasks"

    id = Column(Integer, primary_key=True, index=True)
    number = Column(Integer, nullable=False, index=True)  # 1-27
    title = Column(String(500), nullable=False)
    description = Column(Text, nullable=False)
    task_type = Column(SQLEnum(TaskType), nullable=False)
    difficulty = Column(SQLEnum(TaskDifficulty), nullable=False)
    topic = Column(String(255), nullable=False, index=True)
    max_score = Column(Integer, nullable=False)

    # Проверка ответов
    correct_answers = Column(JSON, nullable=False)  # List[str]
    is_case_sensitive = Column(Boolean, default=False)
    is_order_important = Column(Boolean, default=True)

    # Программирование
    is_code_task = Column(Boolean, default=False)
    is_file_task = Column(Boolean, default=False)  # Требуется прикрепить файл
    test_cases = Column(JSON, nullable=True)  # List[Dict]

    # Медиа и файлы
    images = Column(JSON, nullable=True)  # List[str] - пути к изображениям
    tables = Column(JSON, nullable=True)  # List[Dict] - данные таблиц
    attachments = Column(JSON, nullable=True)  # List[Dict] - {filename, path, type}

    # Дополнительно
    hints = Column(JSON, nullable=True)  # List[str]

    # Метаданные
    author_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    is_public = Column(Boolean, default=True, index=True)  # Публичное или приватное задание
    usage_count = Column(Integer, default=0)  # Счётчик использования

    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), onupdate=func.now())

    # Иерархия (для заданий 19-21 с общим условием)
    parent_id = Column(Integer, ForeignKey("tasks.id", ondelete="SET NULL"), nullable=True, index=True)
    sub_index = Column(Integer, nullable=True)  # 1, 2... для дочерних подпунктов

    # Таблица ответов (для заданий с несколькими строками ответов)
    answer_table_rows = Column(Integer, nullable=True, default=None)  # Кол-во строк в таблице ответов (2 колонки)

    # Связи
    parent = relationship("Task", remote_side=[id], back_populates="children")
    children = relationship("Task", back_populates="parent", cascade="all, delete-orphan")
    submissions = relationship("Submission", back_populates="task", passive_deletes=True)
    variant_tasks = relationship("VariantTask", back_populates="task", passive_deletes=True)
    author = relationship("User", foreign_keys=[author_id])


class Variant(Base):
    """Модель варианта"""
    __tablename__ = "variants"

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String(500), nullable=False)
    description = Column(Text, nullable=True)
    is_active = Column(Boolean, default=True, index=True)
    is_preset = Column(Boolean, default=False, index=True)  # Сохранённый шаблон
    preset_name = Column(String(255), nullable=True)  # Название пресета
    is_private = Column(Boolean, default=False)  # Приватный — виден только создателю (по умолчанию публичный)
    teacher_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)  # Автор пресета
    updated_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)  # Кто последним редактировал

    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), onupdate=func.now())

    # Связи
    variant_tasks = relationship("VariantTask", back_populates="variant", cascade="all, delete-orphan")
    attempts = relationship("Attempt", back_populates="variant", cascade="all, delete-orphan")
    teacher = relationship("User", foreign_keys=[teacher_id])
    updated_by_user = relationship("User", foreign_keys=[updated_by])


class VariantTask(Base):
    """Связь вариант-задание с порядком"""
    __tablename__ = "variant_tasks"

    id = Column(Integer, primary_key=True)
    variant_id = Column(Integer, ForeignKey("variants.id", ondelete="CASCADE"), nullable=False)
    task_id = Column(Integer, ForeignKey("tasks.id", ondelete="CASCADE"), nullable=False)
    order = Column(Integer, nullable=False)  # 1-27

    # Уникальность: один номер задания на вариант
    __table_args__ = (
        UniqueConstraint('variant_id', 'order', name='uq_variant_order'),
        Index('idx_variant_task', 'variant_id', 'task_id'),
    )

    # Связи
    variant = relationship("Variant", back_populates="variant_tasks")
    task = relationship("Task", back_populates="variant_tasks")


class Submission(Base):
    """Модель решения задания"""
    __tablename__ = "submissions"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    task_id = Column(Integer, ForeignKey("tasks.id", ondelete="CASCADE"), nullable=False, index=True)
    variant_id = Column(Integer, ForeignKey("variants.id", ondelete="SET NULL"), nullable=True)
    attempt_id = Column(Integer, ForeignKey("attempts.id", ondelete="CASCADE"), nullable=True, index=True)

    # Ответы
    answers = Column(JSON, nullable=False)  # List[str]
    code = Column(Text, nullable=True)
    file_url = Column(String(500), nullable=True)
    file_name = Column(String(255), nullable=True)

    # Результаты
    status = Column(SQLEnum(SubmissionStatus), default=SubmissionStatus.PENDING, index=True)
    score = Column(Integer, default=0)
    is_correct = Column(Boolean, default=False, index=True)

    # Проверка кода
    pep8_passed = Column(Boolean, nullable=True)
    pep8_errors = Column(JSON, nullable=True)  # List[str]
    test_results = Column(JSON, nullable=True)  # Dict

    # Время
    time_spent = Column(Integer, nullable=True)  # секунды
    submitted_at = Column(DateTime(timezone=True), server_default=func.now(), index=True)
    checked_at = Column(DateTime(timezone=True), nullable=True)

    # Связи
    user = relationship("User", back_populates="submissions")
    task = relationship("Task", back_populates="submissions")
    attempt = relationship("Attempt", back_populates="submissions")


class Attempt(Base):
    """Модель попытки прохождения варианта"""
    __tablename__ = "attempts"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    variant_id = Column(Integer, ForeignKey("variants.id", ondelete="CASCADE"), nullable=False, index=True)
    assigned_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)  # Преподаватель, назначивший вариант

    # Статус
    is_completed = Column(Boolean, default=False, index=True)
    status = Column(String(20), default="assigned", index=True)  # assigned, in_progress, completed

    # Время
    started_at = Column(DateTime(timezone=True), server_default=func.now())
    paused_at = Column(DateTime(timezone=True), nullable=True)
    completed_at = Column(DateTime(timezone=True), nullable=True, index=True)
    deadline = Column(DateTime(timezone=True), nullable=True)  # Дедлайн от преподавателя
    total_time_seconds = Column(Integer, default=0)

    # Результаты
    total_score = Column(Integer, default=0)  # Первичный балл
    secondary_score = Column(Integer, nullable=True)  # Вторичный балл

    # Связи
    user = relationship("User", foreign_keys=[user_id], back_populates="attempts")
    teacher = relationship("User", foreign_keys=[assigned_by])
    variant = relationship("Variant", back_populates="attempts")
    submissions = relationship("Submission", back_populates="attempt", cascade="all, delete-orphan")

    # Индексы
    __table_args__ = (
        Index('idx_user_variant', 'user_id', 'variant_id'),
        Index('idx_completed_at', 'completed_at'),
    )


class Homework(Base):
    """Домашнее задание от преподавателя"""
    __tablename__ = "homeworks"

    id = Column(Integer, primary_key=True, index=True)
    teacher_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    title = Column(String(500), nullable=False)
    description = Column(Text, nullable=True)
    task_ids = Column(JSON, nullable=False)  # List[int] - IDs заданий из каталога
    custom_tasks = Column(JSON, nullable=True)  # List[Dict] - задания, добавленные без каталога
    task_order = Column(JSON, nullable=True)  # List[int] - чередующийся порядок: положительные=каталог, отрицательные=индекс custom_tasks
    deadline = Column(DateTime(timezone=True), nullable=True)
    is_active = Column(Boolean, default=True, index=True)
    is_preset = Column(Boolean, default=False, index=True)  # Сохранённый шаблон
    is_private = Column(Boolean, default=False)  # Приватный — виден только создателю
    preset_name = Column(String(255), nullable=True)  # Название пресета
    updated_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)  # Кто последним редактировал

    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), onupdate=func.now())

    # Связи
    teacher = relationship("User", foreign_keys=[teacher_id])
    updated_by_user = relationship("User", foreign_keys=[updated_by])
    assignments = relationship("HomeworkAssignment", back_populates="homework", cascade="all, delete-orphan")


class HomeworkAssignment(Base):
    """Назначение домашнего задания ученику"""
    __tablename__ = "homework_assignments"

    id = Column(Integer, primary_key=True, index=True)
    homework_id = Column(Integer, ForeignKey("homeworks.id", ondelete="CASCADE"), nullable=False)
    student_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    status = Column(String(20), default="pending", index=True)  # pending, in_progress, completed
    custom_task_ids = Column(JSON, nullable=True)  # List[int] - переопределённые IDs заданий для этого ученика
    custom_deadline = Column(DateTime(timezone=True), nullable=True)  # Индивидуальный дедлайн
    assigned_at = Column(DateTime(timezone=True), server_default=func.now())
    completed_at = Column(DateTime(timezone=True), nullable=True)

    # Связи
    homework = relationship("Homework", back_populates="assignments")
    student = relationship("User", foreign_keys=[student_id])


class HomeworkSubmission(Base):
    """Решение ученика по конкретному заданию из домашки"""
    __tablename__ = "homework_submissions"

    id = Column(Integer, primary_key=True, index=True)
    assignment_id = Column(Integer, ForeignKey("homework_assignments.id", ondelete="CASCADE"), nullable=False)
    task_id = Column(Integer, ForeignKey("tasks.id", ondelete="CASCADE"), nullable=False)
    student_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)

    answers = Column(JSON, nullable=True)  # List[str]
    code = Column(Text, nullable=True)
    student_comment = Column(Text, nullable=True)  # Комментарий ученика для себя
    file_url = Column(String(500), nullable=True)  # URL прикреплённого файла учеником
    file_name = Column(String(255), nullable=True)  # Оригинальное имя файла

    # Результаты проверки
    status = Column(String(20), default="pending")  # pending, checked
    score = Column(Integer, default=0)
    is_correct = Column(Boolean, default=False)
    pep8_passed = Column(Boolean, nullable=True)
    pep8_errors = Column(JSON, nullable=True)

    submitted_at = Column(DateTime(timezone=True), server_default=func.now())
    checked_at = Column(DateTime(timezone=True), nullable=True)

    # Связи
    assignment = relationship("HomeworkAssignment", backref="submissions")
    task = relationship("Task")
    student = relationship("User", foreign_keys=[student_id])


class Comment(Base):
    """Комментарий преподавателя к решению"""
    __tablename__ = "comments"

    id = Column(Integer, primary_key=True, index=True)
    homework_submission_id = Column(Integer, ForeignKey("homework_submissions.id", ondelete="CASCADE"), nullable=True)
    submission_id = Column(Integer, ForeignKey("submissions.id", ondelete="CASCADE"), nullable=True)
    author_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    text = Column(Text, nullable=True)
    audio_url = Column(String(500), nullable=True)

    created_at = Column(DateTime(timezone=True), server_default=func.now())

    # Связи
    author = relationship("User", foreign_keys=[author_id])


class CodeTemplate(Base):
    """Шаблон кода от преподавателя"""
    __tablename__ = "code_templates"

    id = Column(Integer, primary_key=True, index=True)
    teacher_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    title = Column(String(255), nullable=False)
    description = Column(Text, nullable=True)
    code = Column(Text, nullable=False)
    task_number = Column(Integer, nullable=True)  # Привязка к номеру задания

    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), onupdate=func.now())

    # Связи
    teacher = relationship("User", foreign_keys=[teacher_id])


class StudentCodeTemplate(Base):
    """Копия шаблона кода для ученика (может редактировать)"""
    __tablename__ = "student_code_templates"

    id = Column(Integer, primary_key=True, index=True)
    template_id = Column(Integer, ForeignKey("code_templates.id", ondelete="CASCADE"), nullable=False)
    student_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    code = Column(Text, nullable=False)  # Копия кода, которую ученик может редактировать

    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), onupdate=func.now())

    # Связи
    template = relationship("CodeTemplate")
    student = relationship("User", foreign_keys=[student_id])


class RefreshToken(Base):
    """Модель refresh токена для долгоживущей сессии"""
    __tablename__ = "refresh_tokens"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    token_hash = Column(String(64), unique=True, nullable=False, index=True)  # SHA-256 хеш токена
    expires_at = Column(DateTime(timezone=True), nullable=False)
    is_revoked = Column(Boolean, default=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    revoked_at = Column(DateTime(timezone=True), nullable=True)

    # Связи
    user = relationship("User", foreign_keys=[user_id])


class WhiteboardLink(Base):
    """Ссылка на личную доску ученика"""
    __tablename__ = "whiteboard_links"

    id = Column(Integer, primary_key=True, index=True)
    student_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), unique=True, nullable=False)
    url = Column(String(500), nullable=False)

    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), onupdate=func.now())

    # Связи
    student = relationship("User", foreign_keys=[student_id])


class StudentNote(Base):
    """Заметка ученика по заданию"""
    __tablename__ = "student_notes"

    id = Column(Integer, primary_key=True, index=True)
    student_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    task_number = Column(Integer, nullable=False)  # 1-27
    content = Column(Text, nullable=True)  # Markdown текст с кодом
    is_collapsed = Column(Boolean, default=True)  # Свёрнут ли блок

    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), onupdate=func.now())

    # Уникальность: одна заметка на ученика на задание
    __table_args__ = (
        UniqueConstraint('student_id', 'task_number', name='uq_student_task_note'),
    )

    # Связи
    student = relationship("User", foreign_keys=[student_id])


class StudentGeneralNote(Base):
    """Общая заметка ученика"""
    __tablename__ = "student_general_notes"

    id = Column(Integer, primary_key=True, index=True)
    student_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), unique=True, nullable=False)
    content = Column(Text, nullable=True)

    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), onupdate=func.now())

    # Связи
    student = relationship("User", foreign_keys=[student_id])


class TeacherNoteTemplate(Base):
    """Шаблон заметки преподавателя"""
    __tablename__ = "teacher_note_templates"

    id = Column(Integer, primary_key=True, index=True)
    teacher_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    name = Column(String(255), nullable=False)
    task_number = Column(Integer, nullable=True)  # Номер задания (null = общий шаблон)
    content = Column(Text, nullable=True)
    is_default = Column(Boolean, default=False)  # Применять по умолчанию новым ученикам

    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), onupdate=func.now())

    # Связи
    teacher = relationship("User", foreign_keys=[teacher_id])


class Lesson(Base):
    """Модель занятия"""
    __tablename__ = "lessons"

    id = Column(Integer, primary_key=True, index=True)
    teacher_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    title = Column(String(500), nullable=False)
    description = Column(Text, nullable=True)
    scheduled_at = Column(DateTime(timezone=True), nullable=False)

    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), onupdate=func.now())

    # Связи
    teacher = relationship("User", foreign_keys=[teacher_id])
    students = relationship("LessonStudent", back_populates="lesson", cascade="all, delete-orphan")
    notes = relationship("LessonNote", back_populates="lesson", cascade="all, delete-orphan")
    attachments = relationship("LessonAttachment", back_populates="lesson", cascade="all, delete-orphan")


class LessonStudent(Base):
    """Связь занятие-ученик"""
    __tablename__ = "lesson_students"

    id = Column(Integer, primary_key=True, index=True)
    lesson_id = Column(Integer, ForeignKey("lessons.id", ondelete="CASCADE"), nullable=False)
    student_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    assigned_at = Column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (
        UniqueConstraint('lesson_id', 'student_id', name='uq_lesson_student'),
    )

    # Связи
    lesson = relationship("Lesson", back_populates="students")
    student = relationship("User", foreign_keys=[student_id])


class LessonNote(Base):
    """Заметка к занятию"""
    __tablename__ = "lesson_notes"

    id = Column(Integer, primary_key=True, index=True)
    lesson_id = Column(Integer, ForeignKey("lessons.id", ondelete="CASCADE"), nullable=False)
    author_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    text = Column(Text, nullable=False)

    created_at = Column(DateTime(timezone=True), server_default=func.now())

    # Связи
    lesson = relationship("Lesson", back_populates="notes")
    author = relationship("User", foreign_keys=[author_id])


class LessonAttachment(Base):
    """Вложение к занятию"""
    __tablename__ = "lesson_attachments"

    id = Column(Integer, primary_key=True, index=True)
    lesson_id = Column(Integer, ForeignKey("lessons.id", ondelete="CASCADE"), nullable=False)
    filename = Column(String(255), nullable=False)
    file_path = Column(String(500), nullable=False)

    uploaded_at = Column(DateTime(timezone=True), server_default=func.now())

    # Связи
    lesson = relationship("Lesson", back_populates="attachments")


class LessonPreset(Base):
    """Пресет занятия: название + описание + набор файлов"""
    __tablename__ = "lesson_presets"

    id = Column(Integer, primary_key=True, index=True)
    teacher_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    name = Column(String(500), nullable=False)
    description = Column(Text, nullable=True)
    files = Column(JSON, nullable=True)  # [{filename, path}]
    is_private = Column(Boolean, default=True)  # Приватный — виден только создателю (как у пресетов домашек)
    updated_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)  # Кто последним редактировал

    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), onupdate=func.now())

    # Связи
    teacher = relationship("User", foreign_keys=[teacher_id])
    updated_by_user = relationship("User", foreign_keys=[updated_by])


class TeacherInvite(Base):
    """Одноразовый код приглашения для регистрации преподавателя"""
    __tablename__ = "teacher_invites"

    id = Column(Integer, primary_key=True, index=True)
    code = Column(String(32), unique=True, index=True, nullable=False)
    created_by = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    expires_at = Column(DateTime(timezone=True), nullable=True)
    is_used = Column(Boolean, default=False)
    used_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    used_at = Column(DateTime(timezone=True), nullable=True)

    # Связи
    creator = relationship("User", foreign_keys=[created_by])
    used_by_user = relationship("User", foreign_keys=[used_by])


class TaskChecklistItem(Base):
    """Чек-лист заданий преподавателя: статус прохождения задания по каждому ученику.

    task_number: '1'..'25', '26', '27', '19-21'
    status: 'done' (прошли полностью) | 'in_progress' (ещё проходим) | None (не отмечено)
    comment: произвольный комментарий преподавателя к ячейке
    """
    __tablename__ = "task_checklist_items"

    id = Column(Integer, primary_key=True, index=True)
    student_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    teacher_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    task_number = Column(String(16), nullable=False)
    status = Column(String(16), nullable=True)
    comment = Column(Text, nullable=True)

    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), onupdate=func.now())
    updated_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)

    __table_args__ = (
        UniqueConstraint('student_id', 'teacher_id', 'task_number', name='uq_task_checklist_item'),
    )

    # Связи
    student = relationship("User", foreign_keys=[student_id])
    teacher = relationship("User", foreign_keys=[teacher_id])
