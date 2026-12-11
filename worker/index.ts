import handler from "vinext/server/fetch-handler";
import { runWithConnectorBinding } from "../lib/connector-context";
import type { ConnectorBinding } from "../lib/connector-contract.mjs";
import { resolveRealtimeRole } from "./realtime-auth";
import { isTrustedOrigin } from "../app/server/auth-guard";

const worker = {
  async fetch(request: Request, env: Cloudflare.Env, ctx: ExecutionContext<{ CONNECTORS?: ConnectorBinding }>) {
    // WebSocket 升级必须在 Worker 入口直接交给 Durable Object；App Router
    // 的普通 fetch 管线不适合处理 101 响应。
    const url = new URL(request.url);
    const realtime = /^\/api\/realtime\/([0-9a-f-]{36})$/i.exec(url.pathname);
    if (realtime && request.headers.get("Upgrade")?.toLowerCase() === "websocket") {
      if (!isTrustedOrigin(request)) return new Response("Forbidden", { status: 403 });
      const role = await resolveRealtimeRole(request, env, realtime[1]);
      if (!role) return new Response("Unauthorized", { status: 401 });
      if (!env.REALTIME) return new Response("Realtime unavailable", { status: 503 });
      const stub = env.REALTIME.get(env.REALTIME.idFromName(realtime[1]));
      const headers = new Headers(request.headers);
      headers.set("x-yunhe-role", role);
      return stub.fetch(new Request(request, { headers }));
    }
    let binding = ctx.props?.CONNECTORS;
    // Local preview emulates the same request-scoped capability. This branch and
    // the auxiliary service binding are absent from production builds.
    if (import.meta.env.DEV && !binding && env.CONNECTORS) {
      const preview = env.CONNECTORS;
      const expiresAt = Date.now() + 60_000;
      binding = {
        async getContext() {
          if (Date.now() >= expiresAt) return { status: "request_context_expired" };
          return preview.getContext?.() ?? { status: "binding_unavailable" };
        },
        async invoke(connectorId, actionName, args) {
          if (Date.now() >= expiresAt) {
            return { status: "request_context_expired", message: "This request has expired. Please try again." };
          }
          return preview.invoke(connectorId, actionName, args);
        },
      };
    }
    return runWithConnectorBinding(binding, () => handler.fetch(request, env, ctx));
  },
};

export default worker;

export { RealtimeHub } from "./realtime";

export { PdfQueue } from "./pdf-queue";
