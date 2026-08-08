@echo off
setlocal EnableExtensions
title Drift Kinect v2 Bridge

set "ROOT=%~dp0"
set "BRIDGE_EXE=%ROOT%kinect-bridge\DriftKinectBridge.exe"

if exist "%BRIDGE_EXE%" (
    start "" "%BRIDGE_EXE%"
    exit /b 0
)

echo ERROR: %BRIDGE_EXE% not found.
echo.
echo Run on the build PC:
echo   powershell -ExecutionPolicy Bypass -File scripts\copy-kinect-bridge.ps1
echo.
pause
exit /b 1
