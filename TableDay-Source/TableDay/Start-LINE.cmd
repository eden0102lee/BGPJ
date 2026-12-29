@echo off
setlocal
cd /d "%~dp0"
where node.exe >nul 2>nul
if errorlevel 1 goto neednode
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>18||a===18&&b>=18?0:1)"
if errorlevel 1 goto neednode
node line-setup.mjs --open
if errorlevel 1 pause
exit /b
:neednode
echo Please install Node.js 22 or 24 from https://nodejs.org/ and run Start-LINE.cmd again.
pause
exit /b 1
