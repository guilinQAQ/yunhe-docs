import { api, context, json } from "@/app/server/store";
import { searchWorkspaceContent } from "@/app/server/search";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return api(async () => {
    const ctx = await context();
    const query = (new URL(request.url).searchParams.get("q") || "").trim().slice(0, 80);
    if (!query) return json({ results: [], query });
    const results = await searchWorkspaceContent(ctx.db, ctx.workspace.id, query);
    return json({ results, query });
  });
}
