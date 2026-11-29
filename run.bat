@echo off
setlocal
cd /d "%~dp0"
set PORT=8090

where node >nul 2>nul
if %errorlevel%==0 (
  node tools\serve.mjs %PORT%
) else (
  echo Node.js not found - using PowerShell server.
  powershell -NoProfile -ExecutionPolicy Bypass -File tools\serve.ps1 -Port %PORT%
)
pause
