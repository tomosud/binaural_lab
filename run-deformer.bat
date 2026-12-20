@echo off
cd /d "%~dp0"
if not exist .deformer-venv\Scripts\python.exe (
  echo See tools\deformer\README.md for setup.
  pause
  exit /b 1
)
.deformer-venv\Scripts\python.exe tools\deformer\server.py %*
pause
