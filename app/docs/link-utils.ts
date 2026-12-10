/** Only destinations that can be opened safely from a shared document. */
export function normalizeDocumentLink(input: string): string | null {
  const value = input.trim();
  if (!value || value.length > 2048 || /[\u0000-\u0020\u007f]/.test(value)) return null;
  if (!/^(https?:\/\/|mailto:)/i.test(value)) return null;
  try {
    const url = new URL(value);
    if (url.protocol === "http:" || url.protocol === "https:") {
      if (!url.hostname || url.username || url.password || value.includes("\\")) return null;
      return url.href;
    }
    if (url.protocol === "mailto:") {
      // Disallow encoded header newlines and require an explicit email recipient.
      if (/%0[ad]/i.test(value) || !/^[^@\s/?#]+@[^@\s/?#]+\.[^@\s/?#]+$/.test(url.pathname)) return null;
      return url.href;
    }
  } catch { /* Invalid absolute URL. */ }
  return null;
}
