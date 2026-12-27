@echo off
rem Runs Node. If Node is not installed, borrows the copy inside VS Code.
setlocal
for %%N in (node.exe) do if not "%%~$PATH:N"=="" ( "%%~$PATH:N" %* & exit /b )
set "CODE=%LOCALAPPDATA%\Programs\Microsoft VS Code\Code.exe"
if not exist "%CODE%" ( echo Install Node from https://nodejs.org and try again. & exit /b 1 )
set ELECTRON_RUN_AS_NODE=1
"%CODE%" %*
