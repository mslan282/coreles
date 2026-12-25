@echo off
chcp 65001 >nul
setlocal EnableExtensions
set "HERE=%~dp0"
set "ROOT=%~dp0.."
set "PORT=8080"
if exist "%HERE%coreles.conf" for /f "usebackq tokens=1,* delims==" %%a in ("%HERE%coreles.conf") do if /i "%%a"=="PORT" set "PORT=%%b"

if not exist "%ROOT%\core\coreles-core.exe" goto :missing
if not exist "%ROOT%\panel\dist\index.html" goto :missing

echo.
echo  Coreles Panel - Local Mode  DEMO
echo  Panel: http://localhost:%PORT%/
echo  API:   http://localhost:%PORT%/api/v1/health
echo  Core window is started minimized. Close it to stop the server.
echo.
powershell -NoProfile -Command "Get-Process coreles-core -ErrorAction SilentlyContinue | Stop-Process -Force" >nul 2>&1
start "Coreles Core" /min "%ROOT%\core\coreles-core.exe" -addr ":%PORT%" -data "%ROOT%\core\coreles-data.json" -web "%ROOT%\panel\dist"
powershell -NoProfile -Command "Start-Sleep -Milliseconds 1500"
start "" "http://localhost:%PORT%/"
exit /b 0

:missing
echo  Components not found. Run installer\install.bat first.
echo  Не найдены собранные компоненты: core\coreles-core.exe и panel\dist\index.html.
pause
exit /b 1
