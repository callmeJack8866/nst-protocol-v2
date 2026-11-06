@echo off
set "MODE=--check"
if "%~1"=="--apply" set "MODE=--apply"
python "%~dp0../https-ip-20261025/remote.py" "%~dp0../https-ip-20261025/rollback-alerts-web.sh" --arg=%MODE% --record rollback-alerts-web-user.json
set "RESULT=%ERRORLEVEL%"
echo Web rollback mode: %MODE%, exit: %RESULT%
pause
exit /b %RESULT%
