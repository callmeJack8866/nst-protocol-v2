@echo off
setlocal
cd /d "%~dp0\..\.."
set "INITIAL_MARGIN_MODE=rollback-check"
if "%~1"=="--apply" set "INITIAL_MARGIN_MODE=rollback"
call npx.cmd hardhat run .tmp-deploy\initial-margin-target-20261104\chain-release.ts --network bscTestnet --no-compile
if errorlevel 1 exit /b %errorlevel%
set "mode=--check"
if "%~1"=="--apply" set "mode=--apply"
python .tmp-deploy\https-ip-20261025\remote.py .tmp-deploy\https-ip-20261025\rollback-initial-margin-target-service.sh --record rollback-initial-margin-target-service-20261104.json --arg=%mode%
if errorlevel 1 exit /b %errorlevel%
python .tmp-deploy\https-ip-20261025\remote.py .tmp-deploy\https-ip-20261025\rollback-initial-margin-target-web.sh --record rollback-initial-margin-target-20261104.json --arg=%mode%
exit /b %errorlevel%
