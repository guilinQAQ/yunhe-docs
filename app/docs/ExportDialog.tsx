"use client";
import {useEffect,useRef,useState} from "react";
import type {Editor} from "@tiptap/react";
import type {JSONContent} from "@tiptap/core";
import {Code,FileCode,FileDown,FileText,Printer,X} from "lucide-react";
import {createDocumentHtml,createDocumentMarkdown,exportFileName} from "./document-export";
import "./export.css";
import {downloadPdfJob} from "../pdf-client";
import {createDesktopPdfBlob,hasDesktopPdfExport} from "../desktop-bridge";
import {useDialogTrap} from "../useDialogTrap";

export default function ExportDialog({editor,id,title,pending,onClose}:{editor:Editor|null;id:string;title:string;pending:number;onClose:()=>void}) {
  const panel=useRef<HTMLElement>(null);
  const pdfAbort=useRef<AbortController|null>(null);
  const [busy,setBusy]=useState<"html"|"word"|"md"|"pdf"|null>(null);
  const [status,setStatus]=useState("");
  const [error,setError]=useState("");
  useDialogTrap(panel,onClose);
  useEffect(()=>()=>{pdfAbort.current?.abort();},[]);
  async function inlineImages(document:JSONContent):Promise<JSONContent> {
    const cache=new Map<string,string>();
    let total=0;
    const walk=async(node:JSONContent):Promise<JSONContent>=>{
      if(node.type==="image"){
        const src=String(node.attrs?.src||"");
        if(src.startsWith("/api/")&&!cache.has(src)){
          try{
            const response=await fetch(src,{cache:"no-store"});
            if(response.ok){
              const blob=await response.blob();
              if(total+blob.size<=12*1024*1024){
                total+=blob.size;
                cache.set(src,await new Promise<string>((resolve,reject)=>{
                  const reader=new FileReader();
                  reader.onload=()=>resolve(String(reader.result||""));
                  reader.onerror=()=>reject(reader.error);
                  reader.readAsDataURL(blob);
                }));
              }
            }
          }catch{ /* 图片读取失败时保留原地址，不影响其余内容导出。 */ }
        }
        const data=cache.get(src);
        return data?{...node,attrs:{...node.attrs,src:data}}:node;
      }
      if(node.content)return {...node,content:await Promise.all(node.content.map(walk))};
      return node;
    };
    return walk(document);
  }
  function saveBlob(blob:Blob,filename:string) {
    const url=URL.createObjectURL(blob);
    const anchor=document.createElement("a");anchor.href=url;anchor.download=filename;anchor.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  async function download(format:"html"|"txt"|"word"|"md") {
    if(!editor)return;
    setError("");
    try{
      if(format==="word"){
        setBusy("word");
        const {createDocumentDocx}=await import("./word-export");
        const blob=await createDocumentDocx(title,editor.getJSON());
        saveBlob(blob,exportFileName(title,"docx"));
        onClose();
        return;
      }
      if(format==="md"){
        setBusy("md");
        try{ saveBlob(new Blob([createDocumentMarkdown(title,editor.getJSON())],{type:"text/markdown;charset=utf-8"}),exportFileName(title,"md")); }
        finally{ setBusy(null); }
        onClose();
        return;
      }
      let content:string;
      if(format==="html"){
        setBusy("html");
        try{ content=createDocumentHtml(title,await inlineImages(editor.getJSON())); }
        finally{ setBusy(null); }
      }else{
        content=title+"\n\n"+editor.getText({blockSeparator:"\n\n"});
      }
      saveBlob(new Blob([content],{type:format==="html"?"text/html;charset=utf-8":"text/plain;charset=utf-8"}),exportFileName(title,format));
      onClose();
    }catch{
      setError(format==="word"?"Word 文档生成失败，请稍后重试。":"导出失败，请稍后重试。");
    }finally{
      setBusy(null);
    }
  }
  async function downloadPdf(){
    if(hasDesktopPdfExport()){
      setError("");setStatus("正在本机生成 PDF…");setBusy("pdf");
      try{
        const blob=await createDesktopPdfBlob();
        if(!blob)throw new Error("desktop bridge unavailable");
        saveBlob(blob,exportFileName(title,"pdf"));
        onClose();
      }catch{
        setError("本地 PDF 生成失败，请稍后重试，或使用下方的“打印 / 另存为 PDF”。");
      }finally{setBusy(null);setStatus("");}
      return;
    }
    pdfAbort.current?.abort();
    const controller=new AbortController();
    pdfAbort.current=controller;
    setError("");setStatus("正在创建 PDF 任务…");setBusy("pdf");
    try{
      const blob=await downloadPdfJob("document",id,null,(text)=>{setStatus(text);},controller.signal);
      saveBlob(blob,exportFileName(title,"pdf"));
      onClose();
    }catch(caught){
      if(caught instanceof DOMException&&caught.name==="AbortError")return;
      setStatus("");
      setError(caught instanceof Error?caught.message:"PDF 生成失败，请稍后重试。");
    }
    finally{setBusy(null);setStatus("");}
  }
  const disabled=!editor||busy!==null;
  const localPdf=hasDesktopPdfExport();
  return <div className="doc-modal-overlay" onClick={e=>{if(e.target===e.currentTarget)onClose();}}><section ref={panel} className="doc-export-modal" role="dialog" aria-modal="true" aria-label="导出文档">
    <header><h2>导出文档</h2><button onClick={onClose} aria-label="关闭导出"><X size={20}/></button></header>
    <p>将「{title}」保存为本地副本。</p>
    {pending>0&&<div className="export-draft-note">包含当前窗口中尚未同步的修改，可作为草稿备份。</div>}
    {status&&!error&&<div className="export-status" role="status" aria-live="polite">{status}</div>}
    {error&&<div className="export-error" role="alert">{error}</div>}
    <button className="export-choice" disabled={disabled} onClick={()=>download("html")}><Code size={23}/><span><strong>网页文档（HTML）</strong><small>{busy==="html"?"正在把图片打包进文件…":"保留标题、列表、链接、图片和文字格式，浏览器可直接打开"}</small></span></button>
    <button className="export-choice" disabled={disabled} onClick={()=>download("word")}><FileDown size={23}/><span><strong>Word 文档（.docx）</strong><small>{busy==="word"?"正在排版 Word…":"保留标题、列表、图片和文字格式，可用 Word 或 WPS 打开"}</small></span></button>
    <button className="export-choice" disabled={disabled} onClick={()=>download("md")}><FileCode size={23}/><span><strong>Markdown（.md）</strong><small>{busy==="md"?"正在生成 Markdown…":"保留标题、列表、引用、代码块和表格，适合博客/文档库"}</small></span></button>
    <button className="export-choice" disabled={disabled} onClick={()=>download("txt")}><FileText size={23}/><span><strong>纯文本（TXT）</strong><small>只保留文字，便于复制与归档</small></span></button>
    <button className="export-choice" disabled={disabled} onClick={()=>void downloadPdf()}><FileDown size={23}/><span><strong>{localPdf?"PDF 文档（本机直接生成）":"PDF 文档（服务端生成）"}</strong><small>{busy==="pdf"?"正在生成 PDF…":localPdf?"使用桌面版内置打印引擎生成，无需联网；保留排版、图片和背景色":"由服务端渲染，适合直接提交或打印；图片会一起嵌入"}</small></span></button>
    <button className="export-choice" disabled={disabled} onClick={()=>window.print()}><Printer size={23}/><span><strong>打印 / 另存为 PDF</strong><small>在浏览器打印窗口选择打印机或“另存为 PDF”，作为本地备用方案</small></span></button>
    <small className="export-footnote">导出文件是独立副本，后续协作修改不会自动更新到副本。</small>
  </section></div>;
}
