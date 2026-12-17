@echo off
cd /d "%~dp0"
where node >nul 2>nul
if not errorlevel 1 (
 node local.mjs --open
) else (
 for /f "delims=" %%i in ('powershell -NoProfile -Command "(Get-AppxPackage OpenAI.Codex* | Where-Object { Test-Path (Join-Path $_.InstallLocation 'dependencies\node\bin\node.exe') } | Select-Object -First 1).InstallLocation"') do if exist "%%i\dependencies\node\bin\node.exe" "%%i\dependencies\node\bin\node.exe" local.mjs --open
)
pause
