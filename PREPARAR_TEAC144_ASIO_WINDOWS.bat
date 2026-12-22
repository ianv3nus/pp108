@echo off
setlocal
chcp 65001 >nul
title TEAC 144 Autonomo - Preparacion ASIO Windows x64

echo.
echo ============================================================
echo  TEAC 144 AUTONOMO - PREPARACION ASIO WINDOWS x64
echo ============================================================
echo  Iniciando comprobacion y preparacion automatica...
echo  No cierres esta ventana hasta ver el resultado final.
echo.

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0native\asio\scripts\prepare-asio-windows.ps1" -RepoRoot "%~dp0."
set "EXIT_CODE=%ERRORLEVEL%"

echo.
if "%EXIT_CODE%"=="0" (
  echo [LISTO] Proceso finalizado correctamente.
  echo Informe guardado en: "%~dp0TEAC144_ASIO_REPORTE_WINDOWS.txt"
) else if "%EXIT_CODE%"=="2" (
  echo [ACCION PENDIENTE] Falta el Steinberg ASIO SDK con licencia oficial.
  echo Lee las instrucciones simples mostradas arriba o en:
  echo "%~dp0TEAC144_ASIO_REPORTE_WINDOWS.txt"
) else (
  echo [ATENCION] El proceso no pudo completarse (codigo %EXIT_CODE%).
  echo Revisa la explicacion en lenguaje sencillo arriba o en:
  echo "%~dp0TEAC144_ASIO_REPORTE_WINDOWS.txt"
)

echo.
pause
exit /b %EXIT_CODE%
