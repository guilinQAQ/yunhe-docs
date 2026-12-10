"use client";
import { useEffect, useState } from "react";
import { ArrowLeft, FileText, LoaderCircle, Search, Table } from "lucide-react";
import "./search.css";

type Result = { id: string; name: string; mime: string; snippet: string; updatedAt: string; location?: string };

export default function SearchPage() {
  const [query, setQuery] = useState("");
  const [input, setInput] = useState("");
  const [results, setResults] = useState<Result[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const value = new URLSearchParams(window.location.search).get("q") || "";
    setQuery(value); setInput(value);
    if (!value.trim()) return;
    setLoading(true);
    fetch("/api/search?q=" + encodeURIComponent(value)).then(async (response) => {
      const data = await response.json().catch(() => ({})) as { results?: Result[]; error?: string };
      if (!response.ok) throw new Error(data.error || "搜索失败");
      setResults(data.results || []);
    }).catch((cause) => setError(cause instanceof Error ? cause.message : "搜索失败")).finally(() => setLoading(false));
  }, []);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const value = input.trim();
    if (value) window.location.href = "/search?q=" + encodeURIComponent(value);
  }

  return <main className="search-page">
    <header className="search-head">
      <a href="/" className="search-back" aria-label="返回首页"><ArrowLeft size={18} />返回首页</a>
      <form className="search-box" onSubmit={submit} role="search">
        <Search size={18} />
        <input value={input} onChange={(event) => setInput(event.target.value)} placeholder="搜索文档正文、表格内容…" aria-label="全文搜索" autoFocus />
        <button type="submit">搜索</button>
      </form>
    </header>
    <section className="search-body">
      <h1>{query ? "“" + query + "”的搜索结果" : "全文搜索"}<span>{loading ? "" : results.length + " 条"}</span></h1>
      {loading ? <div className="search-empty"><LoaderCircle className="spin" size={22} />正在搜索…</div>
        : error ? <div className="search-empty error">{error}</div>
          : !query ? <div className="search-empty">输入关键词，搜索文档正文和表格单元格。</div>
            : results.length === 0 ? <div className="search-empty">没有找到包含“{query}”的内容。</div>
              : <ul className="search-results">{results.map((item) => <li key={item.id + (item.location || "")}>
                <a href={(item.mime === "application/vnd.yunhe.sheet" ? "/sheets/" : "/docs/") + item.id}>
                  <span className="search-icon">{item.mime === "application/vnd.yunhe.sheet" ? <Table size={20} /> : <FileText size={20} />}</span>
                  <span className="search-text"><strong>{item.name}</strong><small>{item.snippet}</small></span>
                  {item.location ? <em>{item.location}</em> : null}
                </a>
              </li>)}</ul>}
      <p className="search-note">全文搜索只检索你有权访问的当前团队空间；文档取最近保存的版本，表格取单元格值。</p>
    </section>
  </main>;
}
