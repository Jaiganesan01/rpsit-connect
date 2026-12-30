@echo off
setlocal enabledelayedexpansion

set "ROOT_DIR=%~dp0"
if "%ROOT_DIR:~-1%"=="\" set "ROOT_DIR=%ROOT_DIR:~0,-1%"

echo ============================================================
echo   RPSIT CONNECT - Single-Command Local Launcher
echo ============================================================
echo.

cd /d "%ROOT_DIR%"

if not exist ".env" (
    echo [1/5] Creating .env for local SQLite hosting...
    copy .env.example .env >nul
) else (
    echo [1/5] Checking existing .env configuration...
)

python -c "import secrets, pathlib; p=pathlib.Path('.env'); t=p.read_text(encoding='utf-8'); t=t.replace('postgresql+psycopg://rpsit_app:CHANGE_ME_STRONG_DB_PASSWORD@localhost:5432/rpsit_connect','sqlite:///./rpsit_local.db').replace('CHANGE_ME_GENERATE_MIN_48_BYTES_SECRET', secrets.token_urlsafe(48)).replace('CHANGE_ME_GENERATE_MIN_48_BYTES_STORAGE_SECRET', secrets.token_urlsafe(48)); p.write_text(t, encoding='utf-8')"
if errorlevel 1 (
    echo Failed to prepare .env. Ensure Python 3.12+ is installed.
    pause
    exit /b 1
)

cd /d "%ROOT_DIR%\backend"
echo [2/5] Applying database migrations...
python -m alembic upgrade head
if errorlevel 1 (
    echo Database migration failed. Check Python dependencies: python -m pip install -r requirements.txt
    pause
    exit /b 1
)

echo [3/5] Running idempotent baseline seed (roles, permissions, 6 departments)...
python -m app.cli seed
if errorlevel 1 (
    echo Baseline seed failed.
    pause
    exit /b 1
)

python -c "import sys; from sqlalchemy import select; from app.db.session import get_session_factory; from app.models.auth import Role, UserRole; s=get_session_factory()(); r=s.scalar(select(Role).where(Role.key=='principal')); has_p=bool(r and s.scalar(select(UserRole.id).where(UserRole.role_id==r.id))); s.close(); sys.exit(0 if has_p else 2)"
if errorlevel 2 (
    echo.
    echo No Principal account found yet. Let's create your initial Principal Super Admin:
    python -m app.cli create-principal
    if errorlevel 1 (
        echo Principal creation failed.
        pause
        exit /b 1
    )
)

echo [4/5] Starting Backend API on http://127.0.0.1:8000 ...
start "RPSIT CONNECT Backend (Port 8000)" cmd /k "cd /d "%ROOT_DIR%\backend" && python -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000"

timeout /t 3 /nobreak >nul

echo [5/5] Starting Frontend & opening http://localhost:5173/ ...
cd /d "%ROOT_DIR%\frontend"
if not exist "node_modules" (
    echo Installing frontend packages first...
    call npm install
)
call npm run dev -- --open
