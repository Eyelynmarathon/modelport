@echo off
setlocal
cd /d "%~dp0"
title ModelPort Local Server

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found. Install Node.js 24 or later first.
  pause
  exit /b 1
)

echo Starting ModelPort...
echo Keep this window open while using the website.
echo.
call npm run local

echo.
echo ModelPort has stopped.
pause
