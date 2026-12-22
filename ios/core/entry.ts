// Il server di Safe dentro l'app per iPhone. Lo stesso codice di server/ (archivio, API, cartella sincronizzata), eseguito
// da JavaScriptCore: il database, la crittografia del server e i file li fornisce Swift (vedi shim/). Swift riceve le
// richieste della vista web su 127.0.0.1 e le passa a safeRequest; le risposte tornano con N.respond.
import "./shim/globals.ts";
import { Buffer } from "buffer";
import { Store } from "../../server/db.ts";
import { api } from "../../server/api.ts";
import { serve } from "../../server/http.ts";
import { replicate, type Folder } from "../../server/cartella.ts";
import { updateRoute } from "../../server/versioni.ts";
import { releases } from "./fuori.ts";
declare const N: any;
const g = globalThis as any;
let server: any = null, folder: Folder | null = null, store: Store | null = null;
const open = new Map<number, any>();

/** cfg: { url, token, data, dist, version, folder?, remote? }. Con remote solo le pagine: le /api le inoltra Swift. */
g.safeStart = (json: string) => {
  const c = JSON.parse(json), url = new URL(c.url), app = { token: c.token };
  if (c.remote) { server = serve({ url, trustProxy: false, dist: c.dist, app }, [updateRoute(() => releases())]); return "ok"; }
  store = new Store(c.data);
  const bus: { notify?: () => void; folder?: () => unknown; again?: () => void } = {};
  server = serve({ url, trustProxy: false, dist: c.dist, app }, api({ store, url, version: c.version, app: true, bus }));
  if (c.folder) { folder = replicate(store, c.folder, () => bus.notify?.()); bus.folder = folder.state; bus.again = folder.again; }
  server.on("request", (req: any, res: any) => { if (folder && req.method !== "GET") res.once("finish", () => folder!.soon()); });
  return "ok";
};
/** L'app torna in primo piano: la cartella si rilegge subito. */
g.safeWake = () => { folder?.soon(); };
g.safeStop = () => { folder?.stop(); folder = null; store?.close(); store = null; server = null; };

g.safeRequest = (id: number, method: string, path: string, headersJson: string, body64: string) => {
  const headers = JSON.parse(headersJson), body = body64 ? Buffer.from(body64, "base64") : null;
  const ev: Record<string, ((...a: any[]) => void)[]> = {};
  const on = (n: string, f: (...a: any[]) => void) => { (ev[n] ??= []).push(f); }, emit = (n: string, ...a: any[]) => { const l = ev[n] ?? []; ev[n] = []; for (const f of l) f(...a); };
  const req = { method, url: path, headers, complete: true, socket: { remoteAddress: "127.0.0.1" }, async *[Symbol.asyncIterator]() { if (body) yield body; } };
  let head = false, ended = false;
  const res = {
    get headersSent() { return head; }, statusCode: 200,
    writeHead(status: number, h: Record<string, string>) { head = true; N.respond(id, "head", JSON.stringify({ status, headers: h })); return res; },
    write(chunk: string | Uint8Array) { if (ended) return false; if (!head) res.writeHead(200, {}); N.respond(id, "data", Buffer.from(chunk as any).toString("base64")); return true; },
    end(chunk?: string | Uint8Array) { if (ended) return res; if (!head) res.writeHead(200, {}); ended = true; N.respond(id, "end", chunk ? Buffer.from(chunk as any).toString("base64") : ""); open.delete(id); emit("finish"); emit("close"); return res; },
    on(n: string, f: (...a: any[]) => void) { on(n, f); return res; }, once(n: string, f: (...a: any[]) => void) { on(n, f); return res; },
    setHeader() {}, destroy() { res.end(); },
  };
  open.set(id, { res, emit });
  if (!server) return res.writeHead(503, { "Content-Type": "text/plain" }).end("");
  server.emit("request", req, res);
};
/** La vista web ha chiuso la connessione (per esempio il flusso /api/live). */
g.safeClosed = (id: number) => { const o = open.get(id); if (o) { open.delete(id); o.emit("close"); } };
