declare namespace Cloudflare {
  interface Env {
    DB?: D1Database;
    BUCKET?: R2Bucket;
    KV?: KVNamespace;
    REALTIME?: DurableObjectNamespace;
    BROWSER?: Fetcher;
    PDF_QUEUE?: DurableObjectNamespace;
  }
}
