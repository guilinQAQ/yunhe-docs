export type PdfJobKind = "document" | "sheet";
type Job = { id: string; status: "queued" | "processing" | "done" | "error"; error?: string | null; downloadUrl?: string | null; attempts?: number };

function abortableDelay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("已取消 PDF 导出。", "AbortError"));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException("已取消 PDF 导出。", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export async function downloadPdfJob(
  kind: PdfJobKind,
  fileId: string,
  pageId: string | null,
  onStatus?: (text: string) => void,
  signal?: AbortSignal,
): Promise<Blob> {
  onStatus?.("正在创建 PDF 任务…");
  const created = await fetch("/api/pdf/jobs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ kind, fileId, pageId }),
    signal,
  });
  const createdData = (await created.json().catch(() => ({}))) as { job?: Job; error?: string };
  if (!created.ok || !createdData.job) throw new Error(createdData.error || "创建 PDF 任务失败。");
  const jobId = createdData.job.id;

  for (let attempt = 0; attempt < 120; attempt += 1) {
    await abortableDelay(attempt === 0 ? 300 : 1200, signal);
    const response = await fetch("/api/pdf/jobs/" + jobId, { method: "POST", cache: "no-store", signal });
    const data = (await response.json().catch(() => ({}))) as { job?: Job; error?: string };
    if (!response.ok || !data.job) throw new Error(data.error || "PDF 任务状态读取失败。");
    const job = data.job;
    if (job.status === "error") throw new Error(job.error || "PDF 生成失败，请稍后重试。");
    if (job.status === "done") {
      onStatus?.("PDF 已生成，开始下载…");
      const download = await fetch("/api/pdf/jobs/" + jobId + "/download", { cache: "no-store", signal });
      if (!download.ok) {
        const failure = (await download.json().catch(() => ({}))) as { error?: string };
        throw new Error(failure.error || "PDF 下载失败。");
      }
      return download.blob();
    }
    onStatus?.(job.status === "processing" ? "正在生成 PDF…" : "PDF 排队中…");
  }
  throw new Error("PDF 生成超时，请稍后重试。");
}
