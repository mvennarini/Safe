// node:http per JavaScriptCore: un "server" che non ascolta niente. Le richieste le porta Swift (vedi entry.ts).
type H = (req: any, res: any) => void;
export class Server {
  handler: H; listeners: Record<string, ((...a: any[]) => void)[]> = {};
  constructor(h: H) { this.handler = h; }
  on(ev: string, f: (...a: any[]) => void) { (this.listeners[ev] ??= []).push(f); return this; }
  once(ev: string, f: (...a: any[]) => void) { return this.on(ev, f); }
  emit(ev: string, ...a: any[]) { if (ev === "request") this.handler(a[0], a[1]); for (const f of this.listeners[ev] ?? []) f(...a); return true; }
  listen(..._a: unknown[]) { return this; } close() { return this; } closeAllConnections() {}
}
export function createServer(a: any, b?: H) { return new Server((b ?? a) as H); }
export type IncomingMessage = any; export type ServerResponse = any;
export default { createServer, Server };
