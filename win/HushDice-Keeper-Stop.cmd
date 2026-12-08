@echo off
rem Stops the HushDice keeper and saves the PM2 list.
wsl -d Ubuntu -- bash -lc "pm2 stop hushdice-keeper && pm2 save"
pause
