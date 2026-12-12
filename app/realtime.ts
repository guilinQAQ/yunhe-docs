export type RealtimeConnection = { send: () => void; close: () => void };
export type RealtimeStatus = "connecting" | "open" | "closed";

// 客户端只负责“有变更”的通知；真正的正文仍由轮询/Yjs 拉取，
// 离线或页面退到后台时自动暂停重连，恢复联网或切回前台时立刻重连。
export function connectRealtime(fileId: string, onChange: () => void, onStatus?: (status: RealtimeStatus) => void): RealtimeConnection {
  let socket: WebSocket | null = null;
  let closed = false;
  let revoked = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let retry = 0;
  let last = 0;
  const fire = () => {
    const now = Date.now();
    if (now - last < 200) return;
    last = now;
    onChange();
  };
  const canConnectNow = () => {
    if (closed || revoked) return false;
    if (typeof navigator !== "undefined" && navigator.onLine === false) return false;
    if (typeof document !== "undefined" && document.hidden) return false;
    return true;
  };
  const schedule = () => {
    if (!canConnectNow()) return;
    clearTimeout(timer);
    timer = setTimeout(connect, Math.min(15_000, 500 * 2 ** Math.min(retry++, 5)));
  };
  const connect = () => {
    if (!canConnectNow()) {
      onStatus?.("closed");
      return;
    }
    if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) return;
    onStatus?.("connecting");
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    try {
      socket = new WebSocket(protocol + "//" + window.location.host + "/api/realtime/" + encodeURIComponent(fileId));
    } catch {
      schedule();
      return;
    }
    socket.onopen = () => {
      retry = 0;
      onStatus?.("open");
      fire();
    };
    socket.onmessage = () => fire();
    socket.onerror = () => {
      onStatus?.("closed");
    };
    socket.onclose = (event) => {
      onStatus?.("closed");
      socket = null;
      if (event.code === 4003) {
        revoked = true;
        return;
      }
      schedule();
    };
  };
  const onOnline = () => {
    retry = 0;
    connect();
  };
  const onOffline = () => {
    clearTimeout(timer);
    onStatus?.("closed");
    try {
      socket?.close();
    } catch {
      // ignore
    }
    socket = null;
  };
  const onVisibility = () => {
    if (!document.hidden && !socket) {
      retry = 0;
      connect();
    }
  };
  if (typeof window !== "undefined") {
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    document.addEventListener("visibilitychange", onVisibility);
  }
  connect();
  return {
    send() {
      if (socket?.readyState === WebSocket.OPEN) {
        try {
          socket.send(JSON.stringify({ type: "changed" }));
        } catch {
          // polling fallback
        }
      }
    },
    close() {
      closed = true;
      clearTimeout(timer);
      if (typeof window !== "undefined") {
        window.removeEventListener("online", onOnline);
        window.removeEventListener("offline", onOffline);
        document.removeEventListener("visibilitychange", onVisibility);
      }
      onStatus?.("closed");
      try {
        socket?.close();
      } catch {
        // ignore
      }
      socket = null;
    },
  };
}
