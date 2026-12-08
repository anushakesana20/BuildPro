@echo off
REM One-time setup: creates .venv and installs packages
python -m venv .venv
call .venv\Scripts\activate
pip install -r requirements.txt
pause
