@echo off
cd /d "%~dp0"
python --version
if errorlevel 1 (
  echo Python was not found. Open this folder in VS Code and check python --version.
  pause
  exit /b 1
)
if not exist ".venv\Scripts\python.exe" (
  python -m venv .venv
  if errorlevel 1 exit /b 1
)
".venv\Scripts\python.exe" -m pip install -r requirements.txt
if errorlevel 1 (
  echo Installation did not complete. Check the terminal output.
  pause
  exit /b 1
)
echo Open http://127.0.0.1:8000 in Chrome after startup completes. Press Ctrl+C to stop.
".venv\Scripts\python.exe" -m uvicorn server:app --port 8000
pause
