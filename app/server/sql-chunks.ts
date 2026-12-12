// Cloudflare D1 单条 SQL 绑定参数硬上限为 100，动态 IN (...) 查询统一分批避免 500 崩溃。
export function chunkArray<T>(items: readonly T[], size = 50): T[][] {
  const safeSize = Math.max(1, Math.min(80, Math.floor(size)));
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += safeSize) {
    chunks.push(items.slice(index, index + safeSize));
  }
  return chunks;
}
