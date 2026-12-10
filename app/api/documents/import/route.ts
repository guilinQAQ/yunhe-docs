import { activity, api, checkParent, context, HttpError, json, mutation, parentValue, uniqueName, validName, writable } from "@/app/server/store";
import { DOCUMENT_MIME, importBody } from "@/app/server/documents";
import { documentUpdateFromJson, ImportError, validateImportedContent } from "@/app/server/import-document";

export const dynamic = "force-dynamic";

// 从 Word（.docx）导入并创建一篇在线文档：客户端先解析成 Tiptap JSON，服务端换成 Yjs 初始内容。
export async function POST(request: Request) {
  return api(async () => {
    mutation(request);
    const ctx = await context();
    writable(ctx);
    const input = await importBody(request);
    const name = validName(input.name);
    const parentId = parentValue(input.parentId);
    await checkParent(ctx, parentId);
    await uniqueName(ctx, name, parentId);
    let content;
    try { content = validateImportedContent(input.content); }
    catch (error) {
      if (error instanceof ImportError) throw new HttpError(400, error.message);
      throw error;
    }
    const update = documentUpdateFromJson(content);
    const id = crypto.randomUUID(), now = new Date().toISOString();
    await ctx.db.batch([
      ctx.db.prepare("INSERT INTO files (id,workspace_id,parent_id,name,kind,mime,size,owner_id,trashed,version,created_at,updated_at) VALUES (?,?,?,?,'file',?,?,?,0,1,?,?)").bind(id, ctx.workspace.id, parentId, name, DOCUMENT_MIME, Math.floor(update.length * .75), ctx.user.id, now, now),
      ctx.db.prepare("INSERT INTO document_updates (file_id,update_id,payload,author_id,created_at) VALUES (?,?,?,?,?)").bind(id, crypto.randomUUID(), update, ctx.user.id, now),
      activity(ctx, "从 Word 导入了文档", name),
    ]);
    return json({ id, name, mime: DOCUMENT_MIME }, 201);
  });
}
