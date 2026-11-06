@echo off
set "MODE=--check"
if "%~1"=="--apply" set "MODE=--apply"
python "%~dp0../https-ip-20261025/remote.py" "%~dp0../https-ip-20261025/rollback-email-resend.sh" --arg=%MODE% --record rollback-email-resend-user.json
set "RESULT=%ERRORLEVEL%"
echo Rollback exit: %RESULT%
pause
exit /b %RESULT%
