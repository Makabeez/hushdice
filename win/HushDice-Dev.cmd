@echo off
rem Starts the HushDice frontend dev server in WSL and opens it in your browser.
start "" http://localhost:5173
wsl -d Ubuntu --cd /mnt/c/Github/hushdice/frontend -- bash -lc "npm run dev"
