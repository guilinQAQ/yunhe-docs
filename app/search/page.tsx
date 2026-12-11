"use client";
import { useEffect, useState } from "react";
import { ArrowLeft, FileText, LoaderCircle, Search, Table } from "lucide-react";
import "./search.css";

type Result = { id: string; name: string; mime: string; snippet: string; updatedAt: string; location?: string; href?: string };

function initialSearchQuery(): string {
  if (typeof window === "undefined") return "";
  return new URLSearchParams(window.location.search).get("q") || "";
}

export default function SearchPage() {
  const [query] = useState(initialSearchQuery);
  const [input, setInput] = useState(initialSearchQuery);
  const [results, setResults] = useState<Result[]>([]);
  const [loading, setLoading] = useState(() => Boolean(initialSearchQuery().trim()));
  const [error, setError] = useState("");

  useEffect(() => {
    if (!query.trim()) return;
    let active = true;
    fetch("/api/search?q=" + encodeURIComponent(query))
      .then(async (response) => {
        const data = (await response.json().catch(() => ({}))) as { results?: Result[]; error?: string };
        if (!response.ok) throw new Error(data.error || "搜索失败");
        if (active) setResults(data.results || []);
      })
      .catch((cause) => {
        if (active) setError(cause instanceof Error ? cause.message : "搜索失败");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [query]);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const value = input.trim();
    if (value) window.location.assign("/search?q=" + encodeURIComponent(value));
  }

  return (
    <main className="search-page">
      <header className="search-head">
        <a href="/" className="search-back" aria-label="返回首页">
          <ArrowLeft size={18} />
          返回首页
        </a>
        <form className="search-box" onSubmit={submit} role="search">
          <Search size={18} />
          <input
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder="搜索文档正文、表格内容…"
            aria-label="全文搜索"
            autoFocus
          />
          <button type="submit">搜索</button>
        </form>
      </header>
      <section className="search-body">
        <h1>
          {query ? "“" + query + "”的搜索结果" : "全文搜索"}
          <span>{loading ? "" : results.length + " 条"}</span>
        </h1>
        {loading ? (
          <div className="search-empty">
            <LoaderCircle className="spin" size={22} />
            正在搜索…
          </div>
        ) : error ? (
          <div className="search-empty error">{error}</div>
        ) : !query ? (
          <div className="search-empty">输入关键词，搜索文档正文和表格单元格。</div>
        ) : results.length === 0 ? (
          <div className="search-empty">没有找到包含“{query}”的内容。</div>
        ) : (
          <ul className="search-results">
            {results.map((item) => (
              <li key={item.id + (item.location || "")}>
                <a href={item.href || (item.mime === "application/vnd.yunhe.sheet" ? "/sheets/" : "/docs/") + item.id}>
                  <span className="search-icon">
                    {item.mime === "application/vnd.yunhe.sheet" ? <Table size={20} /> : <FileText size={20} />}
                  </span>
                  <span className="search-text">
                    <strong>{item.name}</strong>
                    <small>{item.snippet}</small>
                  </span>
                  {item.location ? <em>{item.location}</em> : null}
                </a>
              </li>
            ))}
          </ul>
        )}
        <p className="search-note">全文搜索只检索你有权访问的当前团队空间；覆盖在线文档正文、标题与表格单元格。</p>
      </section>
    </main>
  );
}
