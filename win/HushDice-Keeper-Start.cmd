@echo off
rem Starts (or restarts) the HushDice keeper under PM2 in WSL and saves the PM2 list.
wsl -d Ubuntu --cd /mnt/c/Github/hushdice -- bash -lc "pm2 startOrRestart keeper/ecosystem.config.cjs && pm2 save && pm2 logs hushdice-keeper --lines 20 --nostream"
pause
