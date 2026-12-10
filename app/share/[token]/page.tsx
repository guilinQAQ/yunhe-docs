import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { requireDb } from "@/app/server/store";
import { hashShareToken, shareAccessCookie, SHARE_TOKEN_PATTERN } from "@/app/server/share";
import { renderStoredDocumentHtml } from "@/app/server/document-html";
import "../share.css";

export const dynamic = "force-dynamic";

type SharedFile = {
  fileId: string; expiresAt: string | null; createdAt: string; name: string; mime: string;
  trashed: number; passwordHash: string | null; workspaceName: string; creatorName: string;
};

export default async function PublicSharePage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ error?: string }> }) {
  const { token } = await params;
  const { error } = await searchParams;
  if (!SHARE_TOKEN_PATTERN.test(token)) notFound();
  const db = requireDb();
  const hash = await hashShareToken(token);
  const row = await db.prepare(
    "SELECT s.file_id AS fileId, s.expires_at AS expiresAt, s.created_at AS createdAt, s.password_hash AS passwordHash, f.name, f.mime, f.trashed, w.name AS workspaceName, u.name AS creatorName FROM share_links s JOIN files f ON f.id = s.file_id JOIN workspaces w ON w.id = s.workspace_id JOIN users u ON u.id = s.created_by WHERE s.token_hash = ?"
  ).bind(hash).first<SharedFile>();
  if (!row || row.trashed || (row.expiresAt && new Date(row.expiresAt).getTime() <= Date.now())) notFound();
  if (row.passwordHash) {
    const cookie = await shareAccessCookie(hash, row.passwordHash);
    const provided = (await cookies()).get(cookie.name)?.value;
    if (provided !== cookie.value) {
      return <main className="share-public">
        <header className="share-public-head"><a className="share-public-brand" href="/"><span>云合文档</span><small>只读分享</small></a></header>
        <section className="share-public-paper share-password-card">
          <h1>{row.name}</h1>
          <p className="share-password-tip">这份文档需要访问密码。请输入分享者提供的密码后查看。</p>
          {error ? <p className="share-password-error" role="alert">密码不正确，请重试。</p> : null}
          <form className="share-password-form" action="/api/share-access" method="post">
            <input type="hidden" name="token" value={token} />
            <input type="password" name="password" aria-label="访问密码" placeholder="输入访问密码" required minLength={4} maxLength={64} autoFocus />
            <button type="submit">查看文档</button>
          </form>
          <p className="share-password-tip">密码由分享者设置，遗忘请联系分享者重新创建链接。</p>
        </section>
      </main>;
    }
  }
  const imageResolver = (src: string) => {
    const match = /^\/api\/documents\/([^/]+)\/images\/([0-9a-f-]{36})$/i.exec(src);
    return match && match[1] === row.fileId ? "/share/" + token + "/images/" + match[2] : null;
  };
  const rendered = await renderStoredDocumentHtml(db, row.fileId, imageResolver);
  if (!rendered.mime) notFound();
  const expiresText = row.expiresAt ? new Date(row.expiresAt).toLocaleString("zh-CN") : "永久有效";

  return <main className="share-public">
    <header className="share-public-head">
      <a className="share-public-brand" href="/"><span>云合文档</span><small>只读分享</small></a>
      <span className="share-public-badge">只读 · 不可编辑</span>
    </header>
    <article className="share-public-paper">
      <h1>{rendered.title || row.name}</h1>
      <div className="share-public-meta">
        <span>{row.workspaceName}</span><i/>
        <span>由 {row.creatorName} 分享</span><i/>
        <span>{expiresText}</span>
      </div>
      <div className="share-public-content" dangerouslySetInnerHTML={{ __html: rendered.html || "<p>（空白文档）</p>" }} />
    </article>
    <footer className="share-public-foot">
      <p>这是云合文档的公开只读页面，获得链接的人都能查看，但不能编辑。</p>
      <a href="/login">登录云合</a>
      <a href="/">回到首页</a>
    </footer>
  </main>;
}
