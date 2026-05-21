@echo off
echo Starting NDS Text Editor Server...
start /B npm.cmd run dev > nul 2>&1

echo Waiting for server to initialize...
timeout /t 2 /nobreak > nul

echo Launching App...
start msedge --app=http://localhost:5173

exit
