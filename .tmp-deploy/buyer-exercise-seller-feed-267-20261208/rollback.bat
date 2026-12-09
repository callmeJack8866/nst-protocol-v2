@echo off
setlocal
if /I "%~1"=="--local-check" goto localcheck
set "mode=--check"
if /I "%~1"=="--apply" set "mode=--apply"
if not "%~1"=="" if /I not "%~1"=="%mode%" exit /b 2
set "ops=%~dp0..\https-ip-20261025"
python "%ops%\remote.py" "%ops%\rollback-buyer-exercise-seller-feed-267-20261208.sh" --record rollback-buyer-exercise-seller-feed-267-20261208.json --arg=%mode%
exit /b %ERRORLEVEL%

:localcheck
node "%~dp0release.cjs" --check-local-rollback
exit /b %ERRORLEVEL%
