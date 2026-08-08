@echo off
setlocal EnableExtensions
title Drift Exhibition System (dev)

echo ============================================================
echo  Drift Exhibition System (development)
echo  Started: %DATE% %TIME%
echo ============================================================
echo.

set "ROOT=%~dp0"
echo Install root: %ROOT%
echo.

if not exist "%ROOT%package.json" (
    echo ERROR: package.json not found in %ROOT%
    goto :fail
)

echo Command: npm.cmd start
echo Working directory: %ROOT%
echo.
cd /d "%ROOT%"
npm.cmd start
set "EXIT_CODE=%ERRORLEVEL%"
echo.
echo ------------------------------------------------------------
if "%EXIT_CODE%"=="0" (
    echo Drift exited normally.
) else (
    echo Drift exited with error code %EXIT_CODE%.
)
echo ------------------------------------------------------------
echo.
pause
exit /b %EXIT_CODE%

:fail
pause
exit /b 1
