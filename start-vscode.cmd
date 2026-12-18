@echo off
setlocal
cd /d "%~dp0"
set "MORPH_PORT=8789"
if exist ".venv\Scripts\python.exe" (
  ".venv\Scripts\python.exe" -B server.py
  exit /b
)
rem Optional: local-python.cmd (not in the repository) can set MORPH_PYTHON for this computer.
if exist "local-python.cmd" call "local-python.cmd"
if defined MORPH_PYTHON if exist "%MORPH_PYTHON%" (
  "%MORPH_PYTHON%" -B server.py
  exit /b
)
call "Start MORPH.cmd"
