import type { CapacitorConfig } from "@capacitor/cli";

// Hybrid mobile shell: a bundled, offline connection page chooses which
// deployed 云合文档 web service to open. All document data stays on that service.
const config: CapacitorConfig = {
  appId: "com.yunhedocs.mobile",
  appName: "云合文档",
  webDir: "mobile/www",
  server: {
    // The launcher intentionally navigates to the official HTTPS site or to a
    // user-managed server on a private network.
    allowNavigation: ["*"],
    cleartext: true,
  },
  android: {
    backgroundColor: "#f2f6ef",
  },
  ios: {
    backgroundColor: "#f2f6ef",
    contentInset: "automatic",
  },
};

export default config;
