@echo off
setlocal
set ROOT_DIR=%~dp0

echo ==^> Preparando Backend...
if not exist "%ROOT_DIR%backend\.venv" (
    python -m venv "%ROOT_DIR%backend\.venv"
    "%ROOT_DIR%backend\.venv\Scripts\pip" install -r "%ROOT_DIR%backend\requirements.txt"
)

echo ==^> Preparando Frontend...
if not exist "%ROOT_DIR%frontend\node_modules" (
    pushd "%ROOT_DIR%frontend"
    call npm install
    popd
)

echo ==^> Iniciando Backend y Frontend en ventanas separadas...
start "SocialBotGuard Backend" cmd /k "cd /d %ROOT_DIR%backend && .venv\Scripts\uvicorn main:app --reload --host 0.0.0.0 --port 8000"
start "SocialBotGuard Frontend" cmd /k "cd /d %ROOT_DIR%frontend && npm run dev"

echo.
echo SocialBotGuard iniciado:
echo   Frontend: http://localhost:3000
echo   Backend:  http://localhost:8000/docs
pause
