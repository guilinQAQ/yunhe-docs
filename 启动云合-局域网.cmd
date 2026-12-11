@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo 未找到 Node.js。请安装 Node.js 22.13 或更新版本后再试。
  pause
  exit /b 1
)
if not exist "node_modules\vinext\package.json" (
  echo 尚未安装项目依赖。请在此文件夹打开终端，执行 npm ci 后再启动。
  pause
  exit /b 1
)
echo 正在以局域网模式启动云合文档，请稍等…
node scripts/lan-address.mjs 5173
echo 启动后浏览器打开本机地址 http://127.0.0.1:5173 ，同学打开上面列出的局域网地址。
echo 保持本窗口打开；按 Ctrl+C 可停止服务。
echo.
node scripts/run-framework.mjs dev --hostname 0.0.0.0 --strictPort
echo.
echo 服务已停止。如有错误，请保留上方提示供排查。
pause
endlocal
