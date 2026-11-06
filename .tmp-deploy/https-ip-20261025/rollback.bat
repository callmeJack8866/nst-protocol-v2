@echo off
set "MODE=--check"
if "%~1"=="--apply" set "MODE=--apply"
python "%~dp0remote.py" "%~dp0rollback.sh" --arg=%MODE% --record rollback-user.json
set "RESULT=%ERRORLEVEL%"
echo Rollback mode: %MODE%, exit: %RESULT%
echo Use rollback.bat --apply to restore the original HTTP-only IP site configuration.
pause
exit /b %RESULT%
