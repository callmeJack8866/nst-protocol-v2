@echo off
setlocal
set "mode=--check"
if /I "%~1"=="--apply" set "mode=--apply"
if not "%~1"=="" if /I not "%~1"=="%mode%" exit /b 2
set "ops=%~dp0..\https-ip-20261025"
python "%ops%\remote.py" "%ops%\rollback-initial-window-246-20261112.sh" --record rollback-initial-window-246-20261112.json --arg=%mode%
exit /b %ERRORLEVEL%
