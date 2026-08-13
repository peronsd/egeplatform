"""
Главное приложение FastAPI
"""
import sys
import asyncio

# Настройка UTF-8 для Windows консоли
if sys.platform == 'win32':
    sys.stdout.reconfigure(encoding='utf-8')
    sys.stderr.reconfigure(encoding='utf-8')

from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
import os

from .core.config import settings
from .services.redis_service import redis_service
from .api import tasks, variants, submissions, attempts, auth, statistics, access_codes, uploads, homework, teacher_manage, whiteboard, notes, lint, lessons, reports, checklist


async def cleanup_deleted_students():
    """Фоновая задача: удаление учеников по истечении 30 дней"""
    while True:
        try:
            from datetime import datetime
            from .db.database import async_session_maker
            from .models.models import User
            from sqlalchemy import select

            async with async_session_maker() as db:
                cutoff = datetime.utcnow()
                result = await db.execute(
                    select(User).where(
                        User.is_marked_for_deletion == True,
                        User.deletion_date <= cutoff
                    )
                )
                students = result.scalars().all()

                for student in students:
                    from .api.statistics import _hard_delete_student
                    await _hard_delete_student(student.id, db)
        except Exception as e:
            print(f"[Cleanup] Error deleting students: {e}")

        await asyncio.sleep(3600)  # Каждый час


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Lifecycle events"""
    # Startup
    await redis_service.connect()
    os.makedirs(settings.UPLOAD_DIR, exist_ok=True)

    # Запускаем фоновую задачу очистки
    task = asyncio.create_task(cleanup_deleted_students())

    yield

    # Shutdown
    task.cancel()
    await redis_service.disconnect()


app_kwargs = dict(
    title="ЕГЭ Информатика API",
    description="API для образовательной платформы",
    version="1.0.0",
    lifespan=lifespan,
)
if settings.is_production:
    # В проде закрываем Swagger / ReDoc / OpenAPI-схему:
    # публичная карта API — раскрытие информации (помогает атакующему).
    # В dev (APP_ENV != production) docs остаются доступными.
    app_kwargs.update(docs_url=None, redoc_url=None, openapi_url=None)
app = FastAPI(**app_kwargs)

# CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Монтируем статические файлы
if os.path.exists(settings.UPLOAD_DIR):
    app.mount("/uploads", StaticFiles(directory=settings.UPLOAD_DIR), name="uploads")

# Подключаем роутеры
app.include_router(auth.router, prefix="/api/auth", tags=["Authentication"])

app.include_router(access_codes.router, prefix="/api/access-codes", tags=["Access Codes"])
app.include_router(uploads.router, prefix="/api/uploads", tags=["File Uploads"])
app.include_router(tasks.router, prefix="/api/tasks", tags=["Tasks"])
app.include_router(variants.router, prefix="/api/variants", tags=["Variants"])
app.include_router(submissions.router, prefix="/api/submissions", tags=["Submissions"])
app.include_router(attempts.router, prefix="/api/attempts", tags=["Attempts"])
app.include_router(statistics.router, prefix="/api/statistics", tags=["Statistics"])
app.include_router(homework.router, prefix="/api/homework", tags=["Homework"])
app.include_router(teacher_manage.router, prefix="/api/teacher", tags=["Teacher Management"])
app.include_router(whiteboard.router, prefix="/api/whiteboard", tags=["Whiteboard Links"])
app.include_router(notes.router, prefix="/api/notes", tags=["Student Notes"])
app.include_router(lint.router, prefix="/api/lint", tags=["Code Linting"])
app.include_router(lessons.router, prefix="/api/lessons", tags=["Lessons"])
app.include_router(reports.router, prefix="/api/reports", tags=["Reports"])
app.include_router(checklist.router, prefix="/api/checklist", tags=["Checklist"])


@app.get("/")
async def root():
    """Корневой эндпоинт"""
    return {
        "message": "ЕГЗ Информатика API",
        "version": "1.0.0",
        "docs": "/docs" if not settings.is_production else None
    }


@app.get("/health")
async def health_check():
    """Проверка здоровья сервиса"""
    return {"status": "ok"}

