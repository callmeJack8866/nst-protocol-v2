@echo off
setlocal
cd /d "%~dp0\..\.."
set "mode=--check"
if "%~1"=="--apply" set "mode=--apply"
python .tmp-deploy\https-ip-20261025\remote.py .tmp-deploy\https-ip-20261025\rollback-alerts243-20261108.sh --record rollback-alerts243-20261108.json --arg=%mode%
exit /b %errorlevel%
