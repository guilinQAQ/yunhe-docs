export type YunheDesktopBridge = {
  isDesktop: true;
  platform: string;
  exportPdf: () => Promise<Uint8Array>;
};

declare global {
  interface Window {
    yunheDesktop?: YunheDesktopBridge;
  }
}

export function hasDesktopPdfExport(): boolean {
  return typeof window !== "undefined" && typeof window.yunheDesktop?.exportPdf === "function";
}

/** Ask the Electron desktop shell to print the current page to PDF using its native engine. */
export async function createDesktopPdfBlob(): Promise<Blob | null> {
  if (!hasDesktopPdfExport()) return null;
  const raw = await window.yunheDesktop!.exportPdf();
  if (!(raw instanceof Uint8Array) || raw.byteLength === 0) throw new Error("本地 PDF 引擎未返回有效文件。");
  const bytes = new Uint8Array(raw.byteLength);
  bytes.set(raw);
  return new Blob([bytes.buffer], { type: "application/pdf" });
}
