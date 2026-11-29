@echo off
cd /d "%~dp0"
if exist "runtime\node.exe" ("runtime\node.exe" stop.mjs) else (node stop.mjs)
pause
