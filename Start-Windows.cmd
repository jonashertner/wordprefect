@echo off
setlocal
cd /d "%~dp0"
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 22 ? 0 : 1)" 2>nul
if errorlevel 1 (
 echo Install the LTS version of Node.js 22 or newer from https://nodejs.org/ and open this file again.
 pause
 exit /b 1
)
node dist\wordprefect-live.mjs
if errorlevel 1 pause
