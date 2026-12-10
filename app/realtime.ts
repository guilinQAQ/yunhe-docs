export type RealtimeConnection = { send: () => void; close: () => void };
export type RealtimeStatus = "connecting" | "open" | "closed";

// 客户端只负责“有变更”的通知；真正的正文仍由轮询/Yjs 拉取，
// 这样 WebSocket 断开时现有同步机制仍然可用。
export function connectRealtime(fileId: string, onChange: () => void, onStatus?: (status: RealtimeStatus) => void): RealtimeConnection {
  let socket: WebSocket | null = null;
  let closed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let retry = 0;
  let last = 0;
  const fire = () => {
    const now = Date.now();
    if (now - last < 200) return;
    last = now;
    onChange();
  };
  const schedule = () => {
    if (closed) return;
    clearTimeout(timer);
    timer = setTimeout(connect, Math.min(5000, 500 * 2 ** retry++));
  };
  const connect = () => {
    if (closed) return;
    onStatus?.("connecting");
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    try { socket = new WebSocket(protocol + "//" + window.location.host + "/api/realtime/" + encodeURIComponent(fileId)); }
    catch { schedule(); return; }
    socket.onopen = () => { retry = 0; onStatus?.("open"); fire(); };
    socket.onmessage = () => fire();
    socket.onerror = () => { onStatus?.("closed"); };
    socket.onclose = () => { onStatus?.("closed"); socket = null; schedule(); };
  };
  connect();
  return {
    send() {
      if (socket?.readyState === WebSocket.OPEN) {
        try { socket.send(JSON.stringify({ type: "changed" })); } catch { /* polling fallback */ }
      }
    },
    close() {
      closed = true;
      clearTimeout(timer);
      onStatus?.("closed");
      try { socket?.close(); } catch { /* ignore */ }
      socket = null;
    },
  };
}
