// Le sole richieste che il server fa verso Internet: icone dei siti e password violate; dentro le app, anche il numero
// dell'ultima versione. Tutto il resto resta in casa.
// Un'icona arriva da un indirizzo scelto da chi usa Safe: senza controlli il server diventerebbe una porta verso la rete
// interna (router, NAS, metadati del cloud). Quindi: DNS risolto qui, ogni indirizzo controllato, connessione proprio
// a quell'indirizzo (un secondo DNS che risponde diverso non conta), redirect ricontrollati uno per uno.
import http from "node:http";
import https from "node:https";
import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import { Err } from "./http.ts";
import { MAX, RELEASES } from "./versioni.ts";

// ---------- indirizzi pubblici ----------
const closed = new BlockList();
for (const [a, n] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24],
  ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4]] as const) closed.addSubnet(a, n, "ipv4");
// IPv6: si accetta solo l'unicast globale (2000::/3), tolti documentazione, Teredo, 6to4 (che porterebbero a IPv4 qualsiasi) e ORCHID
const global6 = new BlockList(); global6.addSubnet("2000::", 3, "ipv6");
const closed6 = new BlockList();
for (const [a, n] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]] as const) closed6.addSubnet(a, n, "ipv6");
/** true solo per un indirizzo raggiungibile su Internet: niente casa, loopback, link-local, CGNAT, multicast, documentazione. */
export function isPublic(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) return !closed.check(ip, "ipv4");
  if (v !== 6) return false;
  // ::ffff:10.0.0.1, NAT64 e simili stanno fuori da 2000::/3: rifiutati insieme a loopback, ULA e link-local
  return global6.check(ip, "ipv6") && !closed6.check(ip, "ipv6");
}

export interface Net { /** solo per le prove: quali indirizzi contano come pubblici */ isPublic?: (ip: string) => boolean; /** solo per le prove: porte diverse da 80 e 443 */ anyPort?: boolean }
const UA = "Safe password manager";

/** Un indirizzo fra quelli che il DNS da' per il nome, tutti controllati: se uno solo e' interno, niente. */
async function resolve(host: string, net: Net): Promise<{ address: string; family: number }> {
  const ok = net.isPublic ?? isPublic, bare = host.replace(/^\[|\]$/g, "");
  const all = isIP(bare) ? [{ address: bare, family: isIP(bare) }] : await lookup(bare, { all: true, verbatim: true }).catch(() => { throw new Err(502, "icona", { motivo: "dns" }); });
  if (!all.length || all.some((a) => !ok(a.address))) throw new Err(400, "indirizzo");
  return all[0];
}
function target(u: URL, net: Net) {
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new Err(400, "indirizzo");
  if (u.username || u.password) throw new Err(400, "indirizzo");
  if (!net.anyPort && u.port && u.port !== (u.protocol === "https:" ? "443" : "80")) throw new Err(400, "indirizzo");
}

/** GET con redirect seguiti a mano (al massimo 3), DNS e indirizzo controllati a ogni passo, corpo al massimo `max` byte. */
export async function safeGet(start: string, o: { max: number; accept: string; signal: AbortSignal; net?: Net; /** oltre `max` ci si ferma e si tiene l'inizio, invece di rifiutare */ cut?: boolean }): Promise<{ url: URL; type: string; body: Buffer }> {
  const net = o.net ?? {};
  let u: URL; try { u = new URL(start); } catch { throw new Err(400, "indirizzo"); }
  for (let hop = 0; ; hop++) {
    target(u, net);
    const where = await resolve(u.hostname, net), lib = u.protocol === "https:" ? https : http;
    const res = await new Promise<http.IncomingMessage>((ok, no) => {
      const req = lib.request(u, {
        method: "GET", signal: o.signal, agent: false, headers: { "User-Agent": UA, Accept: o.accept, "Accept-Encoding": "identity" },
        // ci si collega all'indirizzo appena controllato, qualunque cosa dica un secondo DNS; il certificato resta quello del nome
        lookup: (_h: string, opts: { all?: boolean }, cb: (...a: any[]) => void) => (opts?.all ? cb(null, [where]) : cb(null, where.address, where.family)),
        servername: isIP(u.hostname.replace(/^\[|\]$/g, "")) ? undefined : u.hostname,
      } as https.RequestOptions, ok);
      req.on("error", no); req.end();
    }).catch((e) => { throw e instanceof Err ? e : new Err(502, "icona", { motivo: o.signal.aborted ? "tempo" : "rete" }); });
    if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
      res.destroy();
      if (hop >= 3) throw new Err(502, "icona", { motivo: "redirect" });
      try { u = new URL(res.headers.location, u); } catch { throw new Err(400, "indirizzo"); }
      continue;
    }
    if (res.statusCode !== 200) { res.destroy(); throw new Err(502, "icona", { motivo: `http ${res.statusCode}` }); }
    if (!o.cut && Number(res.headers["content-length"] ?? 0) > o.max) { res.destroy(); throw new Err(413, "troppo_grande"); }
    const parts: Buffer[] = []; let n = 0;
    try { for await (const c of res) { n += c.length; if (n > o.max && o.cut) { parts.push(c.subarray(0, c.length - (n - o.max))); res.destroy(); break; } if (n > o.max) { res.destroy(); throw new Err(413, "troppo_grande"); } parts.push(c); } }
    catch (e) { throw e instanceof Err ? e : new Err(502, "icona", { motivo: o.signal.aborted ? "tempo" : "rete" }); }
    return { url: u, type: String(res.headers["content-type"] ?? "").split(";")[0].trim().toLowerCase(), body: Buffer.concat(parts) };
  }
}

// ---------- icone ----------
/** Il tipo si decide dai primi byte, non da cio' che dice il sito: solo immagini a punti, mai SVG o HTML. */
export function imageType(b: Buffer): string | null {
  const s = (a: number, z: number) => b.subarray(a, z).toString("latin1");
  if (b.length < 12) return null;
  if (b[0] === 0x89 && s(1, 4) === "PNG") return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (s(0, 4) === "GIF8") return "image/gif";
  if (s(0, 4) === "RIFF" && s(8, 12) === "WEBP") return "image/webp";
  if (b[0] === 0 && b[1] === 0 && b[2] === 1 && b[3] === 0) return "image/x-icon";
  if (s(4, 8) === "ftyp" && /^avi[fs]$/.test(s(8, 12))) return "image/avif";
  if (s(0, 2) === "BM") return "image/bmp";
  return null;
}
const ICON_MAX = 1024 * 1024;
async function image(url: string, signal: AbortSignal, net?: Net): Promise<{ type: string; body: Buffer }> {
  const r = await safeGet(url, { max: ICON_MAX, accept: "image/avif,image/webp,image/png,image/*;q=0.8", signal, net });
  const kind = imageType(r.body);
  if (!r.type.startsWith("image/") || r.type.includes("svg") || !kind) throw new Err(415, "immagine");
  return { type: kind, body: r.body };
}
/** Le icone dichiarate nella pagina: prima quelle grandi (apple-touch-icon), mai SVG o data:. */
function declared(html: string, base: URL): string[] {
  const out: { href: string; score: number }[] = [];
  for (const tag of html.match(/<link\b[^>]*>/gi) ?? []) {
    const attr = (n: string) => new RegExp(`\\b${n}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag)?.slice(1).find((x) => x !== undefined) ?? "";
    const rel = attr("rel").toLowerCase(), href = attr("href").trim(), type = attr("type").toLowerCase(), size = Number(/(\d+)x\d+/.exec(attr("sizes"))?.[1] ?? 0);
    if (!/\bicon\b|apple-touch-icon/.test(rel) || !href || /^data:/i.test(href) || type.includes("svg") || /\.svg(\?|$)/i.test(href)) continue;
    try { out.push({ href: new URL(href, base).href, score: (rel.includes("apple-touch") ? 1000 : 0) + size }); } catch { /* indirizzo storto: si salta */ }
  }
  return out.sort((a, b) => b.score - a.score).map((x) => x.href).slice(0, 3);
}
/** Un'immagine se l'indirizzo punta a un file; per un dominio o la home di un sito si cercano le icone note. */
export async function fetchIcon(input: string, net?: Net): Promise<{ type: string; body: Buffer }> {
  const signal = AbortSignal.timeout(8000), raw = input.trim();
  let u: URL; try { u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`); } catch { throw new Err(400, "indirizzo"); }
  target(u, net ?? {});
  if (u.pathname !== "/" || u.search) return image(u.href, signal, net);
  const tries: (() => Promise<{ type: string; body: Buffer }>)[] = [
    () => image(new URL("/apple-touch-icon.png", u).href, signal, net),
    async () => {
      const home = await safeGet(u.href, { max: 512 * 1024, accept: "text/html", signal, net, cut: true });
      if (!home.type.includes("html")) throw new Err(415, "immagine");
      for (const href of declared(home.body.toString("utf8"), home.url)) { try { return await image(href, signal, net); } catch (e) { if (e instanceof Err && e.code === "indirizzo") throw e; } }
      throw new Err(404, "icona");
    },
    () => image(new URL("/favicon.ico", u).href, signal, net),
  ];
  let last: unknown = new Err(404, "icona");
  for (const f of tries) {
    try { return await f(); } catch (e) {
      // un redirect verso la rete interna non e' un'icona mancante: si dice e ci si ferma
      if (e instanceof Err && e.code === "indirizzo") throw e;
      last = e; if (signal.aborted) break;
    }
  }
  throw signal.aborted ? new Err(504, "icona", { motivo: "tempo" }) : last instanceof Err && last.status >= 500 ? last : new Err(404, "icona");
}

// ---------- password violate (Have I Been Pwned, k-anonimato) ----------
/** Al servizio arrivano solo i primi 5 caratteri dello SHA-1, e la risposta e' riempita (Add-Padding) perche' anche la sua lunghezza non dica niente. */
export async function pwnedRange(prefix: string, f: typeof fetch = fetch): Promise<string> {
  let r: Response;
  try { r = await f(`https://api.pwnedpasswords.com/range/${prefix}`, { headers: { "Add-Padding": "true", "User-Agent": UA }, redirect: "error", signal: AbortSignal.timeout(8000) }); }
  catch { throw new Err(502, "servizio_esterno"); }
  if (!r.ok) throw new Err(502, "servizio_esterno");
  const text = await r.text();
  if (text.length > 2_000_000 || !text.split(/\r?\n/).every((l) => !l || /^[0-9A-F]{35}:\d+$/.test(l))) throw new Err(502, "servizio_esterno");
  return text;
}

// ---------- versioni uscite (solo nelle app) ----------
export async function releases(f: typeof fetch = fetch): Promise<string> {
  try {
    const r = await f(RELEASES, { headers: { Accept: "application/vnd.github+json", "User-Agent": UA }, signal: AbortSignal.timeout(10000) });
    if (r.ok) { const x = await r.text(); if (x.length <= MAX) return x; }
  } catch { /* sotto */ }
  throw new Err(502, "servizio_esterno");
}
