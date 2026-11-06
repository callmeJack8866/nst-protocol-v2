@echo off
set "MODE=--check"
if "%~1"=="--apply" set "MODE=--apply"
python "%~dp0../https-ip-20261025/remote.py" "%~dp0../https-ip-20261025/rollback-tg-button.sh" --arg=%MODE% --record rollback-tg-button-user.json
set "RESULT=%ERRORLEVEL%"
echo Rollback exit: %RESULT%
pause
exit /b %RESULT%
