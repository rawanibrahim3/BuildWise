@echo off
cd /d "%~dp0"
if not "%BUILDWISE_LIVE_REFRESH%"=="0" start "live-refresh" /b cmd /c "python ..\..\tools\refresh_live_data.py > live_refresh.log 2>&1"
start "property" /d "property_agent" cmd /k python -m uvicorn main:app --port 9101
start "investment" /d "investment_agent" cmd /k python -m uvicorn main:app --port 9102
start "planning" /d "planning_agent" cmd /k python -m uvicorn main:app --port 9103
start "workforce" /d "workforce_agent" cmd /k python -m uvicorn main:app --port 9104
start "budget" /d "budget_agent" cmd /k python -m uvicorn main:app --port 9105
start "risk" /d "risk_agent" cmd /k python -m uvicorn main:app --port 9106
start "material" /d "material_agent" cmd /k python -m uvicorn main:app --port 9107
start "report" /d "report_agent" cmd /k python -m uvicorn main:app --port 9108
