#!/usr/bin/env bash
# Деплой платформы на сервере (запускать ПОСЛЕ синхронизации кода, из корня проекта).
# Использование:  ./deploy.sh
set -euo pipefail

cd "$(dirname "$0")"
export COMPOSE_FILE=docker-compose.prod.yml

if [ ! -f backend/.env ]; then
    echo "⚠️  Нет backend/.env — создаю из примера. ОБЯЗАТЕЛЬНО настройте секреты!"
    cp backend/.env.example backend/.env
    echo "    JWT_SECRET:            $(openssl rand -hex 32)"
    echo "    TEACHER_REGISTRATION_KEY: $(openssl rand -hex 16)"
    echo "  Откройте backend/.env и впишите сгенерированные значения."
fi

echo "📦 Сборка образов..."
docker compose build

echo "🚀 Запуск контейнеров..."
docker compose up -d

echo "🔄 Инициализация базы данных..."
# Чистая БД: создаём таблицы из моделей (create_all) и помечаем миграции применёнными (stamp head).
# Существующая БД: применяем только новые миграции (upgrade head).
# Это нужно, потому что цепочка миграций не проходит с нуля: базовая схема
# исторически создавалась вне Alembic (create_all), а миграции — только дельты.
DB_TABLES=$(docker compose exec -T backend python -c "
from sqlalchemy import create_engine, text
from app.core.config import settings
eng = create_engine(settings.DATABASE_URL)
with eng.connect() as c:
    print(c.execute(text(\"SELECT count(*) FROM information_schema.tables WHERE table_schema='public'\")).scalar())
" | tail -1)
if [ "$DB_TABLES" = "0" ]; then
    echo "   Чистая БД — создаю схему из моделей и помечаю миграции применёнными..."
    docker compose exec -T backend python -c "
from sqlalchemy import create_engine
from app.core.config import settings
from app.models.models import Base
eng = create_engine(settings.DATABASE_URL)
Base.metadata.create_all(eng)
print('Таблицы созданы')
"
    docker compose exec -T backend alembic stamp head
else
    echo "   БД не пустая — применяю новые миграции..."
    docker compose exec -T backend alembic upgrade head
fi

echo ""
echo "✅ Платформа развёрнута!"
echo "   Сайт:      http://$(hostname -I 2>/dev/null | awk '{print $1}')  (или ваш домен)"
echo "   (Swagger-документация в проде закрыта — APP_ENV=production)"
echo ""
echo "   Следующие шаги:"
echo "   1. Зарегистрируйте первого преподавателя на странице /teacher/register"
echo "      (мастер-ключ TEACHER_REGISTRATION_KEY из backend/.env)"
echo "   2. Логи: docker compose logs -f"
echo "   3. Остановка: docker compose down"
echo ""
docker compose ps
