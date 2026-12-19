@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo Install Node.js and run npm install first. & pause & exit /b 1)
node tools/build-static.mjs || (pause & exit /b 1)
node local.mjs --open
pause
