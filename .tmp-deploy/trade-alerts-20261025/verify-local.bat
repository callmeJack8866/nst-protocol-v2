@echo off
cd /d "%~dp0"
node verify.cjs
set "RESULT=%ERRORLEVEL%"
echo Verification exit: %RESULT%
pause
exit /b %RESULT%
