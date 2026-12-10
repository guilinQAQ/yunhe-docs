import { api, body, HttpError, json, mutation, type RouteParams } from "@/app/server/store";
import { documentContext } from "@/app/server/documents";
export const dynamic = "force-dynamic";
export async function POST(request: Request, route: RouteParams) {
  return api(async () => {
    mutation(request); const {id} = await route.params; const {ctx} = await documentContext(id); const input = await body(request);
    if (typeof input.clientId !== "string" || !/^[0-9a-f-]{36}$/i.test(input.clientId)) throw new HttpError(400,"会话标识无效。");
    let from: number | null = null, to: number | null = null;
    if (input.selection && typeof input.selection === "object") {
      const raw = input.selection as { from?: unknown; to?: unknown };
      const a = Number(raw.from), b = Number(raw.to);
      if (Number.isInteger(a) && Number.isInteger(b) && a >= 0 && b >= a && b <= 1_000_000) { from = a; to = b; }
    }
    await ctx.db.batch([
      ctx.db.prepare("DELETE FROM document_presence WHERE file_id = ? AND last_seen < ?").bind(id,new Date(Date.now()-60_000).toISOString()),
      ctx.db.prepare("INSERT INTO document_presence (file_id,user_id,client_id,last_seen,selection_from,selection_to) VALUES (?,?,?,?,?,?) ON CONFLICT(file_id,user_id,client_id) DO UPDATE SET last_seen = excluded.last_seen, selection_from = excluded.selection_from, selection_to = excluded.selection_to").bind(id,ctx.user.id,input.clientId,new Date().toISOString(),from,to),
    ]);
    return json({ok:true});
  });
}
