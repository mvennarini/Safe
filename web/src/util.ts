import { lang, t } from "./i18n.ts";
import { getState } from "./engine.ts";
import { APP, native } from "./app.ts";
import type { Item, Kind } from "./types.ts";

// ---------- appunti ----------
let wipeAt = 0, timer = 0;
/** Forza delle password gia' calcolate: si svuota al blocco, perche' le chiavi sono le password stesse. */
const strengthCache = new Map<string, number>();
async function clear() { try { if (APP) await native("appunti-svuota"); else await navigator.clipboard.writeText(""); wipeAt = 0; } catch { /* la pagina non e' in primo piano: si riprova al ritorno */ } }
addEventListener("focus", () => { if (wipeAt && Date.now() > wipeAt) void clear(); });
// bloccando o chiudendo la pagina un segreto copiato non resta negli appunti (se il browser lo permette in quel momento)
const flush = () => { if (wipeAt) { clearTimeout(timer); void clear(); } strengthCache.clear(); };
addEventListener("safe-chiusa", flush); addEventListener("pagehide", flush);
/** Copia e, se e' un segreto, svuota gli appunti dopo il tempo scelto. */
export async function copy(s: string, secret = false): Promise<void> {
  const sec = getState().profile?.prefs.clearClipboard ?? 30;
  // nell'app copia il Mac: i segreti sono segnati come nascosti (i gestori degli appunti non li tengono) e si svuotano anche ad app in secondo piano
  if (APP) { await native("appunti", { text: s, secret, after: secret ? sec : 0 }); if (secret && sec) wipeAt = Date.now() + sec * 1000; return; }
  await navigator.clipboard.writeText(s); clearTimeout(timer); wipeAt = 0;
  if (secret && sec) { wipeAt = Date.now() + sec * 1000; timer = window.setTimeout(clear, sec * 1000); }
}

// ---------- caso ----------
/** Numero casuale da 0 a n-1 senza preferenze: i valori in eccesso si scartano. */
export function pick(n: number): number { const max = Math.floor(2 ** 32 / n) * n, a = new Uint32Array(1); do crypto.getRandomValues(a); while (a[0] >= max); return a[0] % n; }
/** Opzioni del generatore (si salvano nel browser: non sono segrete). */
export interface GenOptions {
  mode: "random" | "words" | "pin"; length: number; words: number; pin: number;
  lower: boolean; upper: boolean; digits: boolean; symbols: boolean; clear: boolean;
  /** Simboli ammessi, scelti uno per uno. */ symbolSet: string; /** Caratteri da non usare mai. */ exclude: string;
  minDigits: number; minSymbols: number;
  sep: string; caps: boolean; wordNum: boolean;
}
export const SYMBOLS = "!@#$%^&*()-_=+[]{};:,.?/~<>|";
export const COMMON_SYMBOLS = "!@#$%&*?-_";
export const GEN: GenOptions = { mode: "random", length: 24, words: 6, pin: 6, lower: true, upper: true, digits: true, symbols: true, clear: true, symbolSet: "!@#$%&*()-_=+[]{};:,.?", exclude: "", minDigits: 1, minSymbols: 1, sep: "-", caps: false, wordNum: false };
const GEN_KEY = "generatore";
export const genPrefs = (): GenOptions => { try { return { ...GEN, ...JSON.parse(localStorage.getItem(GEN_KEY) ?? "{}") }; } catch { return GEN; } };
export const saveGenPrefs = (o: GenOptions) => localStorage.setItem(GEN_KEY, JSON.stringify(o));
const SETS = { lower: "abcdefghijklmnopqrstuvwxyz", upper: "ABCDEFGHIJKLMNOPQRSTUVWXYZ", digits: "0123456789" };
let words: string[] | null = null;
async function wordList() {
  if (words) return words;
  // le parole nella lingua dell'app: in inglese la lista dell'EFF, fatta apposta; in italiano le parole comuni del dizionario di zxcvbn
  if (lang === "en") return (words = (await import("./parole-en.ts")).default.split(" "));
  const m = (await import("@zxcvbn-ts/language-it")).dictionary["commonWords-it"] as string[];
  return (words = [...new Set(m.filter((w) => /^[a-z]{4,8}$/.test(w)))].slice(0, 7776));
}
export async function generate(o: GenOptions): Promise<{ value: string; bits: number }> {
  if (o.mode === "pin") { const n = Math.max(4, Math.min(12, o.pin)); return { value: Array.from({ length: n }, () => String(pick(10))).join(""), bits: n * Math.log2(10) }; }
  if (o.mode === "words") {
    const l = await wordList(), w = Array.from({ length: o.words }, () => { const x = l[pick(l.length)]; return o.caps ? x[0].toUpperCase() + x.slice(1) : x; });
    let bits = o.words * Math.log2(l.length);
    if (o.wordNum) { const i = pick(w.length); w[i] += String(pick(10)); bits += Math.log2(10 * w.length); }
    return { value: w.join(o.sep), bits };
  }
  const drop = (x: string) => [...x].filter((c) => !(o.clear && /[Il1O0o|]/.test(c)) && !o.exclude.includes(c)).join("");
  const lower = o.lower ? drop(SETS.lower) : "", upper = o.upper ? drop(SETS.upper) : "", digits = o.digits ? drop(SETS.digits) : "", symbols = o.symbols ? drop(o.symbolSet) : "";
  const sets = [lower, upper, digits, symbols].filter(Boolean); if (!sets.length) sets.push(drop(SETS.lower) || SETS.lower);
  const all = sets.join(""), n = Math.max(4, o.length);
  // prima i caratteri obbligatori (uno per tipo, piu' i minimi di numeri e simboli), poi il resto a caso, poi si mescola tutto
  const need: string[] = [];
  for (const x of sets) need.push(x[pick(x.length)]);
  for (let i = 1; digits && i < o.minDigits; i++) need.push(digits[pick(digits.length)]);
  for (let i = 1; symbols && i < o.minSymbols; i++) need.push(symbols[pick(symbols.length)]);
  const v = need.slice(0, n); while (v.length < n) v.push(all[pick(all.length)]);
  for (let i = v.length - 1; i > 0; i--) { const j = pick(i + 1); [v[i], v[j]] = [v[j], v[i]]; }
  return { value: v.join(""), bits: n * Math.log2(all.length) };
}
/** Quanto ci metterebbe in media un attacco da cento miliardi di tentativi al secondo (molte schede video), a parole. */
export function crackTime(bits: number) {
  const s = 2 ** (bits - 1) / 1e11, y = s / 31557600;
  if (s < 1) return t("un istante", "an instant"); if (s < 3600) return t(`${Math.ceil(s / 60)} minuti`, `${Math.ceil(s / 60)} minutes`);
  if (s < 86400 * 2) return t(`${Math.ceil(s / 3600)} ore`, `${Math.ceil(s / 3600)} hours`); if (y < 2) return t(`${Math.ceil(s / 86400)} giorni`, `${Math.ceil(s / 86400)} days`);
  if (y < 1e3) return t(`${Math.round(y)} anni`, `${Math.round(y)} years`); if (y < 1e6) return t(`${Math.round(y / 1e3)} mila anni`, `${Math.round(y / 1e3)} thousand years`);
  if (y < 1e9) return t(`${Math.round(y / 1e6)} milioni di anni`, `${Math.round(y / 1e6)} million years`); if (y < 1e12) return t(`${Math.round(y / 1e9)} miliardi di anni`, `${Math.round(y / 1e9)} billion years`);
  return t("più dell'età dell'universo, molte volte", "many times the age of the universe");
}

// ---------- robustezza ----------
let checker: Promise<(p: string, hints: string[]) => number> | null = null;
const load = () => (checker ??= (async () => {
  const [{ ZxcvbnFactory }, common, it, en] = await Promise.all([import("@zxcvbn-ts/core"), import("@zxcvbn-ts/language-common"), import("@zxcvbn-ts/language-it"), import("@zxcvbn-ts/language-en")]);
  const z = new ZxcvbnFactory({ graphs: common.adjacencyGraphs, dictionary: { ...common.dictionary, ...it.dictionary, ...en.dictionary } } as any), cache = strengthCache;
  return (p, hints) => { const k = p.slice(0, 80), hit = hints.length ? undefined : cache.get(k); if (hit !== undefined) return hit; const g = z.check(k, hints).guessesLog10; if (!hints.length) cache.set(k, g); return g; };
})());
/** Tentativi necessari, come potenza di 10. */
export const guesses = async (p: string, hints: string[] = []) => (p ? (await load())(p, hints) : 0);
export const level = (g: number): 0 | 1 | 2 | 3 | 4 => (g < 6 ? 0 : g < 8 ? 1 : g < 10 ? 2 : g < 14 ? 3 : 4);
export const levelName = (l: number) => [t("Debolissima", "Very weak"), t("Debole", "Weak"), t("Discreta", "Fair"), t("Buona", "Good"), t("Ottima", "Excellent")][l];
/** La password principale deve essere almeno a questo livello. */
export const MASTER_MIN = 12;

// ---------- codici 2FA nelle voci ----------
export interface Otp { secret: string; digits: number; period: number; hash: "SHA-1" | "SHA-256" | "SHA-512" }
export function parseOtp(s: string): Otp | null {
  let secret = s.trim(), digits = 6, period = 30, hash: Otp["hash"] = "SHA-1";
  if (/^otpauth:/i.test(secret)) { try { const u = new URL(secret); secret = u.searchParams.get("secret") ?? ""; digits = Number(u.searchParams.get("digits") ?? 6); period = Number(u.searchParams.get("period") ?? 30); const a = (u.searchParams.get("algorithm") ?? "SHA1").toUpperCase().replace("-", ""); hash = a === "SHA256" ? "SHA-256" : a === "SHA512" ? "SHA-512" : "SHA-1"; } catch { return null; } }
  secret = secret.replace(/[\s=-]/g, "").toUpperCase();
  return /^[A-Z2-7]{8,}$/.test(secret) && digits >= 6 && digits <= 8 && period >= 10 ? { secret, digits, period, hash } : null;
}
export async function otpCode(o: Otp, now = Date.now()): Promise<string> {
  const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567", out: number[] = []; let v = 0, b = 0;
  for (const ch of o.secret) { v = (v << 5) | A.indexOf(ch); b += 5; if (b >= 8) { out.push((v >>> (b - 8)) & 255); b -= 8; } v &= (1 << b) - 1; }
  const msg = new DataView(new ArrayBuffer(8)); msg.setBigUint64(0, BigInt(Math.floor(now / 1000 / o.period)));
  const k = await crypto.subtle.importKey("raw", new Uint8Array(out), { name: "HMAC", hash: o.hash }, false, ["sign"]), h = new DataView(await crypto.subtle.sign("HMAC", k, msg.buffer));
  return String((h.getUint32(h.getUint8(h.byteLength - 1) & 15) & 0x7fffffff) % 10 ** o.digits).padStart(o.digits, "0");
}

// ---------- voci ----------
/** Com'e' fatto ogni tipo di voce. I tipi nuovi tengono i loro campi in `extra`; user/pass/urls/totp/expires dicono quali campi comuni usano. */
export interface TypeField { k: string; l: string; secret?: boolean; mono?: boolean; long?: boolean; hint?: string; options?: string[] }
export interface TypeDef { l: string; one: string; user?: boolean; pass?: boolean; urls?: boolean; totp?: boolean; expires?: boolean; fields: TypeField[] }
export const TYPES: Record<Kind, TypeDef> = {
  login: { l: t("Accessi", "Logins"), one: t("Accesso", "Login"), user: true, pass: true, urls: true, totp: true, fields: [] },
  card: { l: t("Carte", "Cards"), one: t("Carta", "Card"), fields: [] },
  identity: { l: t("Identità", "Identities"), one: t("Identità", "Identity"), fields: [{ k: "first", l: t("Nome", "First name") }, { k: "last", l: t("Cognome", "Last name") }, { k: "birth", l: t("Data di nascita", "Date of birth") }, { k: "tax", l: t("Codice fiscale", "Tax code"), mono: true }, { k: "email", l: "Email" }, { k: "phone", l: t("Telefono", "Phone") }, { k: "address", l: t("Indirizzo", "Address"), long: true }] },
  document: { l: t("Documenti", "Documents"), one: t("Documento", "Document"), expires: true, fields: [{ k: "kind", l: t("Tipo di documento", "Document type"), options: [t("Carta d'identità", "ID card"), t("Passaporto", "Passport"), t("Patente", "Driving licence"), t("Tessera sanitaria", "Health card"), t("Altro", "Other")] }, { k: "number", l: t("Numero", "Number"), mono: true }, { k: "holder", l: t("Intestatario", "Holder") }, { k: "issuer", l: t("Rilasciato da", "Issued by") }, { k: "issued", l: t("Data di rilascio", "Issue date") }] },
  bank: { l: t("Conti", "Bank accounts"), one: t("Conto", "Bank account"), user: true, pass: true, urls: true, totp: true, fields: [{ k: "bank", l: t("Banca", "Bank") }, { k: "holder", l: t("Intestatario", "Holder") }, { k: "iban", l: "IBAN", mono: true }, { k: "bic", l: "BIC / SWIFT", mono: true }, { k: "pin", l: "PIN", secret: true, mono: true }] },
  server: { l: t("Server", "Servers"), one: "Server", user: true, pass: true, totp: true, fields: [{ k: "host", l: t("Indirizzo", "Host"), mono: true }, { k: "port", l: t("Porta", "Port"), mono: true, hint: "22" }] },
  database: { l: "Database", one: "Database", user: true, pass: true, fields: [{ k: "engine", l: t("Tipo", "Engine"), options: ["PostgreSQL", "MySQL", "MariaDB", "SQL Server", "MongoDB", "Redis", "SQLite", "Oracle", t("Altro", "Other")] }, { k: "host", l: t("Indirizzo", "Host"), mono: true }, { k: "port", l: t("Porta", "Port"), mono: true }, { k: "db", l: t("Nome del database", "Database name"), mono: true }] },
  ssh: { l: t("Chiavi SSH", "SSH keys"), one: t("Chiave SSH", "SSH key"), user: true, fields: [{ k: "host", l: t("Server", "Server"), mono: true }, { k: "public", l: t("Chiave pubblica", "Public key"), mono: true, long: true }, { k: "fingerprint", l: t("Impronta", "Fingerprint"), mono: true }, { k: "private", l: t("Chiave privata", "Private key"), secret: true, mono: true, long: true }, { k: "passphrase", l: "Passphrase", secret: true, mono: true }] },
  api: { l: t("Credenziali API", "API credentials"), one: t("Credenziale API", "API credential"), expires: true, fields: [{ k: "endpoint", l: t("Indirizzo", "Endpoint"), mono: true }, { k: "key", l: t("Chiave", "Key"), secret: true, mono: true }, { k: "secret", l: t("Segreto", "Secret"), secret: true, mono: true }] },
  license: { l: t("Licenze", "Licences"), one: t("Licenza", "Licence"), expires: true, fields: [{ k: "product", l: t("Prodotto", "Product") }, { k: "version", l: t("Versione", "Version") }, { k: "key", l: t("Chiave di licenza", "Licence key"), secret: true, mono: true, long: true }, { k: "email", l: t("Registrata a", "Registered to") }] },
  wifi: { l: "Wi-Fi", one: "Wi-Fi", fields: [] },
  note: { l: t("Note", "Notes"), one: t("Nota", "Note"), fields: [] },
};
export const KIND_ORDER = Object.keys(TYPES) as Kind[];
export const emptyItem = (type: Kind): Item => ({ type, title: "", createdAt: Date.now(), updatedAt: Date.now(), ...(TYPES[type].user ? { username: "" } : {}), ...(TYPES[type].pass ? { password: "" } : {}), ...(TYPES[type].urls ? { urls: [""] } : {}), ...(TYPES[type].fields.length ? { extra: {} } : {}), ...(type === "card" ? { card: { holder: "", number: "", expiry: "", cvv: "", pin: "" } } : type === "wifi" ? { password: "", wifi: { ssid: "", security: "WPA" as const } } : {}) });
export function subtitle(i: Item): string {
  const x = i.extra ?? {};
  switch (i.type) {
    case "card": return i.card?.number ? `•••• ${i.card.number.replace(/\D/g, "").slice(-4)}` : i.card?.holder ?? "";
    case "wifi": return i.wifi?.ssid ?? "";
    case "identity": return [x.first, x.last].filter(Boolean).join(" ") || x.email || "";
    case "document": return [x.kind, x.number ? `•••• ${x.number.slice(-4)}` : ""].filter(Boolean).join(" ");
    case "bank": return x.iban ? `${x.iban.replace(/\s/g, "").slice(0, 4)} •••• ${x.iban.replace(/\s/g, "").slice(-4)}` : x.bank || i.username || "";
    case "server": return x.host ? `${i.username ? `${i.username}@` : ""}${x.host}${x.port && x.port !== "22" ? `:${x.port}` : ""}` : i.username || "";
    case "database": return [x.engine, x.host].filter(Boolean).join(" · ") || i.username || "";
    case "ssh": return x.fingerprint ? x.fingerprint.slice(0, 22) : x.host || "";
    case "api": return host(x.endpoint) || "";
    case "license": return [x.product, x.version].filter(Boolean).join(" ");
    default: return i.username || (i.type === "login" ? host(i.urls?.[0]) : "") || "";
  }
}
/** Comando pronto per collegarsi a un server. */
export const sshCommand = (i: Item) => { const x = i.extra ?? {}; if (!x.host) return null; return `ssh ${x.port && x.port !== "22" ? `-p ${x.port} ` : ""}${i.username ? `${i.username}@` : ""}${x.host}`; };
/** Data di scadenza della voce, se ne ha una: documenti e licenze (expires), carte (MM/AA, fine mese). */
export function expiryOf(i: Item): number | null {
  if (i.expires) { const d = Date.parse(i.expires); return Number.isNaN(d) ? null : d; }
  const m = i.type === "card" ? /^(\d{1,2})\s*\/\s*(\d{2,4})$/.exec(i.card?.expiry ?? "") : null;
  if (m) { const y = +m[2] < 100 ? 2000 + +m[2] : +m[2], mo = +m[1]; if (mo >= 1 && mo <= 12) return new Date(y, mo, 0, 23, 59).getTime(); }
  return null;
}
/** Quando la password andrebbe cambiata, se la voce ha un promemoria. */
export const rotateDue = (i: Item) => (i.rotate && i.password ? (i.passwordAt ?? i.createdAt) + i.rotate * 864e5 : null);
export function host(u?: string) { if (!u) return ""; try { return new URL(/^[a-z]+:\/\//i.test(u) ? u : `https://${u}`).hostname.replace(/^www\./, ""); } catch { return u; } }
/** Solo indirizzi web: un "javascript:" importato da un file non deve diventare un collegamento. */
export function safeLink(u: string): string | null { try { const x = new URL(/^[a-z][a-z0-9+.-]*:/i.test(u) ? u : `https://${u}`); return x.protocol === "https:" || x.protocol === "http:" ? x.href : null; } catch { return null; } }
export function matches(i: Item, q: string) {
  const open = Object.entries(i.extra ?? {}).filter(([k]) => !TYPES[i.type]?.fields.find((f) => f.k === k)?.secret).map(([, v]) => v);
  const s = [i.title, i.username, ...(i.urls ?? []), ...(i.tags ?? []), i.folder, i.notes, i.wifi?.ssid, i.card?.holder, ...open].filter(Boolean).join(" ").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
  return q.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").split(/\s+/).every((w) => s.includes(w));
}
export const wifiQr = (i: Item) => { const e = (s: string) => s.replace(/([\\;,":])/g, "\\$1"); return `WIFI:T:${i.wifi!.security};S:${e(i.wifi!.ssid)};${i.wifi!.security === "nopass" ? "" : `P:${e(i.password ?? "")};`};`; };

// ---------- importazione ----------
export function parseCsv(s: string): string[][] {
  const rows: string[][] = []; let row: string[] = [], cell = "", q = false; s = s.replace(/^\uFEFF/, "");
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) { if (ch === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
    else if (ch === '"') q = true; else if (ch === ",") { row.push(cell); cell = ""; } else if (ch === "\n" || ch === "\r") { if (ch === "\r" && s[i + 1] === "\n") i++; row.push(cell); cell = ""; if (row.some(Boolean)) rows.push(row); row = []; } else cell += ch;
  }
  row.push(cell); if (row.some(Boolean)) rows.push(row); return rows;
}
const S = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");
/** Legge l'esportazione JSON non cifrata di Bitwarden e Vaultwarden, o un CSV di Chrome, Safari, Firefox, 1Password e simili. */
/** Percorso di cartella pulito: pezzi senza spazi ai lati, niente pezzi vuoti. */
export const cleanPath = (p: string) => p.split("/").map((x) => x.trim()).filter(Boolean).join("/").slice(0, 300);
export function parseImport(name: string, body: string): Item[] {
  const now = Date.now(), base = { createdAt: now, updatedAt: now };
  if (body.trimStart().startsWith("{")) {
    const j = JSON.parse(body); if (j.encrypted || !Array.isArray(j.items)) throw new Error("formato");
    const folders = new Map<string, string>((j.folders ?? j.collections ?? []).map((f: any) => [f.id, S(f.name)]));
    return j.items.map((b: any): Item => {
      const tag = folders.get(b.folderId) ?? folders.get(b.collectionIds?.[0]), l = b.login ?? {}, cd = b.card ?? {};
      const i: Item = { type: b.type === 3 ? "card" : b.type === 1 ? "login" : "note", title: S(b.name) || "?", notes: S(b.notes), fav: !!b.favorite, folder: tag ? cleanPath(tag) || undefined : undefined, createdAt: Date.parse(b.creationDate) || now, updatedAt: Date.parse(b.revisionDate) || now, fields: (b.fields ?? []).map((f: any) => ({ label: S(f.name), value: S(f.value), hidden: f.type === 1 })) };
      if (i.type === "login") Object.assign(i, { username: S(l.username), password: S(l.password), totp: S(l.totp), urls: (l.uris ?? []).map((u: any) => S(u.uri)).filter(Boolean), passwordAt: Date.parse(l.passwordRevisionDate) || i.updatedAt, history: (b.passwordHistory ?? []).map((h: any) => ({ password: S(h.password), at: Date.parse(h.lastUsedDate) || now })) });
      if (i.type === "card") i.card = { holder: S(cd.cardholderName), number: S(cd.number), expiry: [S(cd.expMonth).padStart(2, "0"), S(cd.expYear).slice(-2)].join("/"), cvv: S(cd.code), pin: "" };
      // identita' e chiavi SSH non hanno un tipo loro: ogni dato diventa un campo, cosi' non si perde nulla
      for (const extra of [b.identity, b.sshKey]) if (extra) for (const [k, v] of Object.entries(extra)) if (v) i.fields!.push({ label: k, value: S(v), hidden: /private|ssn|passport|license/i.test(k) });
      return i;
    });
  }
  const [head, ...rows] = parseCsv(body), h = head.map((x) => x.trim().toLowerCase()), at = (...n: string[]) => h.findIndex((x) => n.includes(x));
  const c = { title: at("name", "title", "titolo"), url: at("url", "website", "login_uri", "urls"), user: at("username", "login_username", "user", "email"), pass: at("password", "login_password"), notes: at("note", "notes", "extra"), totp: at("otpauth", "totp", "login_totp", "otp") };
  if (c.pass < 0) throw new Error("formato");
  return rows.map((r) => ({ ...base, type: "login", title: r[c.title] || host(r[c.url]) || "?", username: r[c.user] ?? "", password: r[c.pass] ?? "", urls: r[c.url] ? [r[c.url]] : [], notes: r[c.notes] ?? "", totp: r[c.totp] ?? "" }));
}
export function download(name: string, body: string, type = "application/json") { void saveBlob(name, new Blob([body], { type })); }
/** Salva un file sul dispositivo. Nella vista web di Android un link "download" non fa nulla: lo salva l'app, dove si sceglie. */
export async function saveBlob(name: string, blob: Blob) {
  if (APP?.platform === "android") {
    const data = await new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).replace(/^data:[^,]*,/, "")); r.onerror = () => no(r.error); r.readAsDataURL(blob); });
    await native("salva", { name, type: blob.type || "application/octet-stream", data }); return;
  }
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
