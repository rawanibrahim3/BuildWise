@echo off
rem BuildWise: one click starts the 8 agents, the server and opens the dashboard.
rem Put this file in the project root (next to requirements.txt) and double-click it.
cd /d "%~dp0"

rem Use the project's virtual environment if it is in this folder or one level up.
if exist ".venv\Scripts\activate.bat" (
  call ".venv\Scripts\activate.bat"
) else if exist "..\.venv\Scripts\activate.bat" (
  call "..\.venv\Scripts\activate.bat"
)

echo Starting the agents (each one opens in its own window, leave them open)...
call "buildwise_agents_split\agents_split\run_all.bat"
cd /d "%~dp0"

echo Waiting 15 seconds for the agents to load their data...
timeout /t 15 /nobreak >nul

start "" "http://127.0.0.1:8000/dashboard/"
echo Starting the server. Close this window (or press Ctrl+C) to stop it.
python -m uvicorn app.main:app --port 8000
pause
