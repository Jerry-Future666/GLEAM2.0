@echo off
REM GLEAM - one-click local preview.
REM ASCII only on purpose, so the console codepage cannot corrupt the output.
REM
REM   preview.cmd              -> auto: start server + open default browser
REM   preview.cmd desktop      -> 1440x900 app window
REM   preview.cmd mobile       -> 390x844 app window (iPhone size)
REM   preview.cmd -Port 5000   -> use another port
REM   preview.cmd -LocalOnly   -> bind to 127.0.0.1 only, no LAN exposure
REM   preview.cmd -NoBrowser   -> do not open a browser
REM
REM Options can be combined: preview.cmd mobile -Port 5000

setlocal
chcp 65001 >nul 2>nul

set "PS=powershell.exe"
where pwsh >nul 2>nul && set "PS=pwsh.exe"

set "MODE=auto"
set "ARGS="

:parse
if "%~1"=="" goto run
if /I "%~1"=="desktop" set "MODE=desktop"
if /I "%~1"=="mobile" set "MODE=mobile"
if /I not "%~1"=="desktop" if /I not "%~1"=="mobile" set "ARGS=%ARGS% %1"
shift
goto parse

:run
"%PS%" -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\preview.ps1" -Window %MODE% %ARGS%
set "EXITCODE=%ERRORLEVEL%"

if not "%EXITCODE%"=="0" (
  echo.
  echo [gleam] preview exited with code %EXITCODE%.
  pause
)

endlocal & exit /b %EXITCODE%
