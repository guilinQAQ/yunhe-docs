(function () {
  "use strict";

  var ONLINE_URL = "https://docs.yunhe.workers.dev";
  var STORAGE_KEY = "yunhe-mobile-servers-v1";
  var form = document.getElementById("server-form");
  var input = document.getElementById("server-input");
  var message = document.getElementById("server-message");
  var onlineButton = document.getElementById("online-button");
  var customButton = document.getElementById("custom-button");
  var recentRegion = document.getElementById("recent-region");
  var recentList = document.getElementById("recent-list");
  var networkStatus = document.getElementById("network-status");
  var statusDot = document.querySelector(".status-dot");
  var toast = document.getElementById("toast");
  var toastTimer = null;

  function readServers() {
    try {
      var value = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
      return Array.isArray(value) ? value.filter(function (item) { return item && typeof item.url === "string"; }).slice(0, 5) : [];
    } catch {
      return [];
    }
  }

  function writeServers(servers) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(servers.slice(0, 5)));
    } catch {
      /* Private browsing can disable localStorage; connection still works. */
    }
  }

  function remember(url) {
    var servers = readServers().filter(function (item) { return item.url !== url; });
    servers.unshift({ url: url, time: Date.now() });
    writeServers(servers);
  }

  function isPrivateHostname(hostname) {
    var host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (host === "localhost" || host === "127.0.0.1" || host === "::1" || host.endsWith(".local")) return true;
    if (/^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host)) return true;
    var match = /^172\.(\d+)\./.exec(host);
    if (match) {
      var second = Number(match[1]);
      if (second >= 16 && second <= 31) return true;
    }
    return host === "10.0.2.2";
  }

  function normalizeServer(raw) {
    var value = String(raw || "").trim();
    if (!value) return { error: "请输入服务器地址，例如 https://docs.yunhe.workers.dev。" };
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
      var authority = value.split(/[/?#]/, 1)[0].toLowerCase();
      var bareHost = authority.charAt(0) === "[" ? authority.slice(0, authority.indexOf("]") + 1) : authority.split(":")[0];
      value = (isPrivateHostname(bareHost) ? "http://" : "https://") + value;
    }
    var parsed;
    try {
      parsed = new URL(value);
    } catch {
      return { error: "地址格式不正确，请检查协议、主机名和端口。" };
    }
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return { error: "仅支持 HTTPS 或本地 HTTP 地址。" };
    if (parsed.username || parsed.password) return { error: "请不要在地址中包含用户名或密码。" };
    if (parsed.pathname !== "/" || parsed.search || parsed.hash) return { error: "请填写站点根地址，不要附加 /login 等路径或参数。" };
    if (parsed.protocol === "http:" && !isPrivateHostname(parsed.hostname)) {
      return { error: "公网地址必须使用 HTTPS，只有本机或局域网地址可以使用 HTTP。" };
    }
    return { url: parsed.origin, label: parsed.host, private: parsed.protocol === "http:" };
  }

  function showToast(text) {
    clearTimeout(toastTimer);
    toast.textContent = text;
    toast.hidden = false;
    toastTimer = setTimeout(function () { toast.hidden = true; }, 3600);
  }

  function setBusy(busy, which) {
    onlineButton.disabled = busy;
    customButton.disabled = busy;
    onlineButton.textContent = busy && which === "online" ? "正在连接…" : "连接在线版";
    customButton.textContent = busy && which === "custom" ? "正在连接…" : "连接此服务器";
  }

  function connect(url, button, label) {
    if (button.disabled) return;
    remember(url);
    setBusy(true, label);
    if (!navigator.onLine) showToast("当前没有网络，仍会尝试连接地址…");
    window.location.assign(url);
  }

  function renderRecent() {
    var servers = readServers();
    recentList.replaceChildren();
    recentRegion.hidden = servers.length === 0;
    servers.forEach(function (item) {
      var normalized = normalizeServer(item.url);
      if (normalized.error) return;
      var row = document.createElement("div");
      row.className = "recent-item";
      var open = document.createElement("button");
      open.type = "button";
      open.className = "recent-open";
      var name = document.createElement("strong");
      name.textContent = normalized.label;
      var meta = document.createElement("small");
      meta.textContent = (normalized.private ? "局域网 / 本机 HTTP" : "HTTPS 服务") + (servers.some(function (previous) { return previous.url !== item.url && previous.time > item.time; }) ? " · 曾经连接" : " · 最近连接");
      open.append(name, meta);
      open.addEventListener("click", function () { connect(normalized.url, open, "recent"); });
      var remove = document.createElement("button");
      remove.type = "button";
      remove.className = "recent-remove";
      remove.setAttribute("aria-label", "移除 " + normalized.label);
      remove.title = "移除记录";
      remove.textContent = "×";
      remove.addEventListener("click", function () {
        writeServers(readServers().filter(function (server) { return server.url !== normalized.url; }));
        renderRecent();
      });
      row.append(open, remove);
      recentList.append(row);
    });
    recentRegion.hidden = recentList.children.length === 0;
  }

  function renderNetwork() {
    var online = navigator.onLine;
    statusDot.classList.toggle("offline", !online);
    networkStatus.textContent = online ? "网络已连接 · 可连接在线版或局域网服务" : "当前离线 · 可尝试连接局域网服务";
  }

  onlineButton.addEventListener("click", function () { connect(ONLINE_URL, onlineButton, "online"); });
  form.addEventListener("submit", function (event) {
    event.preventDefault();
    message.classList.remove("ok");
    var normalized = normalizeServer(input.value);
    if (normalized.error) {
      message.textContent = normalized.error;
      input.focus();
      return;
    }
    input.value = normalized.url;
    message.textContent = "";
    connect(normalized.url, customButton, "custom");
  });
  input.addEventListener("input", function () { message.textContent = ""; });
  window.addEventListener("online", renderNetwork);
  window.addEventListener("offline", renderNetwork);
  renderNetwork();
  renderRecent();
})();
