// 轻量实时广播：每条文档/表格一个 Durable Object，只负责“有变更”的通知，
// 正文仍由 Yjs/HTTP 持久化，避免把现有协作模型推倒重做。
export class RealtimeHub {
  private sockets = new Set<WebSocket>();

  constructor(private state: DurableObjectState) {}

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.endsWith("/notify")) {
      const message = JSON.stringify({ type: "changed", at: Date.now() });
      for (const socket of this.sockets) {
        try { socket.send(message); } catch { this.sockets.delete(socket); }
      }
      return new Response(null, { status: 204 });
    }
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("Expected WebSocket", { status: 426 });
    }
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    server.accept();
    this.sockets.add(server);
    server.addEventListener("close", () => this.sockets.delete(server));
    server.addEventListener("error", () => this.sockets.delete(server));
    server.addEventListener("message", (event) => {
      let value: { type?: string } | null = null;
      try { value = JSON.parse(String(event.data)); } catch { /* ignore */ }
      if (!value || value.type !== "changed") return;
      const message = JSON.stringify({ type: "changed", at: Date.now() });
      for (const socket of this.sockets) {
        if (socket === server) continue;
        try { socket.send(message); } catch { this.sockets.delete(socket); }
      }
    });
    return new Response(null, { status: 101, webSocket: client });
  }
}

export async function notifyRealtime(namespace: DurableObjectNamespace | undefined, fileId: string) {
  if (!namespace) return;
  try {
    const id = namespace.idFromName(fileId);
    await namespace.get(id).fetch(new Request("https://realtime/notify", { method: "POST" }));
  } catch { /* 实时通知失败不影响主流程 */ }
}
