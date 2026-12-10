import { activity, api, body, checkParent, context, HttpError, json, mutation, parentValue, uniqueName, validName, writable } from "@/app/server/store";
export const dynamic = "force-dynamic";
const MAX_FILE_SIZE = 20 * 1024 * 1024;
export async function POST(request: Request) {
  return api(async () => {
    mutation(request);
    const ctx = await context();
    writable(ctx);
    let name: string;
    let parentId: string | null;
    let file: File | null = null;
    const contentType = request.headers.get("content-type") || "";
    if (contentType.startsWith("multipart/form-data")) {
      if (Number(request.headers.get("content-length") || "0") > MAX_FILE_SIZE + 65_536) throw new HttpError(413, "单个文件不能超过 20 MB。");
      if (!request.body) throw new HttpError(400, "请选择一个文件。");
      let received = 0;
      const stream = request.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({ transform(chunk, controller) { received += chunk.byteLength; if (received > MAX_FILE_SIZE + 65_536) throw new HttpError(413, "单个文件不能超过 20 MB。"); controller.enqueue(chunk); } }));
      let form: FormData;
      try { form = await new Response(stream, { headers: { "Content-Type": contentType } }).formData(); }
      catch { throw new HttpError(received > MAX_FILE_SIZE + 65_536 ? 413 : 400, received > MAX_FILE_SIZE + 65_536 ? "单个文件不能超过 20 MB。" : "上传格式无效，请重新选择文件。"); }
      const value = form.get("file");
      if (!value || typeof value === "string") throw new HttpError(400, "请选择一个文件。");
      file = value;
      if (file.size > MAX_FILE_SIZE) throw new HttpError(413, "单个文件不能超过 20 MB。");
      name = validName(file.name);
      parentId = parentValue(form.get("parentId"));
    } else {
      const input = await body(request);
      if (input.kind !== "folder") throw new HttpError(400, "新建操作只支持文件夹；文件请使用上传功能。");
      name = validName(input.name);
      parentId = parentValue(input.parentId);
    }
    await checkParent(ctx, parentId);
    await uniqueName(ctx, name, parentId);
    const id = crypto.randomUUID();
    const key = file ? `${ctx.workspace.id}/${id}` : null;
    const now = new Date().toISOString();
    if (file && key) await ctx.bucket.put(key, file.stream(), { httpMetadata: { contentType: file.type || "application/octet-stream" } });
    try { await ctx.db.batch([
      ctx.db.prepare("INSERT INTO files (id, workspace_id, parent_id, name, kind, mime, size, object_key, owner_id, trashed, version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?, ?)").bind(id, ctx.workspace.id, parentId, name, file ? "file" : "folder", file?.type || "", file?.size || 0, key, ctx.user.id, now, now),
      activity(ctx, file ? "上传了文件" : "创建了文件夹", name),
    ]); } catch (error) { if (key) await ctx.bucket.delete(key).catch(() => undefined); throw error; }
    return json({ id, name }, 201);
  });
}
