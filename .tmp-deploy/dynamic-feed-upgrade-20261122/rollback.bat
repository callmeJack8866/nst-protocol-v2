@echo off
setlocal
cd /d "%~dp0..\.."
set "NST_FEED_UPGRADE_STEP=rollback-check"
if "%~1"=="" goto check
if /I not "%~1"=="--apply" exit /b 2
set "NST_FEED_UPGRADE_STEP=rollback-apply"
set "NST_FEED_CHAIN97_ROLLBACK=restore-previous-feed-runtime"
node node_modules/hardhat/internal/cli/bootstrap.js run --no-compile --network bscTestnet "%~dp0upgrade.cjs"
exit /b %ERRORLEVEL%
:check
node "%~dp0read-latest.cjs" --rollback-check
exit /b %ERRORLEVEL%
