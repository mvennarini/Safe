// Il poco HTTP che serve, senza framework: meno codice di altri fra la rete e le password.
import { say } from "./lingua.ts";
import http from "node:http";
import crypto from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { extname, join, relative, sep } from "node:path";
import { isIP } from "node:net";

export class Err extends Error {
  status: number; code: string; extra?: object;
  constructor(status: number, code: string, extra?: object) { super(code); this.status = status; this.code = code; this.extra = extra; }
}
/** Chi chiede, per contare i tentativi. Con IPv6 una casa ha una rete /64 intera (miliardi di indirizzi): conta la rete, non l'indirizzo. */
export function net(ip: string): string {
  const v4 = /^(?:::ffff:)?(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(ip); if (v4) return v4[1]!;
  if (!ip.includes(":")) return ip;
  const [a, b] = ip.split("%")[0]!.toLowerCase().split("::") as [string, string?], head = a ? a.split(":") : [], tail = b ? b.split(":") : [];
  const all = b === undefined ? head : [...head, ...Array(Math.max(0, 8 - head.length - tail.length)).fill("0"), ...tail];
  return `${all.slice(0, 4).map((x) => (parseInt(x, 16) || 0).toString(16)).join(":")}::/64`;
}
/** Le origini delle estensioni per i browser (Chrome, Edge e Brave; Firefox; Safari). */
const EXT = /^(chrome|moz|safari-web)-extension:\/\/[\w.-]+$/i;
export interface Req { method: string; path: string; query: URLSearchParams; body: any; ip: string; /** la rete di `ip`, per i limiti ai tentativi */ net: string; ua: string; cookie: string | null; raw: http.IncomingMessage; res: http.ServerResponse; setCookie: string | null; /** la sessione di chi chiede, se si sa: finisce nel registro */ sid?: string }
export type Handler = (r: Req, params: string[]) => unknown;
/** Quanto puo' essere grande il corpo, e un controllo da fare prima di leggerlo. Torna una funzione da chiamare alla fine.
 * `raw`: il corpo sono byte (application/octet-stream) e arriva come Buffer, senza passare da JSON. */
export interface Limit { max: number; raw?: boolean; before?: (r: Req) => (() => void) | void }
/** Risposta che non e' JSON (allegati, icone). Sempre scaricata come file e con nosniff: il browser non la interpreta mai come pagina. */
export class Raw { body: Buffer; type: string; constructor(body: Buffer, type = "application/octet-stream") { this.body = body; this.type = type; } }
export type Route = [string, string, Handler, Limit?];
/** `app`: Safe gira dentro l'app per Mac. Ogni richiesta, pagine comprese, deve portare il gettone che l'app ha messo nel
 *  suo cookie all'avvio: gli altri programmi del Mac non parlano con questo server nemmeno se trovano la porta. */
export interface Config { url: URL; trustProxy: boolean; dist: string; app?: { token: string } }

const CSP = [
  "default-src 'none'", "script-src 'self' 'wasm-unsafe-eval'", "style-src 'self'", "font-src 'self'", "img-src 'self' data: blob:", "connect-src 'self'",
  "worker-src 'self'", "manifest-src 'self'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'", "require-trusted-types-for 'script'", "trusted-types safe",
].join("; ");
export function headers(https: boolean): Record<string, string> {
  return {
    "Content-Security-Policy": CSP, "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer",
    "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Resource-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=(), publickey-credentials-get=(self), publickey-credentials-create=(self), clipboard-write=(self)",
    "X-Robots-Tag": "noindex, nofollow", ...(https ? { "Strict-Transport-Security": "max-age=63072000" } : {}),
  };
}
const MIME: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".woff2": "font/woff2", ".wasm": "application/wasm", ".webmanifest": "application/manifest+json", ".txt": "text/plain; charset=utf-8" };

/** I file dell'app si leggono tutti all'avvio: un percorso richiesto e' solo una chiave in questa mappa, mai un file su disco. */
export function loadStatic(dir: string) {
  const files = new Map<string, { body: Buffer; type: string }>();
  const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else files.set("/" + relative(dir, p).split(sep).join("/"), { body: readFileSync(p), type: MIME[extname(p)] ?? "application/octet-stream" }); } };
  try { walk(dir); } catch { console.warn(say("Interfaccia non trovata: esegui npm run build.", "Interface not found: run npm run build.")); }
  return files;
}

/** Il cookie che l'app mette nella sua vista web all'avvio, confrontato in tempo costante. */
export function appGate(req: http.IncomingMessage, token: string): boolean {
  const c = Buffer.from((req.headers.cookie ?? "").split(/;\s*/).find((x) => x.startsWith("safe-app="))?.slice(9) ?? ""), g = Buffer.from(token);
  return c.length === g.length && crypto.timingSafeEqual(c, g);
}
const MAX_BODY = 64 * 1024;
async function readBody(req: http.IncomingMessage, max: number, raw = false): Promise<any> {
  if (Number(req.headers["content-length"] ?? 0) > max) throw new Err(413, "troppo_grande");
  if (!(req.headers["content-type"] ?? "").startsWith(raw ? "application/octet-stream" : "application/json")) throw new Err(415, raw ? "byte" : "json");
  const parts: Buffer[] = []; let n = 0;
  try { for await (const c of req) { n += c.length; if (n > max) throw new Err(413, "troppo_grande"); parts.push(c); } }
  // chi se ne va a meta' non e' un errore del server: niente righe nel registro, che altrimenti chiunque potrebbe riempire
  catch (e) { throw e instanceof Err ? e : new Err(400, "interrotta"); }
  if (raw) return Buffer.concat(parts);
  let v; try { v = JSON.parse(Buffer.concat(parts).toString("utf8")); } catch { throw new Err(400, "json"); }
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new Err(400, "json");
  return v;
}

export function serve(cfg: Config, routes: Route[]) {
  const https = cfg.url.protocol === "https:", name = https ? "__Host-safe" : "safe", base = headers(https), files = loadStatic(cfg.dist); let warned = false;
  // l'anteprima dei link (og:image) vuole indirizzi completi: li scrive qui l'indirizzo vero del sito
  const idx = files.get("/index.html"); if (idx) idx.body = Buffer.from(idx.body.toString("utf8").replaceAll("%SAFE_URL%", cfg.url.origin));
  const gate = cfg.app ? cfg.app.token : null;
  const table = routes.map(([m, p, h, l]) => ({ m, l, re: new RegExp(`^/api${p.replace(/:id/g, "([A-Za-z0-9_-]{1,200})")}$`), h }));
  return http.createServer({ headersTimeout: 15e3, requestTimeout: 120e3, maxHeaderSize: 16384 }, async (req, res) => {
    const send = (status: number, body: Buffer | string, h: Record<string, string>) => { res.writeHead(status, { ...base, ...h }); res.end(req.method === "HEAD" ? undefined : body); };
    const json = (status: number, v: unknown, h: Record<string, string> = {}) => send(status, JSON.stringify(v ?? {}), { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...h });
    let after: (() => void) | void = undefined;
    try {
      if (gate && !appGate(req, gate)) { res.writeHead(403, { ...base, "Content-Type": "text/plain" }); res.end(); return; }
      let u: URL; try { u = new URL(req.url ?? "/", cfg.url); } catch { throw new Err(400, "indirizzo"); } // per esempio "//"
      const method = req.method ?? "GET";
      if (!u.pathname.startsWith("/api/")) {
        if (method !== "GET" && method !== "HEAD") return json(405, { error: "metodo" });
        // le pagine dell'app sono tutte index.html; un file con estensione che non c'e' resta un 404
        const f = files.get(u.pathname) ?? (extname(u.pathname) ? undefined : files.get("/index.html"));
        if (!f) return send(404, "404", { "Content-Type": "text/plain" });
        return send(200, f.body, { "Content-Type": f.type, "Cache-Control": u.pathname.startsWith("/assets/") || u.pathname.startsWith("/fonts/") ? "public, max-age=31536000, immutable" : "no-cache" });
      }
      const path = u.pathname.slice(4);
      let hit: RegExpExecArray | null = null;
      const route = table.find((t) => t.m === method && (hit = t.re.exec(u.pathname)));
      if (!route) throw new Err(404, "non_trovato");
      // l'estensione per i browser: un'origine che nessun sito puo' dichiarare; la sessione le arriva nel corpo e torna in un'intestazione
      // (mai in un cookie), quindi una pagina qualsiasi non puo' usarla: per mandare un'intestazione a un'altra origine servirebbe un
      // permesso CORS che questo server non da' mai
      // Chrome non manda Origin sulle GET dell'estensione: li' basta l'intestazione della sessione, che un sito non puo' aggiungere
      const hdr = String(req.headers["x-safe-sessione"] ?? "") || null, ext = EXT.test(String(req.headers.origin ?? "")) || (!!hdr && !req.headers.origin);
      if (method !== "GET") {
        // contro le richieste da altri siti: origine esatta, oltre al cookie SameSite=Strict e al corpo JSON
        if (req.headers.origin !== cfg.url.origin && !ext) throw new Err(403, "origine", { atteso: cfg.url.origin });
      }
      const sfs = req.headers["sec-fetch-site"];
      if (sfs && sfs !== "same-origin" && sfs !== "none" && !ext) throw new Err(403, "origine");
      if (!cfg.trustProxy && !warned && req.headers["x-forwarded-for"]) { warned = true; console.warn(say("Le richieste arrivano da un proxy ma TRUST_PROXY non e' 1: per i limiti ai tentativi tutti i visitatori sembrano lo stesso.", "Requests come through a proxy but TRUST_PROXY is not 1: for the attempt limits every visitor looks like the same one.")); }
      // l'indirizzo dichiarato dal proxy vale solo se la richiesta arriva davvero da un proxy della rete locale o della macchina
      const peer = (req.socket.remoteAddress ?? "").replace(/^::ffff:/, ""), near = /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::1$|f[cd])/i.test(peer);
      const fwd = cfg.trustProxy && near ? String(req.headers["x-forwarded-for"] ?? "").split(",").pop()!.trim() : "";
      const ip = isIP(fwd) ? fwd : req.socket.remoteAddress ?? "";
      const r: Req = {
        method, path, query: u.searchParams, body: {}, ip, net: net(ip), ua: String(req.headers["user-agent"] ?? "").slice(0, 300),
        cookie: ext ? hdr : (req.headers.cookie ?? "").split(/;\s*/).find((c) => c.startsWith(name + "="))?.slice(name.length + 1) ?? null, raw: req, res, setCookie: null,
      };
      after = route.l?.before?.(r);
      if (method !== "GET") r.body = await readBody(req, route.l?.max ?? MAX_BODY, route.l?.raw);
      const out = await route.h(r, hit!.slice(1));
      if (res.headersSent) return;
      if (out instanceof Raw) return send(200, out.body, { "Content-Type": out.type, "Content-Disposition": "attachment", "Cache-Control": "no-store", "Content-Length": String(out.body.length) });
      if (ext) return json(200, r.setCookie === null ? out : { ...(out as object), sessione: r.setCookie || null });
      json(200, out, r.setCookie === null ? {} : { "Set-Cookie": `${name}=${r.setCookie}; Path=/; HttpOnly; SameSite=Strict${https ? "; Secure" : ""}; Max-Age=${r.setCookie ? 7776000 : 0}` });
    } catch (e) {
      if (res.headersSent) { res.end(); return; }
      if (e instanceof Err) return json(e.status, { error: e.code, ...e.extra }, req.complete ? {} : { Connection: "close" }); // il resto di un corpo rifiutato non si legge
      console.error(say("Errore interno:", "Internal error:"), e instanceof Error ? e.stack : e);
      json(500, { error: "interno" });
    } finally { after?.(); }
  });
}
