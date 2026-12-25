@echo off
chcp 65001 >nul
setlocal EnableExtensions
title Coreles Installer - Local Mode

set "HERE=%~dp0"
set "ROOT=%~dp0.."
set "LANG=ru"
set "PORT=8080"
set "MODE=1"

pushd "%ROOT%"
if errorlevel 1 goto :fatal

echo.
echo  ============================================================
echo    Coreles Installer  -  Local Mode  demo
echo  ============================================================
echo.
echo  Select language / Выберите язык:
echo    [1] Русский
echo    [2] English
echo.
set "CH="
set /p "CH=> "
if "%CH%"=="2" set "LANG=en"
if "%CH%"=="1" set "LANG=ru"

echo.
call :msg "Режим: Local Mode — демонстрационная сборка без реальных серверов и сети." "Mode: Local Mode - demo build without real servers or network."
call :msg "Проект: %CD%" "Project: %CD%"
echo.
call :msg "Режим установки:" "Installation mode:"
echo    [1] Local Mode - сборка компонентов и запуск / rebuild components and launch
echo    [2] Local Mode - использовать готовую сборку / use existing build
echo    [3] Выход / Exit
set "MODE="
set /p "MODE=> "
if "%MODE%"=="3" goto :bye
if not "%MODE%"=="2" set "MODE=1"
echo.
call :msg "Шаг 1/5. Проверка окружения..." "Step 1/5. Checking environment..."

set "PATH=C:\Program Files\Go\bin;C:\Program Files\nodejs;%PATH%"
set "GOEXE="
where go >nul 2>&1 && set "GOEXE=go"
if not defined GOEXE if exist "C:\Program Files\Go\bin\go.exe" set "GOEXE=C:\Program Files\Go\bin\go.exe"
set "NODEEXE="
where node >nul 2>&1 && set "NODEEXE=node"
if not defined NODEEXE if exist "C:\Program Files\nodejs\node.exe" set "NODEEXE=C:\Program Files\nodejs\node.exe"
set "NPMEXE="
where npm.cmd >nul 2>&1 && set "NPMEXE=npm.cmd"
if not defined NPMEXE if exist "C:\Program Files\nodejs\npm.cmd" set "NPMEXE=C:\Program Files\nodejs\npm.cmd"

if defined GOEXE (echo   [OK] Go: & "%GOEXE%" version 2>nul) else (echo   [--] Go: not found / не найден)
if defined NODEEXE (echo   [OK] Node.js: & "%NODEEXE%" -v 2>nul) else (echo   [--] Node.js: not found / не найден)
if defined NPMEXE (echo   [OK] npm: & call "%NPMEXE%" -v 2>nul) else (echo   [--] npm: not found / не найден)
if exist "core\coreles-core.exe" (echo   [OK] Core binary: core\coreles-core.exe) else (echo   [--] Core binary: not built / не собран)
if exist "panel\dist\index.html" (echo   [OK] Panel build: panel\dist) else (echo   [--] Panel build: not built / не собран)
echo.

set "BUILD=1"
if "%MODE%"=="2" set "BUILD=0"
if "%BUILD%"=="0" goto :params

call :msg "Шаг 2/5. Сборка компонентов..." "Step 2/5. Building components..."
if not defined GOEXE goto :no_go
echo   [CORE] go build ./cmd/coreles-core
pushd core
"%GOEXE%" build -o coreles-core.exe ./cmd/coreles-core
set "RC=%ERRORLEVEL%"
popd
if not "%RC%"=="0" goto :build_failed
goto :panel_build
:no_go
call :msg "  Go не найден: шаг сборки ядра пропущен, используется готовый файл." "  Go not found: core build skipped, existing binary will be used."
:panel_build
echo   [PANEL] npm install + npm run build
if not defined NPMEXE goto :no_npm
pushd panel
if exist "node_modules" goto :deps_ok
call "%NPMEXE%" install --no-fund --no-audit
if errorlevel 1 set "RC=1" & goto :panel_fail
:deps_ok
call "%NPMEXE%" run build
set "RC=%ERRORLEVEL%"
popd
if not "%RC%"=="0" goto :build_failed
goto :params
:panel_fail
popd
goto :build_failed
:no_npm
call :msg "  npm не найден: шаг сборки панели пропущен, используется готовая сборка." "  npm not found: panel build skipped, existing build will be used."

:params
echo.
call :msg "Шаг 3/5. Параметры установки..." "Step 3/5. Installation parameters..."
set "PIN="
set /p "PIN=  API port / Порт API [8080]: "
if not "%PIN%"=="" set "PORT=%PIN%"
echo %PORT%| findstr /r "^[0-9][0-9]*$" >nul
if errorlevel 1 set "PORT=8080"
call :msg "  Порт: %PORT%" "  Port: %PORT%"
call :msg "  Данные: core\coreles-data.json / Панель: panel\dist" "  Data: core\coreles-data.json / Panel: panel\dist"

echo.
call :msg "Шаг 4/5. Установка компонентов..." "Step 4/5. Installing components..."
if not exist "core\coreles-core.exe" goto :missing
if not exist "panel\dist\index.html" goto :missing
> "%HERE%coreles.conf" echo PORT=%PORT%
call :msg "  [OK] Компоненты на месте, параметры сохранены в installer\coreles.conf" "  [OK] Components present, parameters saved to installer\coreles.conf"

echo.
call :msg "Шаг 5/5. Проверка результата..." "Step 5/5. Verifying result..."
powershell -NoProfile -Command "Get-Process coreles-core -ErrorAction SilentlyContinue | Stop-Process -Force" >nul 2>&1
start "Coreles Core" /min "%ROOT%\core\coreles-core.exe" -addr ":%PORT%" -data "%ROOT%\core\coreles-data.json" -web "%ROOT%\panel\dist"
powershell -NoProfile -Command "Start-Sleep -Milliseconds 1500"
powershell -NoProfile -ExecutionPolicy Bypass -Command "try { $h = Invoke-RestMethod 'http://localhost:%PORT%/api/v1/health'; $p = Invoke-WebRequest 'http://localhost:%PORT%/' -UseBasicParsing; if ($h.status -eq 'ok' -and $p.StatusCode -eq 200) { Write-Host ('  [OK] API health: ' + $h.status + ' / mode: ' + $h.mode + ' / panel HTTP ' + $p.StatusCode); exit 0 } else { Write-Host '  [FAIL] Health check returned unexpected values'; exit 1 } } catch { Write-Host ('  [FAIL] ' + $_.Exception.Message); exit 1 }"
set "RC=%ERRORLEVEL%"
powershell -NoProfile -Command "Get-Process coreles-core -ErrorAction SilentlyContinue | Stop-Process -Force" >nul 2>&1
if not "%RC%"=="0" goto :verify_failed
call :msg "  [OK] Проверка пройдена: ядро и панель отвечают на порту %PORT%." "  [OK] Verification passed: core and panel respond on port %PORT%."
echo.
call :msg "Установка завершена. Запустить Coreles Panel сейчас? [1] Да  [2] Нет" "Installation complete. Launch Coreles Panel now? [1] Yes  [2] No"
set "RUN="
set /p "RUN=> "
if "%RUN%"=="1" start "" "%HERE%run.bat"
popd
echo.
pause
exit /b 0

:missing
call :msg "  [ОШИБКА] Сборка не найдена: core\coreles-core.exe и/или panel\dist\index.html." "  [ERROR] Build not found: core\coreles-core.exe and/or panel\dist\index.html."
call :msg "  Установите Go и Node.js или выберите режим [1] для сборки." "  Install Go and Node.js or choose mode [1] to build."
popd
pause
exit /b 1

:verify_failed
call :msg "  [ОШИБКА] Проверка не пройдена. Возможно, порт %PORT% занят или ядро не запустилось." "  [ERROR] Verification failed. Port %PORT% may be busy or core did not start."
call :msg "  Запустите installer\run.bat и откройте http://localhost:%PORT%/ вручную." "  Run installer\run.bat and open http://localhost:%PORT%/ manually."
popd
pause
exit /b 1

:build_failed
call :msg "  [ОШИБКА] Сборка завершилась с ошибкой. Смотрите сообщения выше." "  [ERROR] Build failed. See messages above."
popd
pause
exit /b 1

:fatal
echo Cannot open project folder.
pause
exit /b 1

:bye
popd
exit /b 0

:msg
if /i "%LANG%"=="en" (echo   %~2) else (echo   %~1)
goto :eof
