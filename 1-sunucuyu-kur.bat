@echo off
chcp 65001 >nul
title YASAN MT2 - Discord Sunucu Kurulumu
cd /d "%~dp0"

if not exist ".env" (
    echo ==============================================================
    echo   YASAN MT2 - Metin2 TR Discord Sunucu Kurulum Sihirbazi
    echo ==============================================================
    echo.
    set /p USER_TOKEN=1. Discord Bot Tokenini yapistir ve Enter'a bas: 
    set /p YT_URL=2. YouTube kanal linkin [Enter = https://youtube.com/@yasanmt2]: 
    set /p IG_HANDLE=3. Instagram kullanici adin [Enter = yasanmt2]: 
    if "%YT_URL%"=="" set YT_URL=https://youtube.com/@yasanmt2
    if "%IG_HANDLE%"=="" set IG_HANDLE=yasanmt2
    (
        echo DISCORD_TOKEN=%USER_TOKEN%
        echo GUILD_ID=
        echo YOUTUBE_URL=%YT_URL%
        echo YOUTUBE_CHANNEL_ID=
        echo INSTAGRAM_URL=https://instagram.com/%IG_HANDLE%
        echo INSTAGRAM_HANDLE=%IG_HANDLE%
        echo INSTAGRAM_RSS_URL=
        echo CHECK_INTERVAL_MINUTES=3
        echo TWITCH_URL=
        echo TIKTOK_URL=
        echo WEBHOOK_PORT=0
        echo WEBHOOK_SECRET=
    ) > .env
    echo.
    echo .env dosyasi olusturuldu! Sunucu kurulumu baslatiliyor...
    echo.
)

node setup.js
echo.
pause
