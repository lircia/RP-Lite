@echo off
setlocal
pushd "%~dp0" || exit /b 1

where node.exe >nul 2>&1 || goto :missing
where npm.cmd >nul 2>&1 || goto :missing

if not exist "node_modules\.bin\astro.cmd" (
  echo Installing dependencies...
  call npm.cmd ci --include=dev --no-audit --no-fund
  if errorlevel 1 goto :failed
)

call npm.cmd run local
if errorlevel 1 goto :failed
popd
exit /b 0

:missing
echo Install Node.js 24 LTS and make sure npm is on PATH.

:failed
popd
exit /b 1
