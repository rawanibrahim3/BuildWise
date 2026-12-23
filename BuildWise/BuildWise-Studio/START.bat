@echo off
cd /d "%~dp0"
set "PATH=%ProgramFiles%\nodejs;%PATH%"
echo BuildWise log > log.txt
if not exist package.json goto nofolder
if not exist .env copy .env.example .env >nul
if exist node_modules\vite goto run
echo Installing libraries, please wait...
call npm install --legacy-peer-deps >> log.txt 2>&1

:run
echo.
echo BuildWise is running. DO NOT close this window.
echo The browser will open by itself.
start "" /min powershell -NoProfile -Command "for($i=0;$i -lt 90;$i++){try{Invoke-WebRequest http://localhost:3000 -UseBasicParsing -TimeoutSec 2 | Out-Null; Start-Process http://localhost:3000; break}catch{Start-Sleep 2}}"
call npm run dev >> log.txt 2>&1
goto stopped

:nofolder
echo package.json not found. Extract the zip, then put START.bat inside BuildWise-Studio. >> log.txt

:stopped
echo The project stopped. Opening the log...
start notepad log.txt
pause
