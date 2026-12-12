import handler from "vinext/server/fetch-handler";
import { resolveRealtimePrincipal } from "./realtime-auth";
import { applySecurityHeaders, isTrustedOrigin } from "../app/server/auth-guard";

const worker = {
  async fetch(request: Request, env: Cloudflare.Env, ctx: ExecutionContext) {
    // WebSocket 升级必须在 Worker 入口直接交给 Durable Object；App Router
    // 的普通 fetch 管线不适合处理 101 响应。
    const url = new URL(request.url);
    const realtime = /^\/api\/realtime\/([0-9a-f-]{36})$/i.exec(url.pathname);
    if (realtime && request.headers.get("Upgrade")?.toLowerCase() === "websocket") {
      if (!isTrustedOrigin(request)) return new Response("Forbidden", { status: 403 });
      const principal = await resolveRealtimePrincipal(request, env, realtime[1]);
      if (!principal) return new Response("Unauthorized", { status: 401 });
      if (!env.REALTIME) return new Response("Realtime unavailable", { status: 503 });
      const stub = env.REALTIME.get(env.REALTIME.idFromName(realtime[1]));
      const headers = new Headers(request.headers);
      headers.set("x-yunhe-role", principal.role);
      headers.set("x-yunhe-user-id", principal.userId);
      return stub.fetch(new Request(request, { headers }));
    }
    const response = await handler.fetch(request, env, ctx);
    return applySecurityHeaders(response, request);
  },
};

export default worker;

export { RealtimeHub } from "./realtime";

// 保留最小占位导出以兼容线上 Cloudflare Durable Object 迁移历史（pdf-queue-v1）。
export { PdfQueue } from "./pdf-queue";
