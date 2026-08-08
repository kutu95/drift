@echo off
setlocal EnableExtensions
title Drift Exhibition System

echo ============================================================
echo  Drift Exhibition System
echo  Started: %DATE% %TIME%
echo ============================================================
echo.
echo  DO NOT open app\dist\index.html in Chrome or Edge.
echo  That file is only a shell — run THIS batch file instead.
echo.

set "ROOT=%~dp0"
set "APP_DIR=%ROOT%app"
set "ELECTRON=%ROOT%runtime\electron\electron.exe"

REM Exhibition PCs often log harmless GPU warnings; disable GPU by default for reliability.
if not defined DRIFT_ELECTRON_ARGS (
    set "DRIFT_ELECTRON_ARGS=--disable-gpu --disable-gpu-sandbox --disable-direct-composition"
)

echo [1/4] Install root:
echo       %ROOT%
echo.

echo [2/4] Checking app folder...
if not exist "%APP_DIR%\package.json" (
    echo ERROR: Missing %APP_DIR%\package.json
    echo        Run scripts\assemble-portable.ps1 on the build PC first.
    goto :fail
)
if not exist "%APP_DIR%\dist\index.html" (
    echo ERROR: Missing %APP_DIR%\dist\index.html
    echo        Copy the full app\ folder from a fresh portable build.
    goto :fail
)
set "ASSET_OK=0"
for %%F in ("%APP_DIR%\dist\assets\index-*.js") do set "ASSET_OK=1"
if "%ASSET_OK%"=="0" (
    echo ERROR: Missing %APP_DIR%\dist\assets\index-*.js
    echo        The app\ copy is incomplete — recopy from the build PC.
    goto :fail
)
if not exist "%APP_DIR%\dist-electron\main\main.js" (
    echo ERROR: Missing %APP_DIR%\dist-electron\main\main.js
    goto :fail
)
echo       OK: app payload found
echo.

echo [3/4] Checking Electron runtime...
if not exist "%ELECTRON%" (
    echo ERROR: Missing Electron runtime at:
    echo        %ELECTRON%
    echo        Copy runtime\electron from a full Drift-portable install.
    goto :fail
)
echo       OK: %ELECTRON%
echo.

echo [4/4] Launching...
echo       cd /d "%APP_DIR%"
cd /d "%APP_DIR%"
if errorlevel 1 (
    echo ERROR: Could not change to app directory.
    goto :fail
)
echo       Working directory: %CD%
echo.
echo Command:
echo   "%ELECTRON%" . %DRIFT_ELECTRON_ARGS%
echo.
echo Note: lines like GetGpuDriverOverlayInfo are often harmless warnings.
echo       If the window is blank, run:  set DRIFT_DEVTOOLS=1  then start again.
echo.
"%ELECTRON%" . %DRIFT_ELECTRON_ARGS%
set "EXIT_CODE=%ERRORLEVEL%"
echo.
echo ------------------------------------------------------------
if "%EXIT_CODE%"=="0" (
    echo Drift exited normally.
) else (
    echo Drift exited with error code %EXIT_CODE%.
    echo If the window stayed blank, copy a fresh app\ folder from the build PC.
)
echo ------------------------------------------------------------
echo.
pause
exit /b %EXIT_CODE%

:fail
echo.
echo ------------------------------------------------------------
echo Startup failed. Press any key to close.
echo ------------------------------------------------------------
pause >nul
exit /b 1
