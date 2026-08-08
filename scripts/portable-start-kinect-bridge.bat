@echo off
setlocal EnableExtensions
title Drift Kinect v2 Bridge

echo ============================================================
echo  Drift Kinect v2 Bridge
echo  Started: %DATE% %TIME%
echo ============================================================
echo.

set "ROOT=%~dp0"
set "BRIDGE_DIR=%ROOT%kinect-bridge"
set "BRIDGE_EXE=%BRIDGE_DIR%\DriftKinectBridge.exe"

echo Install root: %ROOT%
echo Bridge folder: %BRIDGE_DIR%
echo.

if not exist "%BRIDGE_EXE%" (
    echo ERROR: DriftKinectBridge.exe not found.
    echo.
    echo On the build PC, run:
    echo   powershell -ExecutionPolicy Bypass -File scripts\copy-kinect-bridge.ps1
    echo.
    echo Then copy the kinect-bridge\ folder with Drift-portable to this PC.
    goto :fail
)

echo Launching: %BRIDGE_EXE%
echo.
echo The bridge should auto-start the Kinect and WebSocket when the window opens.
echo If it still says "not started", click Start near the top of the bridge window.
echo Then connect Drift to ws://127.0.0.1:8765/
echo.
start "" "%BRIDGE_EXE%"
echo Bridge started in a separate window.
echo.
pause
exit /b 0

:fail
echo.
pause
exit /b 1
