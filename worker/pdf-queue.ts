// 保留 PDF 队列的 Durable Object 迁移占位，避免已部署的迁移历史断裂。
// 当前 PDF 请求走带退避重试的 Browser Rendering，不再持有 DO 长请求。
export class PdfQueue {
  constructor(private state: DurableObjectState) {}
  async fetch(): Promise<Response> {
    return new Response("PDF queue is not enabled", { status: 410 });
  }
}
