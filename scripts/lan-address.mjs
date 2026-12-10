import { networkInterfaces } from "node:os";

const port = process.argv[2] || "5173";
const virtualPattern = /vmware|virtualbox|hyper-v|vethernet|loopback|npcap|tailscale|zerotier|mihomo|wsl|docker/i;
const addresses = [];
for (const [name, infos] of Object.entries(networkInterfaces())) {
  for (const info of infos ?? []) {
    if (info.family !== "IPv4" || info.internal) continue;
    if (info.address.startsWith("169.254.") || info.address.startsWith("198.18.")) continue;
    addresses.push({ name, address: info.address, virtual: virtualPattern.test(name) });
  }
}
addresses.sort((a, b) => Number(a.virtual) - Number(b.virtual));
const useful = addresses.filter(item => !item.virtual);
console.log("");
console.log("局域网地址（同一 Wi-Fi / 网线下的同学用这些链接）：");
if (useful.length === 0) {
  console.log("  没有找到可用的局域网 IPv4 地址，请确认电脑已连接 Wi-Fi 或网线。");
} else {
  for (const item of useful) console.log("  http://" + item.address + ":" + port + "/    (" + item.name + ")");
}
const virtualOnly = addresses.filter(item => item.virtual);
if (virtualOnly.length) {
  console.log("");
  console.log("其它网卡（虚拟网卡，一般不用发给同学）：");
  for (const item of virtualOnly) console.log("  http://" + item.address + ":" + port + "/    (" + item.name + ")");
}
console.log("");
console.log("提示：");
console.log("  - 第一次启动如果弹出 Windows 防火墙提示，请勾选“专用网络”并允许访问。");
console.log("  - 校园网/公司网可能隔离设备，互 ping 不通时改用手机热点或 Tailscale。");
console.log("  - 服务运行期间同一网络的人都能打开这个地址并注册账号，演示完请关闭窗口。");
console.log("");
