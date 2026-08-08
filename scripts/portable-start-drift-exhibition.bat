@echo off
REM Launch Drift directly in exhibition (fullscreen) mode.
REM Use start-drift.bat for setup / admin on the exhibition PC.
set DRIFT_EXHIBITION=1
call "%~dp0start-drift.bat"
