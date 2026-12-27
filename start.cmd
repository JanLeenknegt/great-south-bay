@echo off
rem Runs the app on this computer at http://localhost:8080 (close this window to stop it).
cd /d "%~dp0"
start "" http://localhost:8080
call .\node.cmd scripts/serve.mjs
pause
