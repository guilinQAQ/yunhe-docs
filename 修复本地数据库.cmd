@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
echo 云合文档 · 本地数据库修复
echo.
echo 请先关闭正在运行云合文档的终端窗口（按 Ctrl+C 或直接关闭），再继续。
pause
set "DIR=.wrangler\state\v3\d1\miniflare-D1DatabaseObject"
if not exist "%DIR%\metadata.sqlite" (
  echo 没有找到需要修复的元数据文件，无需处理。
  pause
  exit /b 0
)
if not exist ".wrangler\backups" mkdir ".wrangler\backups"
move /y "%DIR%\metadata.sqlite" ".wrangler\backups\" >nul 2>nul
move /y "%DIR%\metadata.sqlite-shm" ".wrangler\backups\" >nul 2>nul
move /y "%DIR%\metadata.sqlite-wal" ".wrangler\backups\" >nul 2>nul
echo 已把本地 D1 元数据移到 .wrangler\backups\，业务数据文件没有改动。
echo 现在重新双击 启动云合.cmd 即可（服务会自动重建元数据）。
pause
endlocal
