// L'app per Mac con un server Safe di casa. Le pagine arrivano dall'app, firmate e sempre le stesse: non dal server, che
// cosi' non puo' cambiare il codice che legge la password. Le chiamate /api passano da qui al server vero.
// Il cookie della sessione resta qui (in un file leggibile solo dall'utente), mai nella vista web.
import http from "node:http";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";
import { Readable } from "node:stream";
import { appGate, headers, loadStatic } from "./http.ts";
import { releases } from "./fuori.ts";
import { updates } from "./versioni.ts";

const MAX = 30 * 1024 * 1024;
/** Dal server di casa arrivano solo dati. Qualsiasi altro tipo (pagine, programmi, stili) diventa byte senza significato, da
 *  scaricare e basta: servito da qui avrebbe la stessa origine delle pagine di Safe. Uguale in Proxy.swift e Proxy.kt. */
export function onlyData(type: string | null): { "Content-Type": string; "Content-Disposition"?: string } {
  const t = (type ?? "").split(";")[0]!.trim().toLowerCase();
  if (t === "application/json" || t === "text/event-stream") return { "Content-Type": `${t}; charset=utf-8` };
  return { "Content-Type": /^image\/(png|jpeg|gif|webp|x-icon|vnd\.microsoft\.icon)$/.test(t) ? t : "application/octet-stream", "Content-Disposition": "attachment" };
}
export function bridge(o: { url: URL; dist: string; token: string; remote: URL; data: string; /** solo per le prove */ fetch?: typeof fetch }) {
  const news = updates(() => releases(o.fetch));
  const files = loadStatic(o.dist), base = headers(false), jarFile = join(o.data, "sessione"), name = o.remote.protocol === "https:" ? "__Host-safe" : "safe";
  let jar = existsSync(jarFile) ? readFileSync(jarFile, "utf8").trim() : "";
  const keep = (v: string) => { jar = v; writeFileSync(jarFile, v, { mode: 0o600 }); };
  return http.createServer({ headersTimeout: 15e3, requestTimeout: 0 }, async (req, res) => {
    const fail = (status: number, text: string) => { if (!res.headersSent) res.writeHead(status, { ...base, "Content-Type": "text/plain" }); res.end(text); };
    if (!appGate(req, o.token)) return fail(403, "");
    const u = new URL(req.url ?? "/", o.url), method = req.method ?? "GET";
    if (!u.pathname.startsWith("/api/")) {
      if (method !== "GET" && method !== "HEAD") return fail(405, "");
      const f = files.get(u.pathname) ?? (extname(u.pathname) ? undefined : files.get("/index.html"));
      if (!f) return fail(404, "404");
      res.writeHead(200, { ...base, "Content-Type": f.type, "Cache-Control": "no-cache" }); return res.end(method === "HEAD" ? undefined : f.body);
    }
    // la versione dell'app e' una cosa dell'app: il server di casa non c'entra e non lo sa
    if (u.pathname === "/api/aggiornamento" && method === "GET") { try { const v = JSON.stringify(await news()); res.writeHead(200, { ...base, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }); return res.end(v); } catch { return fail(502, "rete"); } }
    try {
      const parts: Buffer[] = []; let n = 0;
      if (method !== "GET" && method !== "HEAD") for await (const c of req) { n += c.length; if (n > MAX) return fail(413, ""); parts.push(c); }
      const h: Record<string, string> = { "User-Agent": "Safe per Mac", Accept: String(req.headers.accept ?? "*/*") };
      if (req.headers["content-type"]) h["Content-Type"] = String(req.headers["content-type"]);
      if (method !== "GET") h.Origin = o.remote.origin; // il server controlla che le scritture arrivino dal suo indirizzo
      if (jar) h.Cookie = `${name}=${jar}`;
      const r = await fetch(new URL(u.pathname + u.search, o.remote), { method, headers: h, body: parts.length ? Buffer.concat(parts) : undefined, redirect: "error", signal: u.pathname === "/api/live" ? undefined : AbortSignal.timeout(300e3) });
      for (const c of r.headers.getSetCookie()) {
        const m = new RegExp(`^${name}=([^;]*)`).exec(c); if (!m) continue;
        keep(/max-age=0\b/i.test(c) || !m[1] ? "" : m[1]);
      }
      const out: Record<string, string> = { ...base, ...onlyData(r.headers.get("content-type")) };
      for (const k of ["cache-control", "content-length"]) { const v = r.headers.get(k); if (v) out[k] = v; }
      res.writeHead(r.status, out);
      if (!r.body) return res.end();
      const body = Readable.fromWeb(r.body as never); req.on("close", () => body.destroy()); body.on("error", () => res.end()); body.pipe(res);
    } catch { fail(502, "rete"); } // per l'app e' come essere offline: legge la sua copia e riprova
  });
}
