@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo 未找到 Node.js。请安装 Node.js 22.13 或更新版本，再双击启动。
  pause
  exit /b 1
)
if not exist "node_modules\vinext\package.json" (
  echo 尚未安装项目依赖。
  echo 请在此文件夹打开终端，执行 npm ci，然后重新启动。
  pause
  exit /b 1
)
if not exist "scripts\run-framework.mjs" (
  echo 未找到启动脚本，请保持此文件与项目源码在同一文件夹。
  pause
  exit /b 1
)
echo 正在启动云合文档，请等待终端显示本地地址。
echo 通常使用 http://127.0.0.1:5173 ，以实际显示的地址为准。
echo 启动后请保持本窗口打开；按 Ctrl+C 可停止服务。
echo.
node scripts/run-framework.mjs dev --hostname 127.0.0.1
echo.
echo 服务已停止。如有错误，请保留上方提示供排查。
pause
endlocal
