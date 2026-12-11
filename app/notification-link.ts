export function notificationTargetHref(item: { fileId: string; fileMime?: string | null }): string {
  if (item.fileMime === "application/vnd.yunhe.sheet") {
    return "/sheets/" + encodeURIComponent(item.fileId);
  }
  if (!item.fileMime || item.fileMime === "application/vnd.yunhe.document") {
    return "/docs/" + encodeURIComponent(item.fileId) + "?comments=1";
  }
  return "/?file=" + encodeURIComponent(item.fileId);
}
