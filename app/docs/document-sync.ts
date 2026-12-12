import * as Y from "yjs";

export type DocumentInfo = { id:string; name:string; updatedAt:string; version:number };
export type Presence = { userId:string; name:string; lastSeen:string; clientCount:number; selectionFrom?:number|null; selectionTo?:number|null };
export type SyncState = { ready:boolean; connected:boolean; pending:number; error:string; role:string; userId:string; document:DocumentInfo|null; workspaceName:string; presence:Presence[]; savedAt:number|null };
type Reply = { document:DocumentInfo; user:{id:string}; workspace:{name:string}; role:string; updates:{seq:number;update:string;updateId:string}[]; cursor:number; hasMore:boolean; presence:Presence[] };
type Pending = {updateId:string;update:string;sealed?:boolean};
const MAX_UPDATE_BYTES = 128 * 1024;
export function fromBase64(value:string) { return Uint8Array.from(atob(value), c=>c.charCodeAt(0)); }
function toBase64(bytes:Uint8Array) { let result=""; for(const byte of bytes)result+=String.fromCharCode(byte); return btoa(result); }
export class SyncError extends Error { constructor(message:string,public status:number){super(message);} }
export async function apiRequest<T>(url:string,init:RequestInit={}) : Promise<T> {
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);
  try {
    const response=await fetch(url,{...init,cache:"no-store",signal:controller.signal,headers:{...(init.body?{"Content-Type":"application/json"}:{}),...init.headers}});
    const data=(await response.json().catch(()=>({}))) as {error?:string};
    if(!response.ok)throw new SyncError(data.error||"操作未完成，请重试",response.status);
    return data as T;
  } finally {clearTimeout(timer);}
}
export class DocumentSync {
  readonly doc=new Y.Doc();
  state:SyncState={ready:false,connected:false,pending:0,error:"",role:"viewer",userId:"",document:null,workspaceName:"",presence:[],savedAt:null};
  private pending=new Map<string,Pending>();
  private cursor=0; private active=false; private sending=false; private reading=false; private prefix="";
  private timer:ReturnType<typeof setTimeout>|undefined; private flushTimer:ReturnType<typeof setTimeout>|undefined;
  private heartbeat=0; private clientId=""; private storageWarning="";
  private selection:{from:number;to:number}|null=null; private lastPresenceSent=0; private sendingPresence=false; private realtimeOpen=false;
  constructor(readonly id:string,private emit:(state:SyncState)=>void){}
  setRealtimeOpen(open:boolean){this.realtimeOpen=open;}
  private publish(patch:Partial<SyncState>={}) {
    this.state={...this.state,...patch,pending:this.pending.size};
    if(this.state.ready&&this.state.role==="viewer"&&this.pending.size){
      this.state.error="当前文档为只读，仍有修改尚未同步。草稿已保留在本机，请先导出文本，或联系管理员恢复编辑权限。";
    }
    if(this.active)this.emit(this.state);
  }
  async start(){this.active=true;this.clientId=crypto.randomUUID();this.doc.on("update",this.changed);window.addEventListener("beforeunload",this.beforeUnload);window.addEventListener("online",this.online);window.addEventListener("offline",this.offline);if(typeof document!=="undefined")document.addEventListener("visibilitychange",this.visibility);await this.tick();}
  stop(){this.active=false;clearTimeout(this.timer);clearTimeout(this.flushTimer);this.doc.off("update",this.changed);window.removeEventListener("beforeunload",this.beforeUnload);window.removeEventListener("online",this.online);window.removeEventListener("offline",this.offline);if(typeof document!=="undefined")document.removeEventListener("visibilitychange",this.visibility);this.doc.destroy();}
  retry=()=>{clearTimeout(this.timer);void this.tick();};
  setSelection(from:number,to:number){
    if(!this.active||!this.state.ready)return;
    if(!Number.isInteger(from)||!Number.isInteger(to)||from<0||to<from||to>1_000_000)return;
    if(this.selection&&this.selection.from===from&&this.selection.to===to)return;
    this.selection={from,to};
    if(Date.now()-this.lastPresenceSent>1500)void this.sendPresence();
  }
  private async sendPresence(){
    if(!this.active||this.sendingPresence)return;
    this.sendingPresence=true;
    try{
      await apiRequest(`/api/documents/${this.id}/presence`,{method:"POST",body:JSON.stringify({clientId:this.clientId,selection:this.selection})});
      this.lastPresenceSent=Date.now();this.heartbeat=Date.now();
    }catch{/* 下一轮心跳会重试 */}
    finally{this.sendingPresence=false;}
  }
  private online=()=>this.retry();
  private offline=()=>{if(this.active)this.publish({connected:false,error:"当前网络已断开，未同步的修改会保留在本机；恢复联网后自动同步。",presence:[]});};
  private visibility=()=>{if(this.active&&typeof document!=="undefined"&&!document.hidden)this.retry();};
  private beforeUnload=(event:BeforeUnloadEvent)=>{if(this.pending.size){event.preventDefault();event.returnValue="";}};
  private key(id:string){return this.prefix+id;}
  private remember(item:Pending){try{localStorage.setItem(this.key(item.updateId),JSON.stringify(item));return true;}catch{this.storageWarning="浏览器本地草稿空间不足，请保持页面打开，等待同步或导出文档。";return false;}}
  private recover(){
    try{
      for(let i=0;i<localStorage.length;i++){const key=localStorage.key(i);if(!key?.startsWith(this.prefix))continue;
        try{const item=JSON.parse(localStorage.getItem(key)||"") as Pending;if(!/^[0-9a-f-]{36}$/i.test(item.updateId)||typeof item.update!=="string"||item.update.length>174764)continue;Y.applyUpdate(this.doc,fromBase64(item.update),"remote");this.pending.set(item.updateId,{...item,sealed:item.sealed===true});}catch{/* Keep an unreadable draft for recovery; never delete it silently. */}
      }
    }catch{this.storageWarning="浏览器限制本地草稿保存，请保持页面打开直到更改同步。";}
  }
  private changed=(update:Uint8Array,origin:unknown)=>{
    if(origin==="remote"||!this.state.ready||this.state.role==="viewer"||!this.active)return;
    const item={updateId:crypto.randomUUID(),update:toBase64(update)};
    this.pending.set(item.updateId,item);this.remember(item);this.publish({error:this.storageWarning});
    clearTimeout(this.flushTimer);this.flushTimer=setTimeout(()=>void this.flush(),250);
  };
  private fail(error:unknown){
    if(!this.active)return;
    const blocked=error instanceof SyncError&&[401,403,404].includes(error.status);
    this.publish({connected:false,...(blocked?{role:"viewer"}:{}),error:error instanceof SyncError?error.message:"连接暂时中断，未同步的修改会保留在本机；恢复连接后自动重试。",presence:[]});
  }
  private async pull(){
    if(this.reading)return;this.reading=true;
    try{
      let more=true;
      while(more&&this.active){
        const reply=await apiRequest<Reply>(`/api/documents/${this.id}?after=${this.cursor}&limit=100`);
        if(!this.active)return;
        if(this.state.userId&&reply.user.id!==this.state.userId)throw new SyncError("登录账号已变化，请刷新页面后继续。",401);
        for(const row of reply.updates){Y.applyUpdate(this.doc,fromBase64(row.update),"remote");}
        this.cursor=reply.cursor;more=reply.hasMore;
        this.publish({document:reply.document,role:reply.role,userId:reply.user.id,workspaceName:reply.workspace.name,presence:reply.presence});
      }
      if(!this.active)return;
      if(!this.state.ready){this.prefix=`yunhe-draft:${encodeURIComponent(this.state.userId)}:${this.id}:`;this.recover();}
      this.publish({ready:true,connected:true,error:this.storageWarning});
    }finally{this.reading=false;}
  }
  private async flush(){
    if(this.sending||!this.active||!this.state.ready||this.state.role==="viewer"||!this.pending.size)return;
    this.sending=true;
    try{
      while(this.pending.size){
        if(!this.active||this.state.role==="viewer")break;
        const item=this.nextBatch();
        // Once a request might have reached the server, keep its ID and payload
        // unchanged across retries, including after a browser refresh.
        if(!item.sealed){item.sealed=true;this.remember(item);}
        await apiRequest(`/api/documents/${this.id}/updates`,{method:"POST",body:JSON.stringify({updateId:item.updateId,update:item.update})});
        // POST acknowledgements never advance the read cursor: other users' updates may precede this write.
        this.pending.delete(item.updateId);try{localStorage.removeItem(this.key(item.updateId));}catch{}
        this.publish({connected:true,error:this.storageWarning,savedAt:Date.now()});
        try { if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") window.dispatchEvent(new Event("yunhe:document-saved")); } catch {}
      }
    }catch(error){this.fail(error);}finally{this.sending=false;this.publish();}
  }
  private nextBatch():Pending {
    const entries=[...this.pending.values()],first=entries[0];
    if(first.sealed||entries.length<2)return first;
    const group=[first];let bytes:Uint8Array=fromBase64(first.update);
    // Keep merging work bounded. A long offline draft drains as several batches.
    for(const item of entries.slice(1,100)){
      if(item.sealed)break;
      const merged=Y.mergeUpdates([bytes,fromBase64(item.update)]);
      if(merged.byteLength>MAX_UPDATE_BYTES)break;
      bytes=merged;group.push(item);
    }
    if(group.length<2)return first;
    const batch:Pending={updateId:crypto.randomUUID(),update:toBase64(bytes),sealed:true};
    // Persist the replacement before touching source drafts. If storage is full,
    // retain every original and safely fall back to individual requests. A crash
    // between these steps can leave duplicates, which Yjs applies idempotently.
    if(!this.remember(batch))return first;
    const replaced=new Set(group.map(item=>item.updateId));
    this.pending=new Map([[batch.updateId,batch],...entries.filter(item=>!replaced.has(item.updateId)).map(item=>[item.updateId,item] as const)]);
    for(const item of group){try{localStorage.removeItem(this.key(item.updateId));}catch{}}
    this.publish();
    return batch;
  }
  private async tick(){
    if(!this.active||this.reading)return;
    clearTimeout(this.timer);
    try{
      await this.pull();await this.flush();
      if(this.active&&Date.now()-this.heartbeat>5000){await this.sendPresence();}
    }catch(error){this.fail(error);}
    if(this.active){
      const hidden=typeof document!=="undefined"&&document.hidden;
      const delay=hidden?15_000:!this.state.connected?4_000:this.realtimeOpen?8_000:1_500;
      this.timer=setTimeout(()=>void this.tick(),delay);
    }
  }
}
