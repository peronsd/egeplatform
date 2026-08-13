@echo off
chcp 65001 >nul
echo Starting EGE Informatika platform...
echo.

REM Check for .env files
if not exist backend\.env (
    echo Copying backend\.env.example to backend\.env
    copy backend\.env.example backend\.env
    echo WARNING: Configure variables in backend\.env (especially API keys^)
)

if not exist frontend\.env (
    echo Copying frontend\.env.example to frontend\.env
    copy frontend\.env.example frontend\.env
)

REM Check Docker
where docker >nul 2>nul
if %ERRORLEVEL% NEQ 0 (
    echo ERROR: Docker is not installed. Install Docker Desktop from https://www.docker.com/products/docker-desktop
    pause
    exit /b 1
)

where docker-compose >nul 2>nul
if %ERRORLEVEL% NEQ 0 (
    echo ERROR: Docker Compose is not installed
    pause
    exit /b 1
)

echo.
echo Starting containers...
docker-compose up -d

echo.
echo Waiting for services to start...
timeout /t 10 /nobreak >nul

echo.
echo Applying database migrations...
docker-compose exec -T backend alembic upgrade head

echo.
echo Platform started successfully!
echo.
echo Available services:
echo    - Frontend: http://localhost:5173
echo    - Backend API: http://localhost:8000
echo    - API Docs: http://localhost:8000/docs
echo.
echo Next steps:
echo    1. Register the first teacher in the web app (key TEACHER_REGISTRATION_KEY in backend\.env)
echo.
echo To stop: docker-compose down
echo To view logs: docker-compose logs -f [service]
echo.
pause
