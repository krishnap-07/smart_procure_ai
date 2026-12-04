@echo off
title SmartProcure ERP Launcher
echo Starting SmartProcure Backend (http://127.0.0.1:8000)...
start "SmartProcure Backend" cmd /k "cd /d "%~dp0backend" && .\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000"

echo Starting SmartProcure Frontend (http://localhost:3000)...
start "SmartProcure Frontend" cmd /k "cd /d "%~dp0frontend" && npm run dev"

timeout /t 3 /nobreak >nul
start "" "http://localhost:3000"
echo Both servers started!
