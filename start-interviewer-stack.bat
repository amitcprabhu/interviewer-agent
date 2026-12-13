@echo off
set "ROOT=%~dp0"
if not exist "%ROOT%.venv\Scripts\python.exe" (
  echo Python dependencies are not installed. Run:
  echo py -3.13 -m venv .venv
  echo .venv\Scripts\python.exe -m pip install -r requirements.txt
  exit /b 1
)
start "Interviewer AI service" cmd /k "cd /d ""%ROOT%"" && "".venv\Scripts\python.exe"" -m uvicorn ai_service.app:app --host 127.0.0.1 --port 8000"
start "AI Interviewer" cmd /k "cd /d ""%ROOT%"" && npm.cmd run interviewer"
