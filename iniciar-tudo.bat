@echo off
chcp 65001 >nul
title Iniciar Painel Minecraft

REM ============================================================
REM   EDITE APENAS O DOMINIO ABAIXO (o resto ja esta configurado)
REM ============================================================
set BACKEND_DIR=C:\Users\PC\Desktop\meu-backend
set NGROK_DIR=C:\Users\PC\Desktop\site

REM Pegue esse dominio fixo e gratuito em:
REM https://dashboard.ngrok.com -> Gateway / Universal Gateway -> Domains
REM Formato: algo-assim.ngrok-free.dev
set NGROK_DOMAIN=seu-dominio-fixo.ngrok-free.dev
REM ============================================================

echo Iniciando backend do painel...
start "Backend - Painel Minecraft" cmd /k "cd /d "%BACKEND_DIR%" && node server.js"

echo Aguardando o backend subir...
timeout /t 3 /nobreak >nul

echo Iniciando ngrok com dominio fixo...
start "Ngrok - Tunel" cmd /k "cd /d "%NGROK_DIR%" && ngrok.exe http 3000 --url=https://%NGROK_DOMAIN%"

echo Aguardando o tunel subir...
timeout /t 4 /nobreak >nul

echo.
echo Tudo iniciado! Seu link fixo e: contend-suggest-dynamite.ngrok-free.dev
echo Configure essa URL UMA VEZ no site, em "Configurar conexao".
echo Como o dominio e fixo, voce nao precisa mais trocar isso depois.
echo.
pause
