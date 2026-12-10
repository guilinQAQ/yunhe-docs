@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
set "CF=%~dp0..\tools\bin\cloudflared-2025.exe"
if not exist "%CF%" set "CF=%~dp0..\tools\bin\cloudflared.exe"
if not exist "%CF%" (
  echo 未找到 cloudflared.exe，请先参考使用说明下载 cloudflared 到 work\tools\bin 目录。
  pause
  exit /b 1
)
if not exist "node_modules\vinext\package.json" (
  echo 尚未安装项目依赖，请先执行 npm ci。
  pause
  exit /b 1
)
if not exist "dist\server\wrangler.json" (
  echo 首次使用需要先构建，请稍等…
  node scripts/run-framework.mjs build
  if errorlevel 1 (
    echo 构建失败，请查看上方提示。
    pause
    exit /b 1
  )
)
rem 结束占用 8787 的旧服务，避免端口冲突
for /f "tokens=5" %%p in ('netstat -ano ^| findstr ":8787" ^| findstr "LISTENING"') do taskkill /PID %%p /F >nul 2>nul
start "云合文档-本地服务" cmd /c "node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js dev --config dist/server/wrangler.json --local --persist-to .wrangler/state --ip 127.0.0.1 --inspector-port 0 --port 8787"
echo 正在启动本地服务，请稍等…
timeout /t 12 /nobreak >nul
echo.
echo 正在建立临时公网隧道（Cloudflare Quick Tunnel）…
echo 几秒后会出现 https://xxx.trycloudflare.com 形式的地址，把它发给同学即可。
echo 这个地址由 Cloudflare 提供、临时有效；关闭本窗口后立即失效，重新启动会得到新地址。
echo 提醒：公网可访问期间，任何拿到地址的人都能打开并注册账号，演示结束请关闭窗口。
echo.
"%CF%" tunnel --url http://127.0.0.1:8787 --no-autoupdate
echo.
echo 公网隧道已断开，本地服务窗口可以手动关闭。
pause
endlocal
