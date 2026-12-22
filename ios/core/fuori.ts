// Le due richieste verso Internet (icone dei siti e password violate), su iPhone fatte da URLSession in Swift.
// Stesse regole del server: solo https verso nomi pubblici, risposte piccole, immagini vere.
import { Buffer } from "buffer";
import { Err } from "../../server/http.ts";
import { MAX, RELEASES } from "../../server/versioni.ts";
declare const N: any;
export interface Net { isPublic?: (ip: string) => boolean; anyPort?: boolean }
const get = (url: string, accept: string, max: number, extra: Record<string, string> = {}) => new Promise<{ url: string; type: string; status: number; body: Buffer }>((ok, no) =>
  N.fetch(url, JSON.stringify({ Accept: accept, ...extra }), max, (r: string) => { const v = JSON.parse(r); if (v.error) no(new Err(v.error === "indirizzo" ? 400 : 502, v.error)); else ok({ ...v, body: Buffer.from(v.body, "base64") }); }));
function target(u: URL) {
  if (u.protocol !== "https:" || (u.port && u.port !== "443") || u.username || u.password) throw new Err(400, "indirizzo");
  const h = u.hostname.toLowerCase();
  if (!h.includes(".") || /^[\d.]+$/.test(h) || h.includes(":") || /\.(local|lan|home|internal|localhost|arpa)$/.test(h)) throw new Err(400, "indirizzo");
}
export function imageType(b: Buffer): string | null {
  if (b.length < 8) return null;
  if (b[0] === 0x89 && b.toString("latin1", 1, 4) === "PNG") return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8) return "image/jpeg";
  if (b.toString("latin1", 0, 4) === "GIF8") return "image/gif";
  if (b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") return "image/webp";
  if (b[0] === 0 && b[1] === 0 && b[2] === 1 && b[3] === 0) return "image/x-icon";
  return null;
}
async function image(href: string) {
  const u = new URL(href); target(u);
  const r = await get(u.href, "image/*", 512 * 1024); target(new URL(r.url));
  const type = r.status === 200 ? imageType(r.body) : null; if (!type) throw new Err(404, "icona");
  return { type, body: r.body };
}
function declared(html: string, base: string): string[] {
  const out: { href: string; score: number }[] = [];
  for (const [tag] of html.slice(0, 200_000).matchAll(/<link\b[^>]*>/gi)) {
    const attr = (n: string) => new RegExp(`\\b${n}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag)?.slice(1).find((x) => x !== undefined) ?? "";
    const rel = attr("rel").toLowerCase(), href = attr("href").trim(), type = attr("type").toLowerCase(), size = Number(/(\d+)x\d+/.exec(attr("sizes"))?.[1] ?? 0);
    if (!/\bicon\b|apple-touch-icon/.test(rel) || !href || /^data:/i.test(href) || type.includes("svg") || /\.svg(\?|$)/i.test(href)) continue;
    try { out.push({ href: new URL(href, base).href, score: (rel.includes("apple-touch") ? 1000 : 0) + size }); } catch { /* indirizzo storto */ }
  }
  return out.sort((a, b) => b.score - a.score).map((x) => x.href).slice(0, 3);
}
export async function fetchIcon(input: string, _net?: Net): Promise<{ type: string; body: Buffer }> {
  const raw = input.trim(); let u: URL;
  try { u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`); } catch { throw new Err(400, "indirizzo"); }
  target(u);
  if (u.pathname !== "/" || u.search) return image(u.href);
  const tries = [
    () => image(new URL("/apple-touch-icon.png", u).href),
    async () => {
      const home = await get(u.href, "text/html", 512 * 1024); target(new URL(home.url));
      if (!home.type.includes("html")) throw new Err(415, "immagine");
      for (const href of declared(home.body.toString("utf8"), home.url)) { try { return await image(href); } catch (e) { if (e instanceof Err && e.code === "indirizzo") throw e; } }
      throw new Err(404, "icona");
    },
    () => image(new URL("/favicon.ico", u).href),
  ];
  for (const f of tries) { try { return await f(); } catch (e) { if (e instanceof Err && e.code === "indirizzo") throw e; } }
  throw new Err(404, "icona");
}
export async function pwnedRange(prefix: string, _f?: unknown): Promise<string> {
  const r = await get(`https://api.pwnedpasswords.com/range/${prefix}`, "text/plain", 2_000_000, { "Add-Padding": "true" });
  if (r.status !== 200) throw new Err(502, "servizio_esterno");
  const text = r.body.toString("utf8");
  if (!text.split(/\r?\n/).every((l) => !l || /^[0-9A-F]{35}:\d+$/.test(l))) throw new Err(502, "servizio_esterno");
  return text;
}
export async function releases(_f?: unknown): Promise<string> {
  const r = await get(RELEASES, "application/vnd.github+json", MAX);
  if (r.status !== 200) throw new Err(502, "servizio_esterno");
  return r.body.toString("utf8");
}
