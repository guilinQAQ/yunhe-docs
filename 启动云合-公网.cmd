@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

set "CF="
if exist "%~dp0tools\bin\cloudflared.exe" set "CF=%~dp0tools\bin\cloudflared.exe"
if not defined CF if exist "%~dp0tools\bin\cloudflared-2025.exe" set "CF=%~dp0tools\bin\cloudflared-2025.exe"
if not defined CF if exist "%~dp0..\tools\bin\cloudflared-2025.exe" set "CF=%~dp0..\tools\bin\cloudflared-2025.exe"
if not defined CF if exist "%~dp0..\tools\bin\cloudflared.exe" set "CF=%~dp0..\tools\bin\cloudflared.exe"
if not defined CF (
  for /f "delims=" %%c in ('where cloudflared 2^>nul') do if not defined CF set "CF=%%c"
)
if not defined CF (
  echo 未找到 cloudflared。请将 cloudflared.exe 放入当前目录的 tools\bin\ 文件夹，或安装 cloudflared 并加入系统 PATH。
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
rem 若 8787 已被其他进程占用则提示用户，避免误杀无关服务
netstat -ano | findstr ":8787 " | findstr "LISTENING" >nul 2>nul
if not errorlevel 1 (
  echo 检测到本机 8787 端口已被占用，请先关闭已有本地服务再重新运行。
  pause
  exit /b 1
)
echo 正在启动本地生产服务并记录进程 PID…
set "WORKER_PID="
for /f "usebackq delims=" %%p in (`powershell -NoProfile -Command "$p = Start-Process -FilePath 'node' -ArgumentList '--import','./scripts/sites-env.mjs','./node_modules/wrangler/bin/wrangler.js','dev','--config','dist/server/wrangler.json','--local','--persist-to','.wrangler/state','--ip','127.0.0.1','--inspector-port','0','--port','8787' -PassThru -WindowStyle Minimized; $p.Id"`) do set "WORKER_PID=%%p"
if not defined WORKER_PID (
  echo 启动本地服务失败。
  pause
  exit /b 1
)
echo 正在等待本地服务就绪（http://127.0.0.1:8787/login）…
set "READY=0"
for /l %%i in (1,1,30) do (
  powershell -NoProfile -Command "try { $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 'http://127.0.0.1:8787/login'; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }" >nul 2>nul
  if not errorlevel 1 (
    set "READY=1"
    goto :ready
  )
  timeout /t 1 /nobreak >nul
)
:ready
if not "%READY%"=="1" (
  echo 本地服务在 30 秒内未就绪，正在清理进程并退出。
  taskkill /PID %WORKER_PID% /T /F >nul 2>nul
  pause
  exit /b 1
)
echo.
echo 正在建立临时公网隧道（Cloudflare Quick Tunnel）…
echo 几秒后会出现 https://xxx.trycloudflare.com 形式的地址，把它发给同学即可。
echo 这个地址由 Cloudflare 提供、临时有效；关闭本窗口或按 Ctrl+C 后立即失效。
echo 提醒：公网可访问期间，任何拿到地址的人都能打开并注册账号，演示结束请关闭窗口。
echo.
"%CF%" tunnel --url http://127.0.0.1:8787 --no-autoupdate
echo.
echo 公网隧道已断开，正在停止本次启动的本地服务（PID %WORKER_PID%）…
taskkill /PID %WORKER_PID% /T /F >nul 2>nul
pause
endlocal
