@echo off
cd /d "%~dp0"
if exist "runtime\node.exe" ("runtime\node.exe" launch.mjs) else (node launch.mjs)
pause
