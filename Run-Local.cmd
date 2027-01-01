@echo off
setlocal
pushd "%~dp0" || exit /b 1

where node.exe >nul 2>&1 || goto :missing
where npm.cmd >nul 2>&1 || goto :missing

if not exist "node_modules\.bin\astro.cmd" goto :install
if not exist "node_modules\wrangler\bin\wrangler.js" goto :install
goto :run

:install
echo Installing core dependencies and local Wrangler only...
call npm.cmd ci --omit=dev --no-audit --no-fund
if errorlevel 1 goto :failed
call npm.cmd install --omit=dev --no-save --package-lock=false --no-audit --no-fund wrangler@4.159.0
if errorlevel 1 goto :failed

:run
set "RP_HTTP_PORT=12423"
echo Starting RP Lite at http://127.0.0.1:12423
echo Local preview password: master-users
call npm.cmd run local
if errorlevel 1 goto :failed
popd
exit /b 0

:missing
echo Install Node.js 24 LTS and make sure node.exe and npm.cmd are on PATH.

:failed
popd
exit /b 1
