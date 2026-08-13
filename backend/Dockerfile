FROM python:3.11-slim

WORKDIR /app

# Системные зависимости для WeasyPrint (PDF-отчёты) + шрифты с кириллицей
RUN apt-get update && apt-get install -y --no-install-recommends \
    libpango-1.0-0 \
    libpangocairo-1.0-0 \
    libgdk-pixbuf-2.0-0 \
    libffi-dev \
    fonts-dejavu-core \
    && rm -rf /var/lib/apt/lists/*

# Копируем файлы зависимостей
COPY backend/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Копируем shared модули (build context — корень проекта)
COPY shared /app/shared

# Копируем код backend (из директории backend)
COPY backend/app /app/app
COPY backend/alembic /app/alembic
# Конфиг Alembic нужен для применения миграций (alembic upgrade head)
COPY backend/alembic.ini /app/alembic.ini

EXPOSE 8000

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
