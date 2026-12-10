import { api, HttpError } from "@/app/server/store";
import { documentContext } from "@/app/server/documents";

export const dynamic = "force-dynamic";

// 图片走鉴权读取：只对文档所属空间的成员可见，浏览器里作为内联内容显示。
export async function GET(_request: Request, route: { params: Promise<{ id: string; imageId: string }> }) {
  return api(async () => {
    const { id, imageId } = await route.params;
    const { ctx } = await documentContext(id);
    if (!/^[0-9a-f-]{36}$/i.test(imageId)) throw new HttpError(400, "图片标识无效。");
    const row = await ctx.db.prepare("SELECT object_key, mime FROM document_images WHERE id = ? AND file_id = ?")
      .bind(imageId, id).first<{ object_key: string; mime: string }>();
    if (!row) throw new HttpError(404, "图片不存在或已被删除。");
    const object = await ctx.bucket.get(row.object_key);
    if (!object) throw new HttpError(404, "图片内容暂时不可用。");
    return new Response(object.body, {
      headers: {
        "Content-Type": row.mime,
        "Content-Length": String(object.size),
        "Content-Disposition": "inline",
        "Cache-Control": "private, max-age=300",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "sandbox",
      },
    });
  });
}
