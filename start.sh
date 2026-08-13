#!/bin/bash

echo "🚀 Запуск ЕГЭ Информатика платформы..."

# Проверяем наличие .env файлов
if [ ! -f backend/.env ]; then
    echo "⚠️  Копируем backend/.env.example -> backend/.env"
    cp backend/.env.example backend/.env
    echo "⚠️  ВАЖНО: Настройте переменные в backend/.env (особенно API ключи)"
fi

if [ ! -f frontend/.env ]; then
    echo "⚠️  Копируем frontend/.env.example -> frontend/.env"
    cp frontend/.env.example frontend/.env
fi

# Проверяем Docker
if ! command -v docker &> /dev/null; then
    echo "❌ Docker не установлен. Установите Docker Desktop: https://www.docker.com/products/docker-desktop"
    exit 1
fi

if ! command -v docker-compose &> /dev/null; then
    echo "❌ Docker Compose не установлен"
    exit 1
fi

echo ""
echo "📦 Запускаем контейнеры..."
docker-compose up -d

echo ""
echo "⏳ Ожидаем запуска сервисов..."
sleep 10

echo ""
echo "🔧 Применяем миграции базы данных..."
docker-compose exec backend alembic upgrade head

echo ""
echo "✅ Платформа запущена!"
echo ""
echo "📍 Доступные сервисы:"
echo "   - Frontend: http://localhost:5173"
echo "   - Backend API: http://localhost:8000"
echo "   - API Docs: http://localhost:8000/docs"
echo ""
echo "📝 Следующие шаги:"
echo "   1. Зарегистрируйте первого преподавателя в веб-приложении (ключ TEACHER_REGISTRATION_KEY в backend/.env)"
echo ""
echo "💡 Для остановки: docker-compose down"
echo "💡 Для просмотра логов: docker-compose logs -f [service]"
