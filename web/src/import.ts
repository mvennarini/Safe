// Legge le esportazioni degli altri gestori di password e ne fa voci di Safe. Tutto qui, sul dispositivo: niente va in rete.
// Il formato si riconosce dal contenuto, non dal nome del file. Quello che Safe non ha come campo suo diventa un campo in
// piu' della voce: durante un trasloco non si deve perdere niente in silenzio, e cio' che non si puo' portare si dice.
import { strFromU8, unzipSync } from "fflate";
import type { Item, Kind } from "./types.ts";
import { cleanPath, host } from "./nomi.ts";
import { t } from "./i18n.ts";

export interface Imported { from: string; items: Item[]; /** cose che il file contiene e Safe non importa */ passkeys: number; files: number; /** titoli delle voci troppo grandi */ big: string[] }
/** Perche' non si legge: cifrato, un database invece di un'esportazione, troppo grande, sconosciuto. */
export class ImportError extends Error { why: "cifrato" | "database" | "grande" | "formato"; constructor(why: ImportError["why"]) { super(why); this.why = why; } }

const MAX_FILE = 64 * 1024 * 1024, MAX_ITEMS = 50_000, MAX_ITEM = 200_000;
type Row = Record<string, any>;
const S = (v: unknown): string => (typeof v === "string" ? v.trim() : typeof v === "number" || typeof v === "bigint" ? String(v) : "");
const L = (v: unknown): any[] => (Array.isArray(v) ? v.filter((x) => x !== null && x !== undefined) : v === null || v === undefined || v === "" ? [] : [v]);
const SECRET = /pass|pwd|pin\b|cvv|cvc|secret|segret|private|privat|\bkey\b|token|ssn|codice di sicurezza|security code|recovery|risposta|answer/i;
/** Date in secondi, millisecondi o testo. */
const when = (v: unknown): number | undefined => { const s = S(v); if (!s) return undefined; const n = Number(s), d = Number.isFinite(n) ? (n > 1e11 ? n : n * 1000) : Date.parse(s); return Number.isFinite(d) && d > 0 && d < 4e12 ? Math.round(d) : undefined; };
/** AAAA-MM-GG */
const day = (v: unknown) => { const s = S(v), us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s); if (us) return `${us[3]}-${us[1]!.padStart(2, "0")}-${us[2]!.padStart(2, "0")}`; if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10); const w = when(v); return w ? new Date(w).toISOString().slice(0, 10) : ""; };
/** MM/AA da "2027-03", "03/2027", "0327", "202703", "Marzo,2027"... */
function expiry(v: unknown, year?: unknown): string {
  const s = S(v); if (year !== undefined) return S(year) ? `${s.padStart(2, "0")}/${S(year).slice(-2)}` : "";
  let m = /^(\d{4})[-/.]?(\d{2})(?:\D.*)?$/.exec(s); if (m && +m[2]! >= 1 && +m[2]! <= 12 && +m[1]! > 1999) return `${m[2]}/${m[1]!.slice(2)}`;
  m = /^(\d{1,2})\s*[-/. ]?\s*(\d{4}|\d{2})$/.exec(s); if (m && +m[1]! >= 1 && +m[1]! <= 12) return `${m[1]!.padStart(2, "0")}/${m[2]!.slice(-2)}`;
  m = /^([A-Za-z]{3})[a-z]*\D+(\d{4})$/.exec(s); const at = m ? "janfebmaraprmayjunjulaugsepoctnovdec".indexOf(m[1]!.toLowerCase()) : -1; if (m && at >= 0 && at % 3 === 0) return `${String(at / 3 + 1).padStart(2, "0")}/${m[2]!.slice(2)}`;
  return "";
}
/** La chiave 2FA: un indirizzo otpauth o la chiave sola; KeePass con KeeOtp scrive "key=...&step=30". */
const otp = (v: unknown) => { const s = S(v), k = /(?:^|&)key=([^&]+)/i.exec(s); if (!/^otpauth:/i.test(s) && k) { let x = k[1]!; try { x = decodeURIComponent(x); } catch { /* com'e' */ } const step = Number(/step=(\d+)/i.exec(s)?.[1] ?? 30), size = Number(/size=(\d+)/i.exec(s)?.[1] ?? 6); return step === 30 && size === 6 ? x : `otpauth://totp/x?secret=${encodeURIComponent(x)}&period=${step}&digits=${size}`; } return s; };

// ---------- una voce ----------
interface Draft { type: Kind; title?: unknown; username?: unknown; password?: unknown; urls?: unknown; totp?: unknown; notes?: unknown; folder?: unknown; fav?: unknown; tags?: unknown; created?: unknown; updated?: unknown; passwordAt?: unknown; trashed?: boolean; expires?: string;
  card?: Partial<NonNullable<Item["card"]>>; wifi?: Item["wifi"]; extra?: Record<string, unknown>; history?: { password: unknown; at: unknown }[]; fields?: { label: unknown; value: unknown; hidden?: boolean }[] }
const yes = (v: unknown) => v === true || /^(1|true|yes|si|sì)$/i.test(S(v)) || (typeof v === "number" && v > 0);
function item(d: Draft): Item | null {
  const now = Date.now(), fields = (d.fields ?? []).map((f) => ({ label: S(f.label).slice(0, 200), value: S(f.value), hidden: f.hidden ?? SECRET.test(S(f.label)) })).filter((f) => f.value);
  const urls = [...new Set(L(d.urls).map(S).filter((u) => u && !/^https?:\/\/$/.test(u)))], user = S(d.username), pw = typeof d.password === "string" ? d.password : S(d.password), totp = otp(d.totp);
  const extra = Object.fromEntries(Object.entries(d.extra ?? {}).map(([k, v]) => [k, S(v)]).filter(([, v]) => v)) as Record<string, string>;
  let type = d.type; const notes = S(d.notes), title = S(d.title);
  if (type === "login" && !user && !pw && !totp && !urls.length) type = "note";
  const own = type === "login" || type === "bank" || type === "server" || type === "database" || type === "ssh";
  // un tipo che non ha utente, password o siti li tiene come campi
  if (!own) { if (user) fields.push({ label: t("Nome utente", "Username"), value: user, hidden: false }); if (pw && type !== "wifi") fields.push({ label: "Password", value: pw, hidden: true }); }
  else if (type === "ssh" && pw) fields.push({ label: "Password", value: pw, hidden: true });
  if (type !== "login" && type !== "bank") for (const u of urls) fields.push({ label: t("Sito", "Site"), value: u, hidden: false });
  if (totp && !["login", "bank", "server"].includes(type)) fields.push({ label: t("Chiave 2FA", "2FA key"), value: totp, hidden: true });
  const card = type === "card" ? { holder: S(d.card?.holder), number: S(d.card?.number), expiry: S(d.card?.expiry), cvv: S(d.card?.cvv), pin: S(d.card?.pin) } : undefined;
  if (!title && !notes && !user && !pw && !totp && !urls.length && !fields.length && !Object.keys(extra).length && !card?.number && !d.wifi?.ssid) return null;
  const created = when(d.created) ?? when(d.updated) ?? now, updated = when(d.updated) ?? created, history = (d.history ?? []).map((h) => ({ password: S(h.password), at: when(h.at) ?? updated })).filter((h) => h.password).slice(0, 20), tags = [...new Set(L(d.tags).map(S).filter(Boolean))];
  return { type, title: (title || host(urls[0]) || user || "?").slice(0, 500), notes, folder: cleanPath(S(d.folder)) || undefined, fav: yes(d.fav), createdAt: created, updatedAt: updated,
    ...(own ? { username: user } : {}), ...((own && type !== "ssh") || type === "wifi" ? { password: pw } : {}), ...(type === "login" || type === "bank" ? { urls } : {}), ...(totp && ["login", "bank", "server"].includes(type) ? { totp } : {}),
    ...(pw && own ? { passwordAt: when(d.passwordAt) ?? updated } : {}), ...(history.length ? { history } : {}), ...(fields.length ? { fields } : {}), ...(tags.length ? { tags } : {}), ...(Object.keys(extra).length ? { extra } : {}), ...(card ? { card } : {}), ...(type === "wifi" ? { wifi: d.wifi ?? { ssid: "", security: "WPA" as const } } : {}), ...(d.expires ? { expires: d.expires } : {}), ...(d.trashed ? { trashedAt: now } : {}) };
}
const DOC = { id: t("Carta d'identità", "ID card"), passport: t("Passaporto", "Passport"), license: t("Patente", "Driving licence"), other: t("Altro", "Other") };
const lines = (...v: unknown[]) => v.map(S).filter(Boolean).join("\n");
/** Tutto cio' che resta di un oggetto, come campi: chiavi leggibili, valori annidati compresi. */
function rest(o: any, skip: string[] = [], hidden = false, into: NonNullable<Draft["fields"]> = [], name = "", depth = 0) {
  if (depth > 6) return into;
  if (o !== null && typeof o === "object") for (const [k, v] of Object.entries(o)) { if (depth === 0 && skip.includes(k)) continue; const label = Array.isArray(o) ? name : k.replace(/^\$/, "").replace(/[:_]+/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").trim(); rest(v, [], hidden, into, name && !Array.isArray(o) ? `${name} ${label}` : label, depth + 1); }
  else if (S(o) || o === true) into.push({ label: name, value: o === true ? "true" : S(o), ...(hidden ? { hidden: true } : {}) });
  return into;
}

// ---------- CSV ----------
export function parseCsv(s: string, sep?: string): string[][] {
  s = s.replace(/^\uFEFF/, "");
  if (!sep) { let q = false; const n: Record<string, number> = { ",": 0, ";": 0, "\t": 0 }; for (const ch of s) { if (ch === '"') q = !q; else if (!q && ch === "\n") break; else if (!q && ch in n) n[ch]!++; } sep = n["\t"]! > n[","]! && n["\t"]! >= n[";"]! ? "\t" : n[";"]! > n[","]! ? ";" : ","; }
  const rows: string[][] = []; let row: string[] = [], cell = "", q = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    if (q) { if (ch === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
    else if (ch === '"' && !cell) q = true; else if (ch === sep) { row.push(cell); cell = ""; } else if (ch === "\n" || ch === "\r") { if (ch === "\r" && s[i + 1] === "\n") i++; row.push(cell); cell = ""; if (row.some(Boolean)) rows.push(row); row = []; } else cell += ch;
  }
  row.push(cell); if (row.some(Boolean)) rows.push(row); return rows;
}
/** Le colonne che si capiscono, con i nomi che usano i vari gestori. Le altre, se piene, diventano campi della voce. */
const COLS: Record<string, string[]> = {
  title: ["name", "title", "titolo", "nome", "account", "account name", "record name", "display name", "item name", "entry", "service", "label", "password name"],
  url: ["url", "website", "web site", "login_uri", "urls", "uri", "website address", "login url", "site", "sito", "sito web", "web address", "password url", "link", "login_url", "hostname"],
  user: ["username", "login_username", "user", "login", "login name", "user name", "userid", "user id", "nome utente", "utente", "login username"],
  email: ["email", "e-mail", "email address"],
  pass: ["password", "login_password", "pwd", "pass", "login password", "contraseña", "passwort", "mot de passe"],
  notes: ["note", "notes", "extra", "comments", "comment", "commenti", "description", "memo", "notesplain"],
  totp: ["otpauth", "totp", "login_totp", "otp", "otpsecret", "otpurl", "totp secret", "2fa", "one-time password", "authenticator key", "totp url"],
  folder: ["folder", "grouping", "group", "vault", "category", "cartella", "collections", "group name", "folder name", "path"],
  fav: ["fav", "favorite", "favourite", "preferito"], tags: ["tags", "tag", "etichette"],
  created: ["created", "createtime", "timecreated", "creation time", "date created"], updated: ["updated", "modified", "last modified", "modifytime", "date modified"], passAt: ["timepasswordchanged"],
  type: ["type", "itemtype"], more: ["additional_urls"],
};
const DROP = new Set(["httprealm", "formactionorigin", "guid", "timelastused", "icon", "matchurl", "reprompt", "archived", "archivedate", "cardbrand", "uuid", "id"]);
function csv(rows: string[][]): Imported | null {
  const head = (rows[0] ?? []).map((x) => x.trim().toLowerCase()), has = (...n: string[]) => n.every((x) => head.includes(x)), body = rows.slice(1);
  const as = (r: string[]): Row => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""]));
  const done = (from: string, list: (Item | null)[]) => pack(from, list);
  // Dashlane: un file per tipo di dato
  if (has("cc_number", "account_number")) return done("Dashlane", body.map(as).map((r) => S(r.type) === "bank" || (!S(r.cc_number) && S(r.account_number))
    ? item({ type: "bank", title: r.account_name || r.name || r.issuing_bank, extra: { bank: r.issuing_bank, holder: r.account_holder, iban: r.account_number, bic: r.routing_number }, fields: [{ label: t("Paese", "Country"), value: r.country }], notes: r.note })
    : item({ type: "card", title: r.name || r.account_name || r.issuing_bank, card: { holder: r.account_holder, number: r.cc_number, cvv: r.code, expiry: expiry(r.expiration_month, r.expiration_year) }, fields: [{ label: t("Banca", "Bank"), value: r.issuing_bank }, { label: t("Paese", "Country"), value: r.country }], notes: r.note })));
  if (has("type", "number", "issue_date", "expiration_date")) return done("Dashlane", body.map(as).map((r) => item({ type: "document", title: r.name || r.type, expires: day(r.expiration_date) || undefined, extra: { kind: /pass/i.test(r.type) ? DOC.passport : /licen/i.test(r.type) ? DOC.license : /card|identity/i.test(r.type) ? DOC.id : DOC.other, number: r.number, holder: r.name, issuer: r.place_of_issue, issued: day(r.issue_date) }, fields: [{ label: t("Stato", "State"), value: r.state }] })));
  if (has("first_name", "last_name", "date_of_birth")) return done("Dashlane", body.map(as).map((r) => item({ type: "identity", title: r.item_name || lines(r.first_name, r.last_name).replace("\n", " ") || r.email || r.phone_number || r.address || r.type, extra: { first: lines(r.first_name, r.middle_name).replace("\n", " "), last: r.last_name, birth: day(r.date_of_birth), email: r.email, phone: r.phone_number, address: lines(r.address, [r.zip, r.city, r.state].map(S).filter(Boolean).join(" "), r.country) },
    fields: rest(r, ["type", "title", "first_name", "middle_name", "last_name", "date_of_birth", "email", "email_type", "item_name", "phone_number", "address", "zip", "city", "state", "country"]) })));
  // NordPass: tutti i tipi in un file
  if (has("cardholdername", "cardnumber", "type")) return done("NordPass", body.map(as).filter((r) => S(r.type) !== "folder").map((r) => {
    let more: any[] = [], own: any[] = []; try { more = L(JSON.parse(r.additional_urls || "[]")); } catch { /* vuota */ } try { own = L(JSON.parse(r.custom_fields || "[]")); } catch { own = [{ label: "custom_fields", value: r.custom_fields }]; }
    const b = { title: r.name, folder: r.folder, notes: r.note, fields: own.map((f) => ({ label: f?.label, value: f?.value, hidden: f?.type === "hidden" || undefined })) }, k = S(r.type);
    if (k === "credit_card" || (!k && r.cardnumber)) return item({ ...b, type: "card", card: { holder: r.cardholdername, number: r.cardnumber, cvv: r.cvc, pin: r.pin, expiry: expiry(r.expirydate) }, fields: [...b.fields, { label: t("CAP", "ZIP code"), value: r.zipcode }] });
    if (k === "identity") { const n = S(r.full_name).split(/\s+/); return item({ ...b, type: "identity", extra: { first: n.slice(0, -1).join(" ") || n[0], last: n.length > 1 ? n.at(-1) : "", email: r.email, phone: r.phone_number, address: lines(r.address1, r.address2, [r.zipcode, r.city, r.state].map(S).filter(Boolean).join(" "), r.country) } }); }
    return item({ ...b, type: k === "note" ? "note" : "login", username: r.username || r.email, password: r.password, urls: [r.url, ...more] });
  }));
  // Enpass: titolo, poi coppie nome e valore, e la nota da sola in fondo. Le colonne non hanno nome (o si chiamano "Field")
  const PAIR = /^\*?\s*(username|password|e-?mail|url|website|totp|one-time code|cardholder|number)$/i, titled = head[0] === "title" && /^field/.test(head[1] ?? "x");
  const pairs = titled ? body : rows;
  if (titled || (!head.some((h) => COLS.pass!.includes(h)) || PAIR.test((rows[0] ?? [])[1] ?? "")) && pairs.length && pairs.filter((r) => PAIR.test(r[1] ?? "")).length > pairs.length / 2) return done("Enpass", pairs.map((r0) => {
    let r = [...r0]; while (titled && r.length > 1 && !r.at(-1)) r.pop(); const note = r.length % 2 === 0 ? r.pop() : "", kv: { label: string; value: string; hidden?: boolean }[] = []; for (let i = 1; i + 1 < r.length; i += 2) if (r[i + 1]) kv.push({ label: r[i]!.replace(/^\*\s*/, ""), value: r[i + 1]!, ...(r[i]!.startsWith("*") ? { hidden: true } : {}) });
    const take = (...n: string[]) => { const at = kv.findIndex((f) => n.includes(f.label.trim().toLowerCase())); return at < 0 ? "" : kv.splice(at, 1)[0]!.value; }, is = (n: string) => kv.some((f) => f.label.trim().toLowerCase() === n);
    if (is("cardholder") && is("number")) return item({ type: "card", title: r[0], notes: note, card: { holder: take("cardholder"), number: take("number"), cvv: take("cvc"), pin: take("pin"), expiry: expiry(take("expiry date")) }, fields: kv });
    const user = take("username"), urls: string[] = []; for (let u; (u = take("url", "website")); ) urls.push(u);
    return item({ type: "login", title: r[0], notes: note, username: user || take("email", "e-mail"), password: take("password"), totp: take("totp", "one-time code"), urls, fields: kv });
  }));
  const at = (k: string) => head.findIndex((h) => COLS[k]!.includes(h));
  // Keeper non mette i nomi: cartella, titolo, utente, password, sito, note, cartella condivisa, poi coppie nome e valore
  if (at("pass") < 0) {
    if (rows.length && rows.every((r) => r.length >= 6) && rows.every((r) => !r[4] || /^[a-z][\w+.-]*:\/\/|^[^\s@]+\.[a-z]{2,}(?:[/:]|$)|^\d+(\.\d+){3}/i.test(r[4].trim())) && rows.some((r) => r[1] && r[3])) return done("Keeper", rows.map((r) => {
      const fields: { label: string; value: string }[] = []; let code = ""; for (let i = 7; i < r.length; i += 2) { const label = (r[i] ?? "").replace(/^\$/, ""); if (!code && (/^TFC:Keeper$|^oneTimeCode/i.test(label) || /^otpauth:/i.test(r[i + 1] ?? ""))) code = r[i + 1] ?? ""; else fields.push({ label, value: r[i + 1] ?? "" }); }
      return item({ type: "login", folder: (r[0] || r[6] || "").replace(/\\/g, "/"), title: r[1], username: r[2], password: r[3], urls: r[4], notes: r[5], totp: code, fields });
    }));
    if (head.length === 2 && has("title", "note")) return done("Dashlane", body.map((r) => item({ type: "note", title: r[0], notes: r[1] })));
    return null;
  }
  const from = has("grouping", "extra") ? "LastPass" : has("login_uri", "login_password") ? "Bitwarden" : has("matchurl", "pwd") ? "RoboForm" : has("username2", "title") ? "Dashlane" : has("vault", "createtime") ? "Proton Pass" : has("formactionorigin", "guid") ? "Firefox" : has("group", "title", "last modified") ? "KeePassXC" : has("login name", "web site") ? "KeePass" : has("otpauth", "favorite", "archived") ? "1Password" : has("title", "url", "otpauth") ? "Apple" : has("name", "url", "username", "password") && head.length <= 5 ? "Chrome" : "CSV";
  const c = Object.fromEntries(Object.keys(COLS).map((k) => [k, at(k)])) as Record<string, number>, used = new Set(Object.values(c).filter((i) => i >= 0)), rf = head.findIndex((h) => h === "rffieldsv2" || h === "rf_fields");
  const kinds: Record<string, Kind> = { note: "note", notes: "note", securenote: "note", creditcard: "card", card: "card", identity: "identity", login: "login" };
  return done(from, body.map((r) => {
    const g = (k: string) => (c[k]! >= 0 ? r[c[k]!] ?? "" : ""), fields: NonNullable<Draft["fields"]> = [];
    let user = g("user").trim(), type: Kind = kinds[g("type").trim().toLowerCase()] ?? "login", notes = g("notes"), folder = g("folder"), urls: any[] = [g("url")], code = g("totp"); const mail = g("email").trim();
    if (!user) user = mail; else if (mail && mail !== user) fields.push({ label: "Email", value: mail });
    head.forEach((h, i) => { if (!used.has(i) && !DROP.has(h) && i !== rf && r[i] && h !== "fields") { if (COLS.totp!.includes(h) && !code) code = r[i]!; else fields.push({ label: rows[0]![i], value: r[i]! }); } });
    if (from === "LastPass") {
      folder = folder.replace(/\\/g, "/").replace(/^\(none\)$/, "");
      // le note sicure hanno come sito "http://sn"; quelle con un tipo sono righe "Nome:valore"
      if (urls[0] === "http://sn") { urls = []; type = "note"; const m = /^NoteType:(.+)/.exec(notes); if (m) return lastNote(m[1]!.trim(), notes, { title: g("title"), folder, fav: g("fav") }); }
    }
    if (from === "Bitwarden") { urls = urls[0].split(","); const f = head.indexOf("fields"); for (const l of f >= 0 ? (r[f] ?? "").split("\n") : []) { const i = l.indexOf(": "); if (i > 0) fields.push({ label: l.slice(0, i), value: l.slice(i + 2) }); } }
    if (from === "Proton Pass") urls = urls[0].split(/,\s*(?=[a-z]+:\/\/)/i);
    if (from === "KeePassXC") folder = folder.replace(/^[^/]*\/?/, "");
    if (from === "RoboForm") {
      for (const x of rf >= 0 ? r.slice(rf) : []) {
        const v2 = head[rf] === "rffieldsv2", p = x.split(v2 ? "," : ":"); if (p.length < (v2 ? 5 : 3)) continue;
        const label = p[0]!.replace(/\$$/, "").replace(/^-no-name-$/, ""), value = v2 ? p.slice(4).join(",") : p.length === 4 && p[2] === "rck" ? p[1]! : p.slice(2).join(":");
        if (p[0] === "TOTP KEY$") code = value; else if (value && value !== user && value !== g("pass")) fields.push({ label, value, ...(p[3] === "pwd" ? { hidden: true } : {}) });
      }
    }
    return item({ type, title: g("title"), username: user, password: g("pass"), urls, totp: code, notes, folder, fav: g("fav"), tags: g("tags").split(/[,;]/), created: g("created"), updated: g("updated"), passwordAt: g("passAt"), fields });
  }));
}
/** Una nota di LastPass con un tipo: "Nome:valore" a righe, e in fondo "Notes:" con il testo libero. */
function lastNote(kind: string, text: string, base: Pick<Draft, "title" | "folder" | "fav">): Item | null {
  const all: { label: string; value: string }[] = []; let notes = ""; const ls = text.split(/\r?\n/).slice(1);
  for (let i = 0; i < ls.length; i++) { const l = ls[i]!, m = /^([^:]{1,60}):(.*)$/.exec(l); if (m?.[1] === "Notes") { notes = [m[2], ...ls.slice(i + 1)].join("\n"); break; } if (m) all.push({ label: m[1]!, value: m[2]! }); else if (all.length) all.at(-1)!.value += `\n${l}`; else notes += `${l}\n`; }
  const take = (n: string) => { const i = all.findIndex((x) => x.label === n); return i < 0 ? "" : all.splice(i, 1)[0]!.value; }; take("Language");
  const b = { ...base, notes, fields: all };
  if (kind === "Credit Card") return item({ ...b, type: "card", card: { holder: take("Name on Card"), number: take("Number"), cvv: take("Security Code"), expiry: expiry(take("Expiration Date")) } });
  if (kind === "Bank Account") return item({ ...b, type: "bank", extra: { bank: take("Bank Name"), iban: take("IBAN Number") || take("Account Number"), bic: take("SWIFT Code"), pin: take("Pin") } });
  if (kind === "Server") return item({ ...b, type: "server", username: take("Username"), password: take("Password"), extra: { host: take("Hostname") } });
  if (kind === "Database") return item({ ...b, type: "database", username: take("Username"), password: take("Password"), extra: { engine: take("Type"), host: take("Hostname"), port: take("Port"), db: take("Database") } });
  if (kind === "Wi-Fi Password") return item({ ...b, type: "wifi", password: take("Password"), wifi: { ssid: take("SSID"), security: "WPA" } });
  if (kind === "SSH Key") return item({ ...b, type: "ssh", extra: { host: take("Hostname"), private: take("Private Key"), public: take("Public Key"), passphrase: take("Passphrase") } });
  if (kind === "Software License") return item({ ...b, type: "license", extra: { key: take("License Key"), version: take("Version"), product: S(base.title), email: take("Support Email") } });
  if (kind === "Passport" || kind === "Driver's License") return item({ ...b, type: "document", expires: day(take("Expiration Date")) || undefined, extra: { kind: kind === "Passport" ? DOC.passport : DOC.license, number: take("Number"), holder: take("Name"), issuer: take("Issuing Authority") } });
  if (kind === "Address") return item({ ...b, type: "identity", extra: { first: take("First Name"), last: take("Last Name"), birth: day(take("Birthday")), email: take("Email Address"), address: lines(take("Address 1"), take("Address 2"), [take("Zip / Postal Code"), take("City / Town"), take("State")].filter(Boolean).join(" "), take("Country")) } });
  return item({ ...b, type: "note", tags: [kind] });
}

// ---------- JSON ----------
function bitwarden(j: Row): Imported {
  const folders = new Map<string, string>([...L(j.folders), ...L(j.collections)].map((f) => [S(f.id), S(f.name)])); let passkeys = 0, files = 0;
  const list = L(j.items).map((b) => {
    const l = b.login ?? {}, cd = b.card ?? {}, d = b.identity ?? {}, k = b.sshKey ?? {}; passkeys += L(l.fido2Credentials).length; files += L(b.attachments).length;
    const base = { title: b.name, notes: b.notes, fav: b.favorite, folder: folders.get(b.folderId) ?? folders.get(b.collectionIds?.[0]), created: b.creationDate, updated: b.revisionDate, trashed: !!b.deletedDate, fields: L(b.fields).map((f) => ({ label: f.name, value: f.value, hidden: f.type === 1 })), history: L(b.passwordHistory).map((h) => ({ password: h.password, at: h.lastUsedDate })) };
    if (b.type === 1) return item({ ...base, type: "login", username: l.username, password: l.password, totp: l.totp, urls: L(l.uris).map((u) => u.uri), passwordAt: l.passwordRevisionDate });
    if (b.type === 3) return item({ ...base, type: "card", card: { holder: cd.cardholderName, number: cd.number, cvv: cd.code, expiry: S(cd.expMonth) || S(cd.expYear) ? expiry(cd.expMonth, cd.expYear) : "" } });
    if (b.type === 4) return item({ ...base, type: "identity", extra: { first: lines(d.firstName, d.middleName).replace("\n", " "), last: d.lastName, tax: d.ssn, email: d.email, phone: d.phone, address: lines(d.address1, d.address2, d.address3, [d.postalCode, d.city, d.state].map(S).filter(Boolean).join(" "), d.country) }, fields: [...base.fields, ...rest(d, ["firstName", "middleName", "lastName", "ssn", "email", "phone", "address1", "address2", "address3", "postalCode", "city", "state", "country"])] });
    if (b.type === 5) return item({ ...base, type: "ssh", extra: { private: k.privateKey, public: k.publicKey, fingerprint: k.keyFingerprint } });
    return item({ ...base, type: "note", fields: [...base.fields, ...rest({ ...b.bankAccount, ...b.passport, ...b.driversLicense })] });
  });
  return pack("Bitwarden", list, passkeys, files);
}
function proton(j: Row): Imported {
  const list: (Item | null)[] = []; let passkeys = 0, files = 0; const vaults = Object.values(j.vaults ?? {}) as Row[];
  const own = (l: unknown, prefix = "") => L(l).map((f) => ({ label: prefix ? `${prefix}: ${S(f.fieldName)}` : f.fieldName, value: f.data?.content ?? f.data?.totpUri ?? (f.data?.timestamp ? day(typeof f.data.timestamp === "object" ? f.data.timestamp.seconds : f.data.timestamp) : ""), hidden: f.type !== "text" && f.type !== "timestamp" }));
  const parts = (l: unknown) => L(l).flatMap((s) => own(s.sectionFields, S(s.sectionName)));
  for (const v of vaults) for (const x of L(v.items)) {
    const d = x.data ?? {}, m = d.metadata ?? {}, n = d.content ?? {}; passkeys += L(n.passkeys).length; files += L(x.files).length;
    // con una cassaforte sola il suo nome non dice niente; con piu' d'una diventano cartelle
    const base = { title: m.name, notes: m.note, folder: vaults.length > 1 ? S(v.name).replace(/\//g, "-") : "", fav: x.pinned, created: x.createTime, updated: x.modifyTime, trashed: x.state === 2, fields: [...own(d.extraFields), ...parts(n.sections)] };
    const only = (skip: string[]) => rest(Object.fromEntries(Object.entries(n).filter(([, w]) => typeof w !== "object")), skip);
    switch (d.type) {
      case "login": { const u = S(n.itemUsername), e = S(n.itemEmail); list.push(item({ ...base, type: "login", username: u || e, password: n.password, urls: n.urls, totp: n.totpUri, fields: [...(u && e && u !== e ? [{ label: "Email", value: e }] : []), ...base.fields] })); break; }
      case "alias": list.push(item({ ...base, type: "login", username: x.aliasEmail, tags: ["alias"] })); break;
      case "creditCard": list.push(item({ ...base, type: "card", card: { holder: n.cardholderName, number: n.number, cvv: n.verificationNumber, expiry: expiry(n.expirationDate), pin: n.pin } })); break;
      case "identity": { const f = S(n.fullName).split(/\s+/); list.push(item({ ...base, type: "identity", extra: { first: [n.firstName, n.middleName].map(S).filter(Boolean).join(" ") || (n.lastName ? "" : f.slice(0, -1).join(" ") || f[0]), last: n.lastName || (n.firstName || f.length < 2 ? "" : f.at(-1)), birth: day(n.birthdate) || n.birthdate, tax: n.socialSecurityNumber, email: n.email, phone: n.phoneNumber, address: lines(n.organization, n.streetAddress, n.floor, [n.zipOrPostalCode, n.city, n.county, n.stateOrProvince].map(S).filter(Boolean).join(" "), n.countryOrRegion) },
        fields: [...base.fields, ...only(["firstName", "middleName", "lastName", "fullName", "birthdate", "socialSecurityNumber", "email", "phoneNumber", "organization", "streetAddress", "floor", "zipOrPostalCode", "city", "county", "stateOrProvince", "countryOrRegion"]), ...own(n.extraPersonalDetails), ...own(n.extraAddressDetails), ...own(n.extraContactDetails), ...own(n.extraWorkDetails), ...parts(n.extraSections)] })); break; }
      case "sshKey": list.push(item({ ...base, type: "ssh", extra: { private: n.privateKey, public: n.publicKey, fingerprint: n.fingerprint } })); break;
      case "wifi": list.push(item({ ...base, type: "wifi", password: n.password, wifi: { ssid: S(n.ssid), security: n.security === 4 ? "WEP" : S(n.password) ? "WPA" : "nopass" } })); break;
      default: list.push(item({ ...base, type: "note", fields: [...base.fields, ...only([])] }));
    }
  }
  return pack("Proton Pass", list, passkeys, files);
}
function onepassword(j: Row): Imported {
  const list: (Item | null)[] = []; let passkeys = 0, files = 0; const vaults = L(j.accounts).flatMap((a) => L(a.vaults));
  for (const v of vaults) for (const x of L(v.items)) {
    const d = x.details ?? {}, o = x.overview ?? {}, cat = S(x.categoryUuid); if (d.documentAttributes) files++; if (d.passkey || o.passkey) passkeys++;
    const val = (w: any): { value: unknown; hidden?: boolean; kind: string } => {
      const [k, z] = Object.entries(w ?? {}).find(([, q]) => q !== null && q !== undefined && q !== "") ?? ["", ""], y = z as any;
      if (k === "date") return { kind: k, value: y ? day(y) : "" }; if (k === "monthYear") return { kind: k, value: expiry(y) };
      if (k === "email") return { kind: k, value: typeof y === "object" ? y.email_address : y }; if (k === "address") return { kind: k, value: lines(y.street, [y.zip, y.city, y.state].map(S).filter(Boolean).join(" "), S(y.country).toUpperCase()) };
      if (k === "sshKey") return { kind: k, value: y.privateKey, hidden: true }; if (k === "file") { files++; return { kind: k, value: y.fileName }; }
      return { kind: k, value: typeof y === "object" ? JSON.stringify(y) : y, hidden: k === "concealed" || k === "totp" || undefined };
    };
    const all = L(d.sections).flatMap((s) => L(s.fields).map((f) => ({ id: S(f.id), label: S(f.title) || S(s.title) || S(f.id), raw: f.value, ...val(f.value) }))), take = (...ids: string[]) => { const i = all.findIndex((f) => ids.includes(f.id) && S(f.value)); return i < 0 ? "" : S(all.splice(i, 1)[0]!.value); };
    const lf = L(d.loginFields), user = lf.find((f) => f.designation === "username")?.value, pass = lf.find((f) => f.designation === "password")?.value ?? d.password, urls = [o.url, ...L(o.urls).map((u) => u.url)];
    const ti = all.findIndex((f) => f.kind === "totp"), code = ti < 0 ? "" : all.splice(ti, 1)[0]!.value;
    const base: Draft = { type: "note", title: o.title, notes: d.notesPlain, folder: vaults.length > 1 ? S(v.attrs?.name).replace(/\//g, "-") : "", fav: x.favIndex > 0, tags: [...L(o.tags), ...(x.state === "archived" ? [t("Archivio", "Archive")] : [])], created: x.createdAt, updated: x.updatedAt, username: user, password: pass, urls, totp: code, history: L(d.passwordHistory).map((h) => ({ password: h.value, at: h.time })), fields: all };
    lf.filter((f) => !f.designation && S(f.value) && !["C", "I", "S", "B"].includes(S(f.fieldType))).forEach((f) => all.push({ id: "", label: S(f.name) || S(f.id), raw: null, value: f.value, kind: "", hidden: f.fieldType === "P" || undefined }));
    const D: Record<string, () => Draft> = {
      "001": () => ({ ...base, type: "login" }), "005": () => ({ ...base, type: "login" }),
      "002": () => ({ ...base, type: "card", card: { holder: take("cardholder"), number: take("ccnum"), cvv: take("cvv"), pin: take("pin"), expiry: take("expiry") } }),
      "004": () => ({ ...base, type: "identity", extra: { first: [take("firstname"), take("initial")].filter(Boolean).join(" "), last: take("lastname"), birth: take("birthdate"), email: take("email"), phone: take("defphone", "cellphone", "homephone"), address: take("address") } }),
      "100": () => ({ ...base, type: "license", extra: { product: S(o.title), version: take("product_version"), key: take("reg_code"), email: take("reg_email") } }),
      "101": () => ({ ...base, type: "bank", extra: { bank: take("bankName"), holder: take("owner"), iban: take("iban") || take("accountNo"), bic: take("swift"), pin: take("telephonePin") } }),
      "102": () => ({ ...base, type: "database", username: user || take("username"), password: pass || take("password"), extra: { engine: take("database_type"), host: take("hostname"), port: take("port"), db: take("database") } }),
      "103": () => ({ ...base, type: "document", extra: { kind: DOC.license, number: take("number"), holder: take("fullname"), issuer: take("state") }, expires: "" }),
      "106": () => ({ ...base, type: "document", extra: { kind: DOC.passport, number: take("number"), holder: take("fullname"), issuer: take("issuing_authority"), issued: take("issue_date") }, expires: take("expiry_date") }),
      "109": () => ({ ...base, type: "wifi", password: take("wireless_password") || pass, wifi: { ssid: take("network_name"), security: /wep/i.test(take("wireless_security")) ? "WEP" : "WPA" } }),
      "110": () => ({ ...base, type: "server", username: user || take("username"), password: pass || take("password"), extra: { host: take("url") } }),
      "112": () => ({ ...base, type: "api", username: user || take("username"), extra: { endpoint: take("hostname"), key: take("credential") }, expires: take("expires") }),
      "114": () => { const i = all.findIndex((f) => f.kind === "sshKey"), k = i < 0 ? {} : all.splice(i, 1)[0]!.raw?.sshKey ?? {}; return { ...base, type: "ssh", extra: { private: k.privateKey ?? k.metadata?.privateKey, public: k.metadata?.publicKey, fingerprint: k.metadata?.fingerprint } }; },
    };
    list.push(item((D[cat] ?? (() => ({ ...base, type: S(user) || S(pass) ? "login" : "note" })))()));
  }
  return pack("1Password", list, passkeys, files);
}
function keeper(j: Row): Imported {
  let passkeys = 0; const shared = new Map(L(j.shared_folders).map((f) => [S(f.uid), S(f.path)]));
  const list = L(j.records).map((r) => {
    const f = r.folders?.[0] ?? {}, where = [f.shared_folder ? shared.get(S(f.shared_folder)) ?? f.shared_folder : "", f.folder].map((x) => S(x).replace(/\\/g, "/")).filter(Boolean).join("/"), own: Row = Array.isArray(r.custom_fields) ? Object.fromEntries(r.custom_fields.map((x: Row) => [S(x.name), x.value])) : { ...r.custom_fields };
    // le chiavi sono "$tipo:etichetta:numero"
    const take = (re: RegExp) => { const k = Object.keys(own).find((x) => re.test(x)); if (!k) return undefined; const v = own[k]; delete own[k]; return v; }, name = (v: any) => (v && typeof v === "object" ? [v.first, v.middle, v.last].map(S).filter(Boolean).join(" ") : S(v));
    if (Object.keys(own).some((k) => /^\$passkey/i.test(k))) { passkeys++; take(/^\$passkey/i); }
    const code = L(take(/^\$oneTimeCode|^TFC:Keeper$/i))[0], more = L(take(/^\$url/i)), base = { title: r.title, notes: r.notes, folder: where, username: r.login, password: r.password, urls: [r.login_url, ...more], totp: code, updated: r.last_modified, created: r.last_modified }, left = () => ({ fields: rest(own) });
    switch (S(r.$type)) {
      case "bankCard": { const p = L(take(/^\$paymentCard/i))[0] ?? {}, holder = take(/cardholderName/i), pin = take(/^\$pinCode/i); return item({ ...base, type: "card", card: { holder, number: p.cardNumber, cvv: p.cardSecurityCode, expiry: expiry(p.cardExpirationDate), pin: S(L(pin)[0]) }, ...left() }); }
      case "bankAccount": { const b = L(take(/^\$bankAccount/i))[0] ?? {}, holder = name(take(/^\$name/i)); return item({ ...base, type: "bank", extra: { holder, iban: b.accountNumber, bic: b.routingNumber }, ...left() }); }
      case "passport": case "driverLicense": case "ssnCard": { const number = take(/^\$accountNumber/i), holder = name(take(/^\$name/i)), end = take(/^\$expirationDate/i), issued = take(/dateIssued/i), k = S(r.$type); return item({ ...base, type: "document", expires: day(end) || undefined, extra: { kind: k === "passport" ? DOC.passport : k === "driverLicense" ? DOC.license : DOC.other, number, holder, issued: day(issued) }, ...left() }); }
      case "sshKeys": { const k = L(take(/^\$keyPair/i))[0] ?? {}, h = L(take(/^\$host/i))[0] ?? {}; return item({ ...base, type: "ssh", password: "", extra: { private: k.privateKey, public: k.publicKey, host: [h.hostName, h.port].map(S).filter(Boolean).join(":"), passphrase: r.password }, ...left() }); }
      case "serverCredentials": { const h = L(take(/^\$host/i))[0] ?? {}; return item({ ...base, type: "server", extra: { host: h.hostName, port: h.port }, ...left() }); }
      case "databaseCredentials": { const h = L(take(/^\$host/i))[0] ?? {}, e = take(/type/i); return item({ ...base, type: "database", extra: { engine: L(e)[0], host: h.hostName, port: h.port }, ...left() }); }
      case "wifiCredentials": return item({ ...base, type: "wifi", wifi: { ssid: S(L(take(/ssid/i))[0]), security: /wep/i.test(S(L(take(/encryption/i))[0])) ? "WEP" : "WPA" }, ...left() });
      default: return item({ ...base, type: "login", ...left() });
    }
  });
  return pack("Keeper", list, passkeys, 0);
}
function enpass(j: Row): Imported {
  const by = new Map(L(j.folders).map((f) => [S(f.uuid), f])); let files = 0;
  const path = (id: string, n = 0): string => { const f = by.get(id); return !f || n > 20 ? "" : [path(S(f.parent_uuid), n + 1), S(f.title).replace(/\//g, "-")].filter(Boolean).join("/"); };
  return pack("Enpass", L(j.items).map((x) => {
    files += L(x.attachments).length; const f = L(x.fields).filter((y) => S(y.value) && y.type !== "section" && !y.deleted), take = (...ts: string[]) => { const i = f.findIndex((y) => ts.includes(y.type)); return i < 0 ? "" : f.splice(i, 1)[0].value; };
    const pw = f.find((y) => y.type === "password"), base = { title: x.title, notes: x.note, fav: x.favorite, folder: path(S(x.folders?.[0])), trashed: x.trashed > 0, tags: x.archived > 0 ? [t("Archivio", "Archive")] : [], created: x.createdAt ?? x.created_at, updated: x.updated_at }, left = () => f.map((y) => ({ label: y.label, value: y.value, hidden: y.sensitive === 1 || undefined })), kind = S(x.template_type);
    if (kind.startsWith("creditcard.")) { const card = { holder: take("ccName"), number: take("ccNumber"), cvv: take("ccCvc"), pin: take("ccPin"), expiry: expiry(take("ccExpiry")) }; take("ccType"); return item({ ...base, type: "card", card, fields: left() }); }
    if (/^(login|password)\./.test(kind) || (!kind.startsWith("identity.") && pw)) { const username = take("username") || take("email"), password = take("password"), totp = take("totp"), urls: string[] = []; for (let u; (u = take("url")); ) urls.push(u); for (let u; (u = take(".Android#")); ) urls.push(`androidapp://${S(u).replace(/^android(app)?:\/\//, "").replace(/^[\w+/-]*=*@/, "")}`); return item({ ...base, type: "login", username, password, totp, urls, history: L(pw?.history).map((h) => ({ password: h.value, at: h.updated_at })), passwordAt: pw?.value_updated_at, fields: left() }); }
    return item({ ...base, type: "note", fields: left() });
  }), 0, files);
}

// ---------- KeePass XML ----------
interface Node { name: string; at: Record<string, string>; kids: Node[]; text: string }
/** Quel che basta dell'XML di KeePass, senza DTD ne' entita' proprie (niente file esterni, niente espansioni a catena). */
export function parseXml(s: string): Node {
  if (/<!(DOCTYPE|ENTITY)/i.test(s)) throw new ImportError("formato");
  const un = (x: string) => x.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|lt|gt|amp|quot|apos);/gi, (all, e: string) => { const l = e.toLowerCase(); if (l[0] !== "#") return ({ lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" } as Row)[l]; const n = l[1] === "x" ? parseInt(l.slice(2), 16) : Number(l.slice(1)); return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : all; });
  const root: Node = { name: "", at: {}, kids: [], text: "" }, stack = [root]; let i = 0;
  while (i < s.length) {
    const a = s.indexOf("<", i), top = stack.at(-1)!; if (a < 0) break; if (a > i) top.text += un(s.slice(i, a));
    if (s.startsWith("<!--", a)) { const e = s.indexOf("-->", a); if (e < 0) break; i = e + 3; continue; }
    if (s.startsWith("<![CDATA[", a)) { const e = s.indexOf("]]>", a); if (e < 0) break; top.text += s.slice(a + 9, e); i = e + 3; continue; }
    const e = s.indexOf(">", a); if (e < 0) break; const tag = s.slice(a + 1, e); i = e + 1; if (tag[0] === "?") continue;
    if (tag[0] === "/") { if (stack.length < 2 || stack.pop()!.name !== tag.slice(1).trim()) throw new ImportError("formato"); continue; }
    const n: Node = { name: /^[^\s/]+/.exec(tag)?.[0] ?? "", at: Object.fromEntries([...tag.matchAll(/([\w:.-]+)\s*=\s*"([^"]*)"/g)].map((m) => [m[1]!, un(m[2]!)])), kids: [], text: "" }; top.kids.push(n);
    if (!tag.endsWith("/")) { if (stack.length > 200) throw new ImportError("formato"); stack.push(n); }
  }
  if (stack.length !== 1) throw new ImportError("formato"); return root;
}
function keepass(s: string): Imported | null {
  const kid = (n: Node | undefined, k: string) => n?.kids.find((x) => x.name === k), kids = (n: Node, k: string) => n.kids.filter((x) => x.name === k), f = kid(parseXml(s), "KeePassFile"), top = kid(kid(f, "Root"), "Group"); if (!f || !top) return null;
  const bin = S(kid(kid(f, "Meta"), "RecycleBinUUID")?.text), list: (Item | null)[] = []; let files = 0, passkeys = 0;
  const strings = (e: Node) => new Map(kids(e, "String").map((x) => { const v = kid(x, "Value"); return [S(kid(x, "Key")?.text), { value: v?.text ?? "", hidden: v?.at.ProtectInMemory === "True" || v?.at.Protected === "True" }]; }));
  const visit = (g: Node, path: string, trashed: boolean) => {
    for (const e of kids(g, "Entry")) {
      const m = strings(e), get = (k: string) => { const v = m.get(k)?.value ?? ""; m.delete(k); return v; }, tm = kid(e, "Times"); files += kids(e, "Binary").length;
      let code = get("otp"); const b32 = get("TimeOtp-Secret-Base32"), seed = get("TOTP Seed"), set = get("TOTP Settings").split(";"); if (!code) code = b32 || (seed && set[0] && set[0] !== "30" ? `otpauth://totp/x?secret=${encodeURIComponent(seed)}&period=${Number(set[0])}&digits=${Number(set[1]) || 6}` : seed);
      if ([...m.keys()].some((k) => /^KPEX_PASSKEY/.test(k))) { passkeys++; for (const k of [...m.keys()]) if (/^KPEX_PASSKEY/.test(k)) m.delete(k); }
      list.push(item({ type: "login", title: get("Title"), username: get("UserName"), password: get("Password"), urls: get("URL"), notes: get("Notes"), totp: code, folder: path, trashed, tags: S(kid(e, "Tags")?.text).split(/[;,]/), created: kid(tm, "CreationTime")?.text, updated: kid(tm, "LastModificationTime")?.text,
        history: kids(kid(e, "History") ?? e, "Entry").map((h) => ({ password: strings(h).get("Password")?.value, at: kid(kid(h, "Times"), "LastModificationTime")?.text })).reverse(), fields: [...m].map(([label, v]) => ({ label, value: v.value, ...(v.hidden ? { hidden: true } : {}) })) }));
    }
    for (const x of kids(g, "Group")) { const out = trashed || (!!bin && S(kid(x, "UUID")?.text) === bin); visit(x, out ? "" : [path, S(kid(x, "Name")?.text).replace(/\//g, "-")].filter(Boolean).join("/"), out); }
  };
  visit(top, "", false); return pack("KeePass", list, passkeys, files);
}

// ---------- il file ----------
function pack(from: string, list: (Item | null)[], passkeys = 0, files = 0): Imported {
  const big: string[] = [], enc = new TextEncoder(), items = list.filter((i): i is Item => !!i).filter((i) => { if (enc.encode(JSON.stringify(i)).length <= MAX_ITEM) return true; big.push(i.title); return false; });
  if (items.length > MAX_ITEMS) throw new ImportError("grande"); return { from, items, passkeys, files, big };
}
const merge = (l: Imported[]): Imported => { const r = pack(l[0]!.from, l.flatMap((x) => x.items), 0, 0); for (const x of l) { r.passkeys += x.passkeys; r.files += x.files; r.big.push(...x.big); } return r; };
const decode = (b: Uint8Array) => new TextDecoder(b[0] === 0xff && b[1] === 0xfe ? "utf-16le" : b[0] === 0xfe && b[1] === 0xff ? "utf-16be" : "utf-8").decode(b);
function readText(s: string): Imported {
  const x = s.replace(/^\uFEFF/, "").trimStart();
  if (/^-----BEGIN PGP MESSAGE/.test(x)) throw new ImportError("cifrato");
  if (x[0] === "{" || x[0] === "[") {
    let j: any; try { j = JSON.parse(x); } catch { throw new ImportError("formato"); }
    if (j.encrypted === true || j.data?.encrypted === true || j.passwordProtected) throw new ImportError("cifrato");
    const r = j.vaults && !Array.isArray(j.vaults) ? proton(j) : Array.isArray(j.accounts) && L(j.accounts).some((a) => a.vaults) ? onepassword(j) : Array.isArray(j.records) ? keeper(j) : Array.isArray(j.items) && L(j.items).some((i) => i.template_type || i.category) ? enpass(j) : Array.isArray(j.items) ? bitwarden(j) : null;
    if (r) return r; throw new ImportError("formato");
  }
  if (x[0] === "<") { const r = keepass(x); if (r) return r; throw new ImportError("formato"); }
  if (/[\u0000-\u0008]/.test(x.slice(0, 2000))) throw new ImportError("formato");
  const r = csv(parseCsv(x)); if (!r) throw new ImportError("formato"); return r;
}
const UTILI = /(^|\/)(export\.data|data\.json|[^/]+\.(csv|json))$/i;
/** Il file cosi' com'e'. Gli archivi (1Password .1pux, Proton Pass, Dashlane) si aprono solo per i file che servono e con un
 *  limite alla dimensione dichiarata: un archivio fatto apposta per esplodere non riempie la memoria. */
export function readImport(b: Uint8Array): Imported {
  if (b.length > MAX_FILE) throw new ImportError("grande");
  if (b[0] === 0x03 && b[1] === 0xd9 && b[2] === 0xa2 && b[3] === 0x9a) throw new ImportError("database"); // KeePass .kdbx
  if (b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03) {
    let total = 0, locked = false, big = false, others = 0, out: Record<string, Uint8Array>;
    try { out = unzipSync(b, { filter: (f) => { if (/\.(pgp|gpg)$/i.test(f.name)) locked = true; if (/(^|\/)files\/[^/]+$/.test(f.name)) others++; if (!UTILI.test(f.name) || /(^|\/)(__MACOSX|export\.attributes)/.test(f.name)) return false; total += f.originalSize; if (total > MAX_FILE) { big = true; return false; } return true; } }); }
    catch { throw new ImportError("formato"); }
    if (big) throw new ImportError("grande"); if (locked) throw new ImportError("cifrato");
    const got: Imported[] = []; let why: unknown; for (const f of Object.values(out)) { if (!f.length) continue; try { got.push(readText(strFromU8(f))); } catch (e) { why = e; if (e instanceof ImportError && e.why !== "formato") throw e; } }
    if (!got.length) throw why instanceof ImportError ? why : new ImportError("formato");
    const r = merge(got); r.files = Math.max(r.files, others); return r;
  }
  return readText(decode(b));
}
