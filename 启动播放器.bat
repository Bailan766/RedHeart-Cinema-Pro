@echo off
chcp 65001 >nul
title 红心 Cinema Pro — 次世代流光播放器
cd /d "%~dp0"
echo 正在启动红心 Cinema Pro 本地加密直连服务...
start "" "http://127.0.0.1:8899"
python server.py
pause
