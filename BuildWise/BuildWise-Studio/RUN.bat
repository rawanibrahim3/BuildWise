@echo off
rem Reopen inside a window that never closes by itself, so errors stay visible
if "%~1"=="" (
  cmd /k ""%~f0" run"
  exit /b
)
cd /d "%~dp0"
set "PATH=%ProgramFiles%\nodejs;%PATH%"
if not exist package.json (
  echo Put RUN.bat inside the BuildWise-Studio folder, next to package.json.
  goto :eof
)
if not exist .env copy .env.example .env >nul
if not exist node_modules\vite (
  echo Installing libraries, please wait...
  call npm install --legacy-peer-deps
)
echo Starting BuildWise... keep this window open.
start "" /b powershell -NoProfile -WindowStyle Hidden -Command "for($i=0;$i -lt 90;$i++){try{Invoke-WebRequest http://localhost:3000 -UseBasicParsing -TimeoutSec 2 | Out-Null; Start-Process http://localhost:3000; break}catch{Start-Sleep 2}}"
call npm run dev
