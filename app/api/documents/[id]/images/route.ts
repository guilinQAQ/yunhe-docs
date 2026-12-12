import { api, HttpError, json, mutation, writable } from "@/app/server/store";
import { DOCUMENT_MIME, documentContext } from "@/app/server/documents";

export const dynamic = "force-dynamic";

const MAX_IMAGE_SIZE = 8 * 1024 * 1024;
const MAX_IMAGES_PER_DOC = 200;
const ALLOWED_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif", "image/avif"]);

function matchesImageMagic(bytes: Uint8Array, mime: string): boolean {
  if (bytes.length < 12) return false;
  switch (mime) {
    case "image/png":
      return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
    case "image/jpeg":
      return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    case "image/gif":
      return bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38;
    case "image/webp":
      return (
        bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
        bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
      );
    case "image/avif":
      return bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70;
    default:
      return false;
  }
}

// 给在线文档插入图片：图片存在 R2，数据库只记录归属和类型，正文里保存的是受鉴权保护的地址。
export async function POST(request: Request, route: { params: Promise<{ id: string }> }) {
  return api(async () => {
    mutation(request);
    const { id } = await route.params;
    const { ctx, file } = await documentContext(id);
    writable(ctx);
    if (file.mime !== DOCUMENT_MIME) throw new HttpError(400, "只能给在线文档插入图片。");
    const contentType = request.headers.get("content-type") || "";
    if (!contentType.startsWith("multipart/form-data") || !request.body) throw new HttpError(415, "请上传图片文件。");
    if (Number(request.headers.get("content-length") || "0") > MAX_IMAGE_SIZE + 65_536) throw new HttpError(413, "图片不能超过 8 MB。");
    let received = 0;
    const stream = request.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        received += chunk.byteLength;
        if (received > MAX_IMAGE_SIZE + 65_536) throw new HttpError(413, "图片不能超过 8 MB。");
        controller.enqueue(chunk);
      },
    }));
    let form: FormData;
    try { form = await new Response(stream, { headers: { "Content-Type": contentType } }).formData(); }
    catch { throw new HttpError(400, "图片上传格式无效，请重新选择图片。"); }
    const value = form.get("file");
    if (!value || typeof value === "string") throw new HttpError(400, "请选择一张图片。");
    const image = value as File;
    if (image.size > MAX_IMAGE_SIZE) throw new HttpError(413, "图片不能超过 8 MB。");
    const mime = (image.type || "").toLowerCase();
    if (!ALLOWED_IMAGE_TYPES.has(mime)) throw new HttpError(400, "只支持 PNG、JPEG、WebP、GIF、AVIF 图片。");
    const bytes = new Uint8Array(await image.arrayBuffer());
    if (!matchesImageMagic(bytes, mime)) throw new HttpError(400, "图片文件内容与格式不匹配，请重新选择有效图片。");
    const countRow = await ctx.db
      .prepare("SELECT count(*) AS total FROM document_images WHERE file_id = ?")
      .bind(id)
      .first<{ total: number }>();
    if (Number(countRow?.total || 0) >= MAX_IMAGES_PER_DOC) {
      throw new HttpError(400, "单篇文档最多插入 200 张图片。");
    }
    const imageId = crypto.randomUUID();
    const key = ctx.workspace.id + "/doc-images/" + id + "/" + imageId;
    await ctx.bucket.put(key, bytes, { httpMetadata: { contentType: mime } });
    try {
      await ctx.db.prepare("INSERT INTO document_images (id, file_id, workspace_id, object_key, mime, size, name, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(imageId, id, ctx.workspace.id, key, mime, bytes.byteLength, image.name.slice(0, 120), ctx.user.id, new Date().toISOString()).run();
    } catch (error) {
      await ctx.bucket.delete(key).catch(() => undefined);
      throw error;
    }
    return json({ id: imageId, name: image.name, mime, size: bytes.byteLength, url: "/api/documents/" + id + "/images/" + imageId }, 201);
  });
}
