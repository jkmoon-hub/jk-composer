@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo.
echo  JK 작곡실을 시작합니다...  (이 창을 닫으면 종료돼요)
start "" "http://localhost:5757"
node server.js
pause
