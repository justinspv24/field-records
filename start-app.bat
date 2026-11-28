@echo off
rem Builds the dashboard as an installable app and opens it in the browser.
rem In Chrome or Edge, click "Install app" on the page to put it on the desktop and taskbar.
cd /d "%~dp0"
echo Installing packages (the first time takes a minute)...
call npm install --no-audit --no-fund
echo Building the app...
call npm run build
if errorlevel 1 (
  echo The build failed, so the app was not started. Read the messages above.
  pause
  exit /b 1
)
echo Starting the app on http://localhost:4173 - close this window to stop it.
call npx vite preview --open
pause
