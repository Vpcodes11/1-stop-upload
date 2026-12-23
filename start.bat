@echo off
REM Windows launcher: double-click this file
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Get the LTS version from https://nodejs.org, then run this again.
  pause
  exit /b 1
)
if not exist node_modules call npm install --omit=dev
node server.js
pause
