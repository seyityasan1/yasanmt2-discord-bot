@echo off
chcp 65001 >nul
title YASAN MT2 - Canli Discord Botu (Rol, Ticket, Ses Odasi)
cd /d "%~dp0"

if not exist ".env" (
    echo .env dosyasi bulunamadi! Once 1-sunucuyu-kur.bat dosyasini calistir veya .env olustur.
    pause
    exit /b 1
)

echo YASAN MT2 Canli Botu baslatiliyor (Rol Butonlari, Ticket, Ozel Ses Odalari)...
echo.
node bot.js
echo.
pause
