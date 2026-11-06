@echo off
setlocal
cd /d "%~dp0\..\.."
set "mode=--check"
if "%~1"=="--apply" set "mode=--apply"
python .tmp-deploy\https-ip-20261025\remote.py .tmp-deploy\https-ip-20261025\rollback-publication-validation.sh --record rollback-publication-validation-20261104.json --arg=%mode%
exit /b %errorlevel%
