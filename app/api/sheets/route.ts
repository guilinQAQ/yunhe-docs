import { activity, api, body, checkParent, context, json, mutation, parentValue, uniqueName, validName, writable } from "@/app/server/store";
import { SHEET_DEFAULT_COLS, SHEET_DEFAULT_ROWS, SHEET_MIME } from "@/app/server/sheets";
export const dynamic = "force-dynamic";
export async function POST(request: Request) {
  return api(async () => {
    mutation(request);
    const ctx = await context();
    writable(ctx);
    const input = await body(request);
    const name = validName(input.name);
    const parentId = parentValue(input.parentId);
    await checkParent(ctx, parentId);
    await uniqueName(ctx, name, parentId);
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    await ctx.db.batch([
      ctx.db.prepare("INSERT INTO files (id, workspace_id, parent_id, name, kind, mime, size, owner_id, trashed, version, created_at, updated_at) VALUES (?, ?, ?, ?, 'file', ?, 0, ?, 0, 1, ?, ?)")
        .bind(id, ctx.workspace.id, parentId, name, SHEET_MIME, ctx.user.id, now, now),
      ctx.db.prepare("INSERT INTO sheets (file_id, cols, rows, updated_at) VALUES (?, ?, ?, ?)")
        .bind(id, SHEET_DEFAULT_COLS, SHEET_DEFAULT_ROWS, now),
      activity(ctx, "新建了在线表格", name),
    ]);
    return json({ id, name, mime: SHEET_MIME, cols: SHEET_DEFAULT_COLS, rows: SHEET_DEFAULT_ROWS }, 201);
  });
}
