"""
Общие модели данных для всего проекта
"""
from __future__ import annotations
from enum import Enum
from typing import Optional, List, Dict, Any
from datetime import datetime
from pydantic import BaseModel, Field


class TaskType(str, Enum):
    """Типы заданий ЕГЭ"""
    SHORT_ANSWER = "short_answer"  # Задания 1-16, 19-24
    MULTIPLE_ANSWERS = "multiple_answers"  # Задания 17, 18, 20, 25, 26, 27
    CODE = "code"  # Программирование (обычно 25, 27)


class TaskDifficulty(str, Enum):
    """Уровень сложности"""
    EASY = "easy"
    MEDIUM = "medium"
    HARD = "hard"


class SubmissionStatus(str, Enum):
    """Статус проверки решения"""
    PENDING = "pending"
    CHECKING = "checking"
    CORRECT = "correct"
    INCORRECT = "incorrect"
    PARTIAL = "partial"  # Для заданий с несколькими ответами


class UserRole(str, Enum):
    """Роли пользователей"""
    STUDENT = "student"
    TEACHER = "teacher"


class TaskSchema(BaseModel):
    """Схема задания"""
    id: Optional[int] = None
    number: int = Field(..., ge=1, le=27, description="Номер задания (1-27)")
    title: str = Field(..., description="Название задания")
    description: str = Field(..., description="Текст задания (поддерживает HTML)")
    task_type: TaskType
    difficulty: TaskDifficulty
    topic: str = Field(..., description="Тема (например, 'Системы счисления', 'Алгоритмы')")
    max_score: int = Field(..., description="Максимальный балл за задание")

    # Для проверки ответов
    correct_answers: List[str] = Field(..., description="Правильные ответы")
    is_case_sensitive: bool = Field(default=False, description="Учитывать регистр")
    is_order_important: bool = Field(default=True, description="Важен ли порядок ответов")

    # Для программирования
    is_code_task: bool = Field(default=False, description="Требуется написание кода")
    is_file_task: Optional[bool] = Field(default=False, description="Требуется прикрепить файл")
    test_cases: Optional[List[Dict[str, Any]]] = Field(default=None, description="Тест-кейсы для проверки кода")

    # Медиа и файлы
    images: Optional[List[str]] = Field(default=None, description="Пути к изображениям")
    tables: Optional[List[Dict[str, Any]]] = Field(default=None, description="Данные таблиц")
    attachments: Optional[List[Dict[str, Any]]] = Field(default=None, description="Прикреплённые файлы")

    # Дополнительно
    hints: Optional[List[str]] = Field(default=None, description="Подсказки")

    # Иерархия (для заданий 19-21 с общим условием)
    parent_id: Optional[int] = Field(default=None, description="ID родительского задания")
    sub_index: Optional[int] = Field(default=None, description="Номер подпункта (1, 2...)")
    sub_questions: Optional[List[TaskSchema]] = Field(default=None, description="Дочерние подпункты")

    # Таблица ответов (для заданий с несколькими строками ответов)
    answer_table_rows: Optional[int] = Field(default=0, description="Кол-во строк в таблице ответов (2 колонки), 0 = обычный ввод")

    # Метаданные
    author_id: Optional[int] = None
    is_public: bool = Field(default=True, description="Публичное задание")
    usage_count: int = Field(default=0, description="Количество использований")

    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None

    class Config:
        from_attributes = True


class VariantSchema(BaseModel):
    """Схема варианта"""
    id: Optional[int] = None
    title: str = Field(..., description="Название варианта")
    description: Optional[str] = Field(default=None, description="Описание")
    task_ids: List[int] = Field(..., min_length=1, description="Задания варианта")
    is_active: bool = Field(default=True, description="Активен ли вариант")
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None

    class Config:
        from_attributes = True


class SubmissionSchema(BaseModel):
    """Схема решения задания"""
    id: Optional[int] = None
    user_id: Optional[int] = None
    task_id: int
    variant_id: Optional[int] = None
    attempt_id: Optional[int] = None

    # Ответы
    answers: Optional[List[str]] = Field(default=None, description="Ответы ученика")
    code: Optional[str] = Field(default=None, description="Код (если задание требует)")
    file_url: Optional[str] = Field(default=None, description="URL прикреплённого файла")
    file_name: Optional[str] = Field(default=None, description="Имя прикреплённого файла")

    # Результаты проверки
    status: SubmissionStatus = Field(default=SubmissionStatus.PENDING)
    score: int = Field(default=0, description="Полученный балл")
    is_correct: bool = Field(default=False)

    # Проверка кода
    pep8_passed: Optional[bool] = Field(default=None, description="Соответствие PEP8")
    pep8_errors: Optional[List[str]] = Field(default=None, description="Ошибки PEP8")
    test_results: Optional[Dict[str, Any]] = Field(default=None, description="Результаты тестов")

    # Время
    time_spent: Optional[int] = Field(default=None, description="Время выполнения в секундах")
    submitted_at: Optional[datetime] = None
    checked_at: Optional[datetime] = None

    class Config:
        from_attributes = True


class AttemptSchema(BaseModel):
    """Схема попытки прохождения варианта"""
    id: Optional[int] = None
    user_id: int
    variant_id: int

    # Статус
    is_completed: bool = Field(default=False)

    # Время
    started_at: datetime
    paused_at: Optional[datetime] = None
    completed_at: Optional[datetime] = None
    total_time_seconds: int = Field(default=0, description="Общее время (без пауз)")
    deadline: Optional[datetime] = None

    # Результаты
    total_score: int = Field(default=0, description="Первичный балл")
    secondary_score: Optional[int] = Field(default=None, description="Вторичный балл")

    submission_ids: List[int] = Field(default_factory=list, description="ID всех решений")

    class Config:
        from_attributes = True


class UserSchema(BaseModel):
    """Схема пользователя"""
    id: Optional[int] = None
    username: Optional[str] = None
    email: Optional[str] = None
    full_name: str
    role: UserRole = Field(default=UserRole.STUDENT)
    is_root_teacher: bool = Field(default=False, description="Первый преподаватель системы (выдаёт коды приглашений)")

    # Настройки
    pep8_check_enabled: bool = Field(default=True, description="Проверять PEP8")

    # Статистика
    total_attempts: int = Field(default=0)
    average_score: Optional[float] = None

    created_at: Optional[datetime] = None
    last_active: Optional[datetime] = None

    class Config:
        from_attributes = True


class StatisticsSchema(BaseModel):
    """Статистика ученика"""
    user_id: int

    # Общая статистика
    total_tasks_solved: int
    total_variants_completed: int
    average_score: float
    average_time_per_task: float  # в секундах

    # Новые поля
    variant_average: float = 0.0  # Средний балл за последние 3 пробника (вторичные)
    homework_progress: float = 0.0  # Прогресс по домашкам (набрано/всего)

    # По темам
    topics_stats: Dict[str, Dict[str, Any]] = Field(
        description="Статистика по темам: {тема: {correct: int, total: int, avg_score: float}}"
    )

    # По номерам заданий
    tasks_stats: Dict[int, Dict[str, Any]] = Field(
        description="Статистика по номерам: {номер: {correct: int, total: int, avg_score: float}}"
    )

    # Прогресс
    recent_attempts: List[Dict[str, Any]] = Field(
        description="Последние попытки с баллами и датами"
    )

    # Конверсия баллов
    score_distribution: Dict[str, int] = Field(
        description="Распределение первичных баллов"
    )

    class Config:
        from_attributes = True


# Схемы для домашних заданий

class HomeworkSchema(BaseModel):
    """Схема домашнего задания"""
    id: Optional[int] = None
    teacher_id: int
    title: str
    description: Optional[str] = None
    task_ids: List[int]
    deadline: Optional[datetime] = None
    is_active: bool = True
    created_at: Optional[datetime] = None

    class Config:
        from_attributes = True


class HomeworkSubmissionSchema(BaseModel):
    """Схема решения домашки"""
    id: Optional[int] = None
    assignment_id: int
    task_id: int
    student_id: int
    answers: Optional[List[str]] = None
    code: Optional[str] = None
    student_comment: Optional[str] = None
    status: str = "pending"
    score: int = 0
    is_correct: bool = False
    pep8_passed: Optional[bool] = None
    submitted_at: Optional[datetime] = None

    class Config:
        from_attributes = True


class CommentSchema(BaseModel):
    """Схема комментария"""
    id: Optional[int] = None
    author_id: int
    text: Optional[str] = None
    audio_url: Optional[str] = None
    created_at: Optional[datetime] = None

    class Config:
        from_attributes = True
