# 云合文档手机端（iOS / Android）

手机端使用 **Capacitor 9** 把同一套云合文档 Web 应用装进原生 iOS / Android 工程。应用启动时先打开内置的离线连接首页，由你选择云合服务地址；文档、表格、账号与实时协作仍由云合服务负责，手机壳本身不保存文档数据库。

![手机端连接首页](docs/mobile-launcher.png)

## 三种连接方式

### 1. 官方在线版（默认）

点击「连接在线版」打开 `https://docs.yunhe.workers.dev`。手机端第一次使用请先在登录页注册云端账号，云端账号与电脑桌面版的本地账号互相独立。

云端需要运行包含当前功能的最新版本。仓库已有 Cloudflare 部署脚本和 Wrangler 登录态时，在项目根目录执行 `npm run build` 后按 [README](README.md) 的 Cloudflare 部署说明发布；不要把 `.cloudflare-deploy.jsonc` 或任何凭据提交到仓库。

### 2. 连接电脑桌面版（局域网，同一 Wi-Fi）

1. 把电脑上的云合文档桌面版升级到 **0.3.0 或更高版本**，保持应用运行。
2. 在桌面版菜单栏点击 **文件 → 开启手机访问（局域网）**。应用会重新启动本地服务并弹出可供手机访问的地址，例如 `http://192.168.1.20:54321`。
3. 如果 Windows 防火墙弹出询问，请允许专用网络访问。
4. 手机与电脑连接同一个 Wi-Fi。在手机端「连接自己的服务地址」填入桌面版弹出的**完整地址和端口**，点击「连接此服务器」。
5. 手机现在访问的是电脑上的本地数据，可直接用桌面版已注册的账号登录。用完可在电脑的 **文件 → 关闭手机访问（局域网）** 关闭；关闭后服务恢复为仅 `127.0.0.1` 可访问。

注意：

- 仅在可信的局域网内开启。局域网 HTTP 不加密传输，且服务端要求正常登录鉴权；不要在公共 Wi-Fi 长期开启。
- 电脑睡眠、退出桌面版或防火墙拦截时，手机将无法访问。数据仍只保存在电脑上。
- 也可以通过环境变量 `YUNHE_DESKTOP_LAN=1` 在启动桌面应用时直接开启局域网监听。

### 3. 自部署服务

填写已部署的 HTTPS 站点根地址，例如 `https://docs.example.com`。桌面版及 Cloudflare Worker 都可以作为服务端。地址不要带 `/login`、`#` 等路径或参数；公网 HTTP 地址会被拒绝。

连接首页会记住最近最多 5 个服务器地址，支持再次打开或移除。由于启动页是本地页面，**完全关闭并重新打开应用**即可回到连接首页切换服务器；手机端的登录 Cookie 与文档列表由各自服务地址维护。

## 构建与安装

环境要求：Node.js 24（见 `.nvmrc`）、JDK 21、Android SDK（本地构建 Android 时）；iOS 原生构建需要 macOS + Xcode（Capacitor 9 最低支持 iOS 16）。Windows 可以生成并构建 Android，但无法本地编译 iOS。

### 同步 Web 启动页与原生插件

修改 `mobile/www/` 或升级 Capacitor 后执行：

```bash
npm ci
npm run mobile:sync:android   # 等价于 npx cap sync android
npm run mobile:sync:ios       # 在 macOS 上运行，生成 Swift Package 符号链接
```

`ios/App/CapApp-SPM/symlinks/` 是平台相关的 Swift Package 符号链接，在 Windows 上会被忽略；macOS 上执行 `npx cap sync ios` 会自动生成。`android/app/src/main/assets/public`、`ios/App/App/public` 是同步产物，也已被原生 `.gitignore` 忽略。

### Android

已提供可直接安装的调试签名 APK：

```text
release/mobile/YunheDocs-Android-0.3.0-debug.apk
```

把 APK 发送到 Android 手机（或在模拟器执行 `adb install -r <apk>`），允许安装未知来源应用后安装即可。调试签名只用于测试分发；上架应用商店需要自行生成 release keystore 并配置签名。

本地构建：

```bash
npm ci
npx cap sync android
# 当前电脑已配置 JDK 21 / Android SDK 环境变量时，推荐直接运行：
npm run mobile:build:android
# 或者进入原生工程手动构建：
cd android
./gradlew assembleDebug
# Windows cmd 使用：gradlew.bat assembleDebug
```

`npm run mobile:build:android` 会调用 Gradle 并把 APK 复制到 `release/mobile/YunheDocs-Android-<版本>-debug.apk`；当 Windows 项目路径含中文时，脚本会自动在 `C:\Users\Public\YunheDocsAndroidBuild` 暂存构建，绕开 Android Gradle Plugin 的非 ASCII 路径限制，完成后清理暂存并保留 APK。手动 Gradle 构建输出位于 `android/app/build/outputs/apk/debug/app-debug.apk`。也可安装 Android Studio，执行 `npm run mobile:open:android` 打开 `android/` 工程。原生包名为 `com.yunhedocs.mobile`，应用显示名为「云合文档」，已配置自适应图标和启动页，`minSdk 26`、`targetSdk/compileSdk 37`、`versionName 0.3.0`。

GitHub Actions 的 **Mobile builds → Android APK (debug)** 会在 `ubuntu-latest` 上使用 JDK 21 构建，artifact 名称为 `yunhe-docs-android-debug`。

### iOS

仓库包含完整的 Xcode 工程 `ios/App/App.xcodeproj`，包名 `com.yunhedocs.mobile`，最低 iOS 16，版本 `0.3.0`；图标、启动页与 `Info.plist` 已配置。

在有 Xcode 的 Mac 上：

```bash
npm ci
npx cap sync ios
npm run mobile:open:ios
```

在 Xcode 中选择模拟器即可运行。安装到真机需要 Apple 开发者签名：在 Target → Signing & Capabilities 选择自己的 Team，并把 Bundle Identifier 改成自己拥有的唯一标识（例如 `com.yourname.yunhedocs`），然后连接 iPhone 运行。未签名的模拟器包无法直接安装到零售 iPhone。

如果暂时没有 Mac，也可以直接在 iPhone Safari 打开最新部署的 HTTPS 在线版，点击「分享 → 添加到主屏幕」使用 PWA 图标；仓库已添加 `public/manifest.webmanifest`、Apple Touch Icon 与 Android 自适应图标。**PWA 添加到主屏幕依赖线上部署更新后的 Web 资源。**

GitHub Actions 的 **Mobile builds → iOS simulator build** 在 `macos-latest` 上执行 `npx cap sync ios` 与 `xcodebuild` 无签名模拟器编译，上传 `yunhe-docs-ios-simulator`（zip 内为 `.app`）。该产物用于验证编译，不是真机 IPA；真机/上架需配置 Apple 签名证书。

## 启动页与安全检查

- `mobile/www/` 是纯静态连接首页，不依赖网络即可打开；内置应用图标，不加载第三方脚本或字体。
- 只接受 `https://` 的任意站点，或 `http://localhost` / `127.*` / `10.*` / `192.168.*` / `172.16–31.*` / `::1` / `*.local` 等本机与局域网 HTTP 地址；地址必须为站点根地址，且不能包含用户名密码。
- Android `server.cleartext=true` 允许连接本地局域网 HTTP 服务；iOS `NSAllowsArbitraryLoadsInWebContent` + `NSAllowsLocalNetworking` 仅允许 WebView 内容加载局域网服务。公网请始终使用 HTTPS。
- 应用无原生插件扩展，由系统 WebView 承载同一套网页；输入框、摄像头等仅使用网页自身能力。更多地址仍由用户显式输入，不自动发现局域网设备。

## 重新生成原生资源

应用图标源为 `assets/logo.png` 与 `build/icon.png`。修改品牌图标后可重新生成 Android/iOS 图标和启动图：

```bash
npx capacitor-assets generate --android --ios \
  --iconBackgroundColor '#215c49' \
  --iconBackgroundColorDark '#215c49' \
  --splashBackgroundColor '#f2f6ef' \
  --splashBackgroundColorDark '#132a20'
```

PWA 图标位于 `public/icons/`，清单位于 `public/manifest.webmanifest`，由 `app/layout.tsx` 的 metadata 引用。
