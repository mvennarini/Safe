// Il server davanti a richieste ostili: un utente normale, un anonimo, dati malformati. I blocchi sono finti ma della forma giusta:
// qui si provano permessi e sessioni, non la cifratura.
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { connect, type AddressInfo } from "node:net";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../server/db.ts";
import { api } from "../server/api.ts";
import { serve } from "../server/http.ts";
import { checkTotp, hotp, Limits } from "../server/secure.ts";

const dir = mkdtempSync(join(tmpdir(), "safe-api-")), url = new URL("http://localhost:8498"), store = new Store(dir);
// servizio delle password violate finto: si vede cosa riceve
const pwnedCalls: { url: string; headers: Headers }[] = [];
const fakeFetch = (async (u: string | URL | Request, init?: RequestInit) => {
  pwnedCalls.push({ url: String(u), headers: new Headers(init?.headers) });
  if (String(u).endsWith("/FFFFF")) throw new Error("giu'");
  return new Response("0018A45C4D1DEF81644B54AB7F969B88D65:3\r\n00D4F6E8FA6EECAD2A3AA415EEC418D38EC:0\r\n", { status: 200 });
}) as typeof fetch;
// per le icone qui 127.0.0.1 fa la parte di un sito pubblico (il server di prova), ogni altro indirizzo interno resta chiuso.
// Il controllo vero degli indirizzi si prova a parte, su isPublic.
const server = serve({ url, trustProxy: true, dist: join(dir, "niente") }, api({ store, url, setupCode: "PROV-ACOD", version: "test", quota: { vault: 60000, user: 90000, page: 5000, files: 3000, file: 2000 }, net: { isPublic: (ip) => ip === "127.0.0.1", anyPort: true }, fetch: fakeFetch }));
let base = ""; before(async () => { await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok)); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`; });
after(() => { server.closeAllConnections(); server.close(); store.close(); rmSync(dir, { recursive: true, force: true }); });

const box = (n = 100) => crypto.randomBytes(n).toString("base64url"), key = () => crypto.randomBytes(32).toString("base64url");
const pub = () => ({ ecdh: box(97), kem: box(1568), ecdsa: box(97), dsa: box(2592) });
const roster = (vault: string, seq: number, by: string, members: object[], version = 1) => ({ body: JSON.stringify({ v: 1, vault, seq, version, by, members }), sig: box(4723) });
interface Who { id: string; email: string; cookie: string; auth: string; totp: string; vault: string; codes: string[] }
async function call(who: Partial<Who> | null, method: string, path: string, body?: object, headers: Record<string, string> = {}) {
  const r = await fetch(base + path, { method, headers: { Origin: url.origin, "Content-Type": "application/json", ...(who?.cookie ? { Cookie: who.cookie } : {}), ...headers }, body: method === "GET" ? undefined : JSON.stringify(body ?? {}) });
  return { status: r.status, body: (await r.json()) as any, cookie: r.headers.get("set-cookie")?.split(";")[0] ?? "" };
}
const creds = () => ({ salt: key(), kdf: { m: 131072, t: 4, p: 1 }, auth: key(), accountBox: box(), secretBox: box() }), now = () => Math.floor(Date.now() / 30000);
async function register(email: string, from: object): Promise<Who> {
  const b = await call(null, "POST", "/registrazione", { email, ...from }); assert.equal(b.status, 200, JSON.stringify(b.body));
  const c = creds(), vault = crypto.randomUUID(), r = await call(null, "POST", "/registrazione/fine", { token: b.body.token, code: hotp(b.body.totp, now()), name: email, device: "t", ...c, publicId: pub(), privateBox: box(), recoveryBox: box(), profileBox: box(), recovery: { publicId: pub(), share: box() }, vault: { id: vault, meta: box(), box: box(), roster: roster(vault, 1, b.body.userId, [{ id: b.body.userId, role: "owner" }]) } });
  assert.equal(r.status, 200, JSON.stringify(r.body)); return { id: r.body.me.id, email, cookie: r.cookie, auth: c.auth, totp: b.body.totp, vault, codes: r.body.codes };
}
let anna: Who, luca: Who;

test("primo avvio: serve il codice, e funziona una volta sola", async () => {
  assert.equal((await call(null, "POST", "/registrazione", { email: "x@x.it", code: "SBAG-LIATO" })).status, 403);
  anna = await register("anna@casa.it", { code: "prov-acod" });
  assert.equal((await call(null, "POST", "/registrazione", { email: "x@x.it", code: "PROV-ACOD" })).body.error, "invito");
  const inv = await call(anna, "POST", "/admin/inviti", { label: "Luca" }); luca = await register("luca@casa.it", { invite: inv.body.invite });
  assert.equal((await call(null, "POST", "/registrazione", { email: "y@x.it", invite: inv.body.invite })).status, 403);
});
test("senza sessione non si legge nulla", async () => {
  for (const [m, p] of [["GET", "/sync"], ["GET", "/live"], ["GET", "/admin"], ["GET", "/dispositivi"], ["PUT", "/profilo"], ["POST", "/password"], ["PUT", `/voci/${crypto.randomUUID()}`], ["POST", `/admin/persone/${luca.id}/reset`]]) assert.equal((await call(null, m, p)).status, 401, p);
});
test("altri siti, origini false e corpi non JSON vengono respinti", async () => {
  assert.equal((await call(anna, "POST", "/codici", {}, { Origin: "https://cattivo.it" })).body.error, "origine");
  assert.equal((await call(anna, "GET", "/sync", undefined, { "Sec-Fetch-Site": "cross-site" })).status, 403);
  const r = await fetch(`${base}/uscita`, { method: "POST", headers: { Origin: url.origin, Cookie: anna.cookie, "Content-Type": "text/plain" }, body: "{}" }); assert.equal(r.status, 415);
});
test("una persona non tocca le casseforti altrui", async () => {
  const item = crypto.randomUUID(); assert.equal((await call(anna, "PUT", `/voci/${item}`, { vault: anna.vault, baseRev: 0, keyVersion: 1, blob: box() })).status, 200);
  const s = await call(luca, "GET", "/sync?since=0"); assert.deepEqual(s.body.vaults.map((v: any) => v.id), [luca.vault]); assert.equal(s.body.items.length, 0);
  assert.equal((await call(luca, "PUT", `/voci/${crypto.randomUUID()}`, { vault: anna.vault, baseRev: 0, keyVersion: 1, blob: box() })).status, 404);
  assert.equal((await call(luca, "PUT", `/voci/${item}`, { vault: luca.vault, baseRev: 1, keyVersion: 1, blob: box() })).status, 404);
  for (const [m, p, b] of [["PUT", "", { meta: box(), keyVersion: 1 }], ["DELETE", "", {}], ["POST", "/persone", { user: luca.id, role: "owner", keyVersion: 1, box: box() }], ["POST", "/chiave", { keyVersion: 1, members: [], items: [], meta: box() }], ["DELETE", `/persone/${anna.id}`, {}]] as const) assert.equal((await call(luca, m, `/casseforti/${anna.vault}${p}`, b)).status, 404, `${m} ${p}`);
});
test("chi puo' solo leggere non scrive, non invita, non si promuove", async () => {
  const v = crypto.randomUUID(); assert.equal((await call(anna, "POST", "/casseforti", { id: v, meta: box(), box: box(), members: [{ id: luca.id, role: "reader", box: box() }], roster: roster(v, 1, anna.id, [{ id: anna.id, role: "owner" }, { id: luca.id, role: "reader" }]) })).status, 200);
  const early = crypto.randomUUID(); await call(anna, "PUT", `/voci/${early}`, { vault: v, baseRev: 0, keyVersion: 1, blob: box() });
  assert.equal((await call(luca, "GET", "/sync")).body.items.length, 0, "prima di accettare non arriva niente"); await call(luca, "POST", `/casseforti/${v}/accetta`); assert.equal((await call(luca, "GET", "/sync")).body.items.length, 1);
  assert.equal((await call(anna, "DELETE", `/casseforti/${v}/persone/${anna.id}`)).body.error, "ultimo_proprietario");
  assert.equal((await call(anna, "POST", `/casseforti/${v}/persone`, { user: luca.id, role: "editor", keyVersion: 1, roster: roster(v, 2, anna.id, [{ id: anna.id, role: "owner" }, { id: luca.id, role: "reader" }]) })).status, 409, "registro e ruoli devono coincidere");
  assert.equal((await call(luca, "PUT", `/voci/${crypto.randomUUID()}`, { vault: v, baseRev: 0, keyVersion: 1, blob: box() })).status, 403);
  assert.equal((await call(luca, "POST", `/casseforti/${v}/persone`, { user: luca.id, role: "owner", keyVersion: 1, box: box() })).status, 403);
  assert.equal((await call(luca, "DELETE", `/casseforti/${v}/persone/${anna.id}`)).status, 403);
  // tolto Luca: non vede piu' nulla e la cassaforte aspetta la chiave nuova prima di accettare altri
  assert.equal((await call(anna, "DELETE", `/casseforti/${v}/persone/${luca.id}`)).status, 200);
  assert.ok(!(await call(luca, "GET", "/sync?since=0")).body.vaults.some((x: any) => x.id === v));
  assert.equal((await call(anna, "POST", `/casseforti/${v}/persone`, { user: luca.id, role: "reader", keyVersion: 1, box: box() })).body.error, "chiave");
  // finche' la chiave non e' nuova non si scrive: la vecchia la conosce anche Luca
  assert.equal((await call(anna, "PUT", `/voci/${crypto.randomUUID()}`, { vault: v, baseRev: 0, keyVersion: 1, blob: box() })).body.error, "chiave");
  const it = early;
  const first = (await call(anna, "GET", `/casseforti/${v}/voci`)).body.items.find((i: any) => i.id === early).rev; const rev = first; const rot = (items: object[]) => call(anna, "POST", `/casseforti/${v}/chiave`, { keyVersion: 1, meta: box(), members: [{ id: anna.id, box: box() }], roster: roster(v, 2, anna.id, [{ id: anna.id, role: "owner" }], 2), items });
  assert.equal((await rot([])).status, 409, "una voce dimenticata farebbe perdere dati"); assert.equal((await rot([{ id: it, rev: rev - 1, blob: box() }])).status, 409); assert.equal((await rot([{ id: it, rev, blob: box() }])).status, 200);
  assert.equal((await call(anna, "PUT", `/voci/${it}`, { vault: v, baseRev: rev, keyVersion: 1, blob: box() })).status, 409);
});
test("un utente normale non amministra", async () => {
  for (const [m, p] of [["GET", "/admin"], ["POST", "/admin/inviti"], ["POST", `/admin/persone/${luca.id}/ruolo`], ["POST", `/admin/persone/${anna.id}/stato`], ["DELETE", `/admin/persone/${anna.id}`], ["POST", `/admin/persone/${anna.id}/reset`], ["POST", "/admin/reset"]]) assert.equal((await call(luca, m, p, { role: "admin", status: "suspended", label: "x" })).status, 403, p);
});
test("accesso: errore uguale per email inesistente, attesa dopo cinque errori, codice monouso", async () => {
  const h = { "X-Forwarded-For": "203.0.113.9" }, a = await call(null, "POST", "/accesso/inizio", { email: "nessuno@casa.it" }), b = await call(null, "POST", "/accesso/inizio", { email: "nessuno@casa.it" }); assert.deepEqual(a.body, b.body); assert.equal(a.body.salt.length, 43);
  const ends = new Set<string>(); for (let i = 0; i < 60; i++) ends.add((await call(null, "POST", "/accesso/inizio", { email: `n${i}@casa.it` })).body.salt.at(-1)); assert.ok(ends.size > 5, "il sale finto non si riconosce");
  assert.deepEqual((await call(null, "POST", "/accesso", { email: "nessuno@casa.it", auth: key() }, h)).body, (await call(null, "POST", "/accesso", { email: "luca@casa.it", auth: key() }, h)).body);
  for (let i = 0; i < 4; i++) await call(null, "POST", "/accesso", { email: "luca@casa.it", auth: key() }, h);
  assert.equal((await call(null, "POST", "/accesso", { email: "luca@casa.it", auth: luca.auth }, h)).status, 429);
  const ok = await call(null, "POST", "/accesso", { email: "luca@casa.it", auth: luca.auth }, { "X-Forwarded-For": "203.0.113.10" }); assert.equal(ok.status, 200); assert.ok(!ok.cookie, "la password da sola non apre una sessione");
  assert.equal((await call(null, "POST", "/accesso/codice", { token: ok.body.token, code: hotp(luca.totp, now() - 5) })).status, 403);
  assert.equal((await call(null, "POST", "/accesso/codice", { token: ok.body.token, code: luca.codes[0] })).status, 200);
  const two = await call(null, "POST", "/accesso", { email: "luca@casa.it", auth: luca.auth }, { "X-Forwarded-For": "203.0.113.10" }); assert.equal((await call(null, "POST", "/accesso/codice", { token: two.body.token, code: luca.codes[0] })).status, 403, "un codice di riserva vale una volta");
});
test("operazioni delicate: senza conferma recente non passano", async () => {
  store.run("UPDATE sessions SET reauth_until = 0");
  for (const [m, p] of [["POST", "/password"], ["POST", "/codici"], ["POST", "/kit/nuovo"], ["POST", "/2fa"], ["POST", "/passkey"], ["POST", "/admin/inviti"], ["POST", `/admin/persone/${luca.id}/reset`], ["DELETE", `/admin/persone/${luca.id}`]]) assert.equal((await call(anna, m, p)).body.error, "conferma", p);
  assert.equal((await call(anna, "POST", "/conferma", { auth: key() })).status, 403); assert.equal((await call(anna, "POST", "/conferma", { auth: anna.auth })).status, 200);
});
test("reset: serve il 2FA della persona; dopo, le sue sessioni sono finite", async () => {
  assert.equal((await call(anna, "POST", `/admin/persone/${luca.id}/reset`, { code: "000000" })).body.error, "codice");
  const r = await call(anna, "POST", `/admin/persone/${luca.id}/reset`, { code: luca.codes[1] }); assert.equal(r.status, 200);
  assert.equal((await call(anna, "POST", "/admin/reset", { token: r.body.token, ...creds() })).status, 200); assert.equal((await call(luca, "GET", "/sync")).body.error, "revocato");
  assert.equal((await call(anna, "POST", "/admin/reset", { token: r.body.token, ...creds() })).status, 410);
  assert.equal((await call(anna, "POST", `/admin/persone/${anna.id}/ruolo`, { role: "user" })).body.error, "ultimo_admin");
});
test("dati malformati: errore pulito, il server resta in piedi", async () => {
  for (const b of [{ email: 5 }, { email: { a: 1 } }, {}, { email: "a".repeat(500) + "@x.it" }]) assert.equal((await call(null, "POST", "/accesso/inizio", b)).status, 400);
  for (const b of [{ vault: anna.vault, baseRev: -1 }, { vault: anna.vault, baseRev: 0, keyVersion: 1, blob: "<script>".repeat(20) }, { vault: "../../etc", baseRev: 0 }]) assert.equal((await call(anna, "PUT", `/voci/${crypto.randomUUID()}`, b)).status, 400);
  assert.equal((await call(null, "GET", "/salute")).body.ok, true);
});
test("migliaia di richieste anonime non tolgono il posto a chi accede", async () => {
  for (let i = 0; i < 60; i++) await Promise.all(Array.from({ length: 100 }, () => call(null, "POST", "/passkey/accesso")));
  assert.equal((await call(null, "POST", "/accesso", { email: "anna@casa.it", auth: anna.auth }, { "X-Forwarded-For": "203.0.113.77" })).status, 200);
});
test("corpi grandi: rifiutati prima di leggerli", async () => {
  const x = "a".repeat(300_000); assert.equal((await call(null, "POST", "/accesso/inizio", { x })).status, 413); assert.equal((await call(null, "POST", `/casseforti/${anna.vault}/chiave`, { x })).status, 401);
});
test("spazio limitato, e la sincronizzazione arriva a pagine senza perdere voci", async () => {
  const ids = new Set<string>(); let full = 0; for (let i = 0; i < 40; i++) { const id = crypto.randomUUID(), r = await call(anna, "PUT", `/voci/${id}`, { vault: anna.vault, baseRev: 0, keyVersion: 1, blob: box(1800) }); if (r.status === 200) ids.add(id); else { assert.equal(r.body.error, "spazio"); full++; } }
  assert.ok(full > 5 && ids.size > 15); let p = (await call(anna, "GET", "/sync")).body, pages = 1; const epoch = p.epoch, got = p.items.map((i: any) => i.id);
  while (p.next) { p = (await call(anna, "GET", `/sync?epoca=${epoch}&since=0&dopo=${p.next}`)).body; got.push(...p.items.map((i: any) => i.id)); pages++; }
  assert.ok(pages > 5); assert.equal(new Set(got).size, got.length); for (const id of ids) assert.ok(got.includes(id));
});
test("il blocco chiude la conferma; inviti e account di chi non c'e' piu'", async () => {
  await call(anna, "POST", "/conferma", { auth: anna.auth }); const inv = (await call(anna, "POST", "/admin/inviti", { label: "Eva" })).body.invite, eva = await register("eva@casa.it", { invite: inv });
  await call(anna, "POST", "/blocco"); assert.equal((await call(anna, "POST", "/codici")).body.error, "conferma"); await call(anna, "POST", "/conferma", { auth: anna.auth });
  assert.equal((await call(anna, "POST", `/admin/persone/${eva.id}/ruolo`, { role: "admin", share: box() })).status, 200); const hers = (await call(eva, "POST", "/admin/inviti", { label: "X" })).body.invite;
  assert.equal((await call(anna, "DELETE", `/admin/persone/${eva.id}`)).status, 200); assert.equal((await call(eva, "GET", "/sync")).body.error, "revocato", "il dispositivo deve sapere di doversi svuotare");
  assert.equal((await call(null, "POST", "/registrazione", { email: "z@x.it", invite: hers }, { "X-Forwarded-For": "203.0.113.80" })).status, 403);
});
test("un database tornato indietro si riconosce sempre, un riavvio normale no", async () => {
  const p = (await call(anna, "GET", "/sync")).body, ask = async (e: string, n: number) => { const b = (await call(anna, "GET", `/sync?epoca=${e}&since=${n}`)).body; return [b.full, b.rewound]; };
  assert.deepEqual(await ask(p.epoch, p.rev), [false, false]); assert.deepEqual(await ask(p.epoch, p.rev + 1), [true, true]); assert.deepEqual(await ask("epoca-sconosciuta", 3), [true, true]); assert.deepEqual(await ask("", 0), [true, false]);
});
test("proposte: non pesano su chi le riceve, e da una cassaforte si esce sempre", async () => {
  await call(anna, "POST", "/conferma", { auth: anna.auth }); const join = async (m: string) => register(m, { invite: (await call(anna, "POST", "/admin/inviti", { label: "x" })).body.invite }), ugo = await join("ugo@casa.it"), ida = await join("ida@casa.it"), v = crypto.randomUUID();
  const make = (meta: string) => ({ id: v, meta, box: box(), members: [{ id: ida.id, role: "owner", box: box() }], roster: roster(v, 1, ugo.id, [{ id: ugo.id, role: "owner" }, { id: ida.id, role: "owner" }]) });
  assert.equal((await call(ugo, "POST", "/casseforti", make(box(5000)))).status, 400, "il nome della cassaforte non puo' gonfiare la sincronizzazione"); assert.equal((await call(ugo, "POST", "/casseforti", make(box()))).status, 200);
  const put = (w: Who, vault: string) => call(w, "PUT", `/voci/${crypto.randomUUID()}`, { vault, baseRev: 0, keyVersion: 1, blob: box(1800) });
  while ((await put(ugo, v)).status === 200); assert.equal((await put(ida, v)).status, 403, "prima si accetta"); assert.equal((await put(ida, ida.vault)).status, 200);
  assert.equal((await call(ugo, "DELETE", `/casseforti/${v}/persone/${ugo.id}`)).body.error, "ultimo_proprietario", "chi non ha accettato non e' un proprietario a cui lasciare tutto");
  await call(anna, "DELETE", `/admin/persone/${ugo.id}`); assert.equal((await call(ida, "DELETE", `/casseforti/${v}/persone/${ida.id}`)).status, 200);
});
test("un dispositivo fermo al cambio password si puo' ancora far cancellare", async () => {
  await call(anna, "POST", "/conferma", { auth: anna.auth }); const zoe = await register("zoe@casa.it", { invite: (await call(anna, "POST", "/admin/inviti", { label: "x" })).body.invite }), old = { ...zoe };
  store.run("UPDATE sessions SET ended = 'password' WHERE user_id = ?", zoe.id); assert.equal((await call(old, "GET", "/sync")).body.error, "password");
  await call(anna, "POST", `/admin/persone/${zoe.id}/stato`, { status: "suspended" }); assert.equal((await call(old, "GET", "/sync")).body.error, "revocato");
});
test("TOTP: vettori della RFC 6238, e un codice non vale due volte", () => {
  const s = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"; assert.equal(hotp(s, Math.floor(59 / 30)), "287082"); assert.equal(hotp(s, Math.floor(1111111109 / 30)), "081804"); assert.equal(hotp(s, Math.floor(20000000000 / 30)), "353130");
  assert.equal(checkTotp(s, "287082", 0, 59000), 1); assert.equal(checkTotp(s, "287082", 1, 59000), null);
});

// ---------- allegati, link, viaggio, rete esterna ----------
import http from "node:http";
import { isPublic } from "../server/fuori.ts";
const join2 = async (m: string) => { await call(anna, "POST", "/conferma", { auth: anna.auth }); return register(m, { invite: (await call(anna, "POST", "/admin/inviti", { label: "x" })).body.invite }); };
const up = async (w: Who, fid: string, vault: string, item: string, bytes: Buffer, type = "application/octet-stream") => {
  const r = await fetch(`${base}/allegati/${fid}?vault=${vault}&item=${item}`, { method: "PUT", headers: { Origin: url.origin, Cookie: w.cookie, "Content-Type": type }, body: new Uint8Array(bytes) });
  return { status: r.status, body: (await r.json()) as any };
};
const down = (w: Who, fid: string) => fetch(`${base}/allegati/${fid}`, { headers: { Cookie: w.cookie } });
const newItem = async (w: Who, vault: string) => { const it = crypto.randomUUID(); assert.equal((await call(w, "PUT", `/voci/${it}`, { vault, baseRev: 0, keyVersion: 1, blob: box() })).status, 200); return it; };
const filesOf = (v: string) => Number(store.get("SELECT count(*) n FROM files WHERE vault_id = ?", v)!.n);
let pia: Who, teo: Who, ivo: Who, eli: Who, zed: Who, shared = "";

test("allegati: chi legge scarica, chi scrive carica e cancella, chi non ha accettato niente", async () => {
  [pia, teo, ivo, eli, zed] = [await join2("pia@casa.it"), await join2("teo@casa.it"), await join2("ivo@casa.it"), await join2("eli@casa.it"), await join2("zed@casa.it")];
  shared = crypto.randomUUID(); const ms = [{ id: teo.id, role: "reader" }, { id: ivo.id, role: "editor" }, { id: eli.id, role: "reader" }];
  assert.equal((await call(pia, "POST", "/casseforti", { id: shared, meta: box(), box: box(), members: ms.map((m) => ({ ...m, box: box() })), roster: roster(shared, 1, pia.id, [{ id: pia.id, role: "owner" }, ...ms]) })).status, 200);
  for (const w of [teo, ivo]) await call(w, "POST", `/casseforti/${shared}/accetta`);
  const it = await newItem(pia, shared), f1 = crypto.randomUUID(), data = crypto.randomBytes(500);
  assert.equal((await up(ivo, crypto.randomUUID(), shared, crypto.randomUUID(), data)).body.error, "voce_assente", "solo per voci gia' sul server");
  assert.equal((await up(ivo, f1, shared, it, data)).status, 200);
  assert.equal((await up(ivo, f1, shared, it, data)).status, 409, "lo stesso id non si sovrascrive");
  const d = await down(teo, f1); assert.equal(d.status, 200); assert.deepEqual(Buffer.from(await d.arrayBuffer()), data);
  assert.equal(d.headers.get("content-disposition"), "attachment"); assert.equal(d.headers.get("x-content-type-options"), "nosniff"); assert.equal(d.headers.get("content-type"), "application/octet-stream");
  assert.equal((await up(teo, crypto.randomUUID(), shared, it, data)).status, 403, "chi legge non carica");
  assert.equal((await call(teo, "DELETE", `/allegati/${f1}`)).status, 403, "chi legge non cancella");
  assert.equal((await down(eli, f1)).status, 403, "chi non ha accettato non scarica"); assert.equal((await up(eli, crypto.randomUUID(), shared, it, data)).status, 403);
  assert.equal((await down(zed, f1)).status, 404, "chi non e' membro non sa nemmeno che esiste"); assert.equal((await up(zed, crypto.randomUUID(), shared, it, data)).status, 404);
  assert.equal((await fetch(`${base}/allegati/${f1}`)).status, 401);
  assert.equal((await up(ivo, crypto.randomUUID(), shared, it, data, "application/json")).status, 415);
  assert.equal((await up(ivo, crypto.randomUUID(), shared, it, crypto.randomBytes(2100))).status, 413, "oltre il massimo per file");
  assert.equal((await call(ivo, "DELETE", `/allegati/${f1}`)).status, 200); assert.equal((await down(teo, f1)).status, 404);
});
test("allegati: quota per proprietario, e i file se ne vanno con la voce e con la cassaforte", async () => {
  const it = await newItem(pia, shared), a = crypto.randomUUID();
  assert.equal((await up(ivo, a, shared, it, crypto.randomBytes(1500))).status, 200); assert.equal((await up(ivo, crypto.randomUUID(), shared, it, crypto.randomBytes(1400))).status, 200);
  assert.equal((await up(pia, crypto.randomUUID(), pia.vault, await newItem(pia, pia.vault), crypto.randomBytes(500))).body.error, "spazio_file", "la quota e' del proprietario, su tutte le sue casseforti");
  assert.equal(filesOf(shared), 2);
  const { body: { rev } } = await call(pia, "GET", `/casseforti/${shared}/voci`).then((r) => ({ body: r.body.items.find((i: any) => i.id === it) }));
  assert.equal((await call(pia, "PUT", `/voci/${it}`, { vault: shared, baseRev: rev, deleted: true })).status, 200);
  assert.equal(filesOf(shared), 0, "voce eliminata per sempre: file spariti"); assert.equal((await down(pia, a)).status, 404);
  const v = crypto.randomUUID(); await call(pia, "POST", "/casseforti", { id: v, meta: box(), box: box(), members: [], roster: roster(v, 1, pia.id, [{ id: pia.id, role: "owner" }]) });
  await up(pia, crypto.randomUUID(), v, await newItem(pia, v), crypto.randomBytes(300)); assert.equal(filesOf(v), 1);
  await call(pia, "POST", "/conferma", { auth: pia.auth }); assert.equal((await call(pia, "DELETE", `/casseforti/${v}`)).status, 200); assert.equal(filesOf(v), 0, "cassaforte eliminata: file spariti");
});
test("allegati: spostare una voce porta con se' i file, con il permesso di scrivere su entrambe", async () => {
  const from = await newItem(pia, pia.vault), to = await newItem(pia, shared), f = crypto.randomUUID();
  assert.equal((await up(pia, f, pia.vault, from, crypto.randomBytes(400))).status, 200);
  assert.equal((await call(teo, "POST", "/allegati/sposta", { from: shared, item: to, to: shared, toItem: to, ids: [f] })).status, 403);
  assert.equal((await call(ivo, "POST", "/allegati/sposta", { from: pia.vault, item: from, to: shared, toItem: to, ids: [f] })).status, 404, "dalla Personale altrui no");
  assert.equal((await call(pia, "POST", "/allegati/sposta", { from: pia.vault, item: from, to: shared, toItem: crypto.randomUUID(), ids: [f] })).body.error, "voce_assente");
  const r = await call(pia, "POST", "/allegati/sposta", { from: pia.vault, item: from, to: shared, toItem: to, ids: [f] }); assert.equal(r.body.moved, 1);
  assert.equal((await down(teo, f)).status, 200, "ora e' nella cassaforte condivisa");
  const rev = (await call(pia, "GET", `/casseforti/${pia.vault}/voci`)).body.items.find((i: any) => i.id === from).rev;
  await call(pia, "PUT", `/voci/${from}`, { vault: pia.vault, baseRev: rev, deleted: true }); assert.equal((await down(teo, f)).status, 200, "la voce vecchia se ne va senza portarsi via il file");
});

test("viaggio: le casseforti nascoste per il server non esistono; la Personale non si nasconde", async () => {
  assert.equal((await call(ivo, "PUT", `/casseforti/${ivo.vault}/nascosta`, { hide: true })).body.error, "personale");
  assert.equal((await call(ivo, "PUT", `/casseforti/${shared}/nascosta`, { hide: true })).status, 200);
  let s = (await call(ivo, "GET", "/sync")).body; assert.ok(s.vaults.find((v: any) => v.id === shared).hide, "segnata ma ancora visibile"); assert.equal(s.me.travel, false);
  store.run("UPDATE sessions SET reauth_until = 0 WHERE user_id = ?", ivo.id);
  assert.equal((await call(ivo, "PUT", "/viaggio", { on: true })).body.error, "conferma", "serve la conferma recente");
  await call(ivo, "POST", "/conferma", { auth: ivo.auth }); assert.equal((await call(ivo, "PUT", "/viaggio", { on: true })).status, 200);
  s = (await call(ivo, "GET", "/sync?since=0")).body; assert.equal(s.me.travel, true);
  assert.deepEqual(s.vaults.map((v: any) => v.id), [ivo.vault]); assert.ok(!s.items.some((i: any) => i.vault === shared));
  const it = await newItem(pia, shared), f = crypto.randomUUID(); assert.equal((await up(pia, f, shared, it, crypto.randomBytes(100))).status, 200);
  for (const [m, p, b] of [["GET", `/casseforti/${shared}/voci`], ["GET", `/casseforti/${shared}/registro`], ["PUT", `/voci/${crypto.randomUUID()}`, { vault: shared, baseRev: 0, keyVersion: 1, blob: box() }], ["DELETE", `/allegati/${f}`], ["DELETE", `/casseforti/${shared}/persone/${ivo.id}`], ["POST", `/casseforti/${shared}/accetta`]] as const)
    assert.equal((await call(ivo, m, p, b as object | undefined)).status, 404, `${m} ${p}`);
  assert.equal((await down(ivo, f)).status, 404); assert.equal((await up(ivo, crypto.randomUUID(), shared, it, crypto.randomBytes(100))).status, 404);
  assert.equal((await call(ivo, "PUT", `/casseforti/${shared}/nascosta`, { hide: false })).body.error, "viaggio", "in viaggio non si cambia cosa resta a casa");
  assert.equal((await down(teo, f)).status, 200, "per gli altri non cambia niente");
  store.run("UPDATE sessions SET reauth_until = 0 WHERE user_id = ?", ivo.id); assert.equal((await call(ivo, "PUT", "/viaggio", { on: false })).body.error, "conferma");
  await call(ivo, "POST", "/conferma", { auth: ivo.auth }); await call(ivo, "PUT", "/viaggio", { on: false });
  s = (await call(ivo, "GET", "/sync?since=0")).body; assert.ok(s.vaults.some((v: any) => v.id === shared)); assert.ok(s.items.some((i: any) => i.id === it)); assert.equal((await down(ivo, f)).status, 200);
});

test("link: scadenza, aperture contate, cancellazione del contenuto", async () => {
  const sid = box(16), gate = key(), mk = (o: object) => call(pia, "POST", "/link", { id: box(16), expires: 3600e3, views: 2, gate: key(), label: box(), blob: box(), ...o }), H = { "X-Forwarded-For": "198.51.100.1" };
  assert.equal((await call(null, "POST", "/link", { id: sid })).status, 401);
  assert.equal((await mk({ expires: 31 * 864e5 })).status, 400, "al massimo 30 giorni"); assert.equal((await mk({ views: 0 })).status, 400);
  assert.equal((await mk({ id: sid, gate })).status, 200);
  assert.deepEqual((await call(null, "GET", `/link/${sid}`, undefined, H)).body, { locked: false, salt: null, kdf: null });
  assert.equal((await call(null, "POST", `/link/${sid}/apri`, { gate: key() }, H)).body.error, "link_chiave", "senza la chiave dell'indirizzo non si apre e non si consuma");
  const one = await call(null, "POST", `/link/${sid}/apri`, { gate }, H); assert.equal(one.status, 200); assert.equal(one.body.views, 1);
  assert.equal((await call(null, "POST", `/link/${sid}/apri`, { gate }, H)).status, 200);
  assert.equal(store.get("SELECT blob FROM sends WHERE id = ?", sid)!.blob, null, "all'ultima apertura il contenuto se ne va");
  assert.equal((await call(null, "POST", `/link/${sid}/apri`, { gate }, H)).body.error, "link_esaurito"); assert.equal((await call(null, "GET", `/link/${sid}`, undefined, H)).body.error, "link_esaurito");
  const late = box(16), g2 = key(); await mk({ id: late, gate: g2, views: null });
  store.run("UPDATE sends SET expires_at = ? WHERE id = ?", Date.now() - 1, late);
  assert.equal((await call(null, "POST", `/link/${late}/apri`, { gate: g2 }, H)).body.error, "link_scaduto");
  const list = (await call(pia, "GET", "/link")).body.sends; assert.ok(list.some((x: any) => x.id === late && x.maxViews === null && x.locked === false));
  assert.ok(!(await call(zed, "GET", "/link")).body.sends.length, "ognuno vede solo i suoi");
  const live = box(16), g3 = key(); await mk({ id: live, gate: g3 });
  await call(zed, "DELETE", `/link/${live}`); assert.equal((await call(null, "GET", `/link/${live}`, undefined, H)).status, 200, "solo chi l'ha creato revoca");
  await call(pia, "DELETE", `/link/${live}`); assert.equal((await call(null, "GET", `/link/${live}`, undefined, H)).body.error, "link_assente");
});
test("link con password: si rifiuta senza consumare, si aspetta, e dopo troppi errori il contenuto brucia", async () => {
  const sid = box(16), gate = key(), salt = key();
  assert.equal((await call(pia, "POST", "/link", { id: sid, expires: 3600e3, views: 3, gate, salt, kdf: { m: 131072, t: 4, p: 1 }, label: box(), blob: box() })).status, 200);
  const info = (await call(null, "GET", `/link/${sid}`, undefined, { "X-Forwarded-For": "198.51.100.2" })).body; assert.equal(info.locked, true); assert.equal(info.salt, salt);
  for (let i = 0; i < 5; i++) assert.equal((await call(null, "POST", `/link/${sid}/apri`, { gate: key() }, { "X-Forwarded-For": "198.51.100.2" })).body.error, "link_password");
  assert.equal((await call(null, "POST", `/link/${sid}/apri`, { gate }, { "X-Forwarded-For": "198.51.100.3" })).status, 429, "il link stesso aspetta, anche da un altro indirizzo");
  assert.equal(store.get("SELECT views FROM sends WHERE id = ?", sid)!.views, 0, "i tentativi sbagliati non consumano aperture");
  store.run("DELETE FROM limits WHERE key LIKE 'link%'"); assert.equal((await call(null, "POST", `/link/${sid}/apri`, { gate }, { "X-Forwarded-For": "198.51.100.3" })).status, 200);
  for (let i = 0; i < 20; i++) { store.run("DELETE FROM limits WHERE key LIKE 'link%'"); await call(null, "POST", `/link/${sid}/apri`, { gate: key() }, { "X-Forwarded-For": `198.51.100.${10 + i}` }); }
  store.run("DELETE FROM limits WHERE key LIKE 'link%'"); assert.equal((await call(null, "POST", `/link/${sid}/apri`, { gate }, { "X-Forwarded-For": "198.51.100.99" })).status, 410, "bruciato");
});

test("indirizzi pubblici: casa, loopback, link-local, CGNAT e IPv6 locali sono fuori", () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.5.4", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "::1", "::", "fe80::1", "fd00::1", "fc00::1", "::ffff:127.0.0.1", "::ffff:10.0.0.1", "64:ff9b::a00:1", "2002:a00:1::1", "2001:db8::1", "ff02::1", "nonip"]) assert.equal(isPublic(ip), false, ip);
  for (const ip of ["1.1.1.1", "93.184.216.34", "2606:4700:4700::1111", "2a00:1450:4001::200e"]) assert.equal(isPublic(ip), true, ip);
});
test("icone: solo immagini a punti da indirizzi pubblici, anche dopo i redirect", async () => {
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), crypto.randomBytes(64)]);
  const site = http.createServer((q, s) => {
    const go = (code: number, type: string, body: Buffer | string, h: object = {}) => { s.writeHead(code, { "Content-Type": type, ...h }); s.end(body); };
    if (q.url === "/img.png") return go(200, "image/png", png);
    if (q.url === "/finto.png") return go(200, "image/png", "<html><script>alert(1)</script></html>".padEnd(64));
    if (q.url === "/logo.svg") return go(200, "image/svg+xml", "<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>");
    if (q.url === "/grande.png") return go(200, "image/png", Buffer.concat([png, Buffer.alloc(1.2e6)]));
    if (q.url === "/interno") return go(302, "text/plain", "", { Location: "http://10.0.0.7/x.png" });
    if (q.url === "/metadati") return go(301, "text/plain", "", { Location: "http://169.254.169.254/latest/meta-data/" });
    if (q.url === "/giro") return go(302, "text/plain", "", { Location: "/giro" });
    if (q.url === "/") return go(200, "text/html", `<html><head><link rel="icon" href="/logo.svg"><link rel="icon" sizes="64x64" href="img.png"></head></html>`);
    go(404, "text/plain", "no");
  });
  await new Promise<void>((ok) => site.listen(0, "127.0.0.1", ok)); const o = `http://127.0.0.1:${(site.address() as AddressInfo).port}`;
  const ask = (u: string) => fetch(`${base}/icona?url=${encodeURIComponent(u)}`, { headers: { Cookie: pia.cookie } });
  const err = async (u: string) => ((await (await ask(u)).json()) as any).error;
  try {
    assert.equal((await fetch(`${base}/icona?url=${encodeURIComponent(`${o}/img.png`)}`)).status, 401);
    const ok = await ask(`${o}/img.png`); assert.equal(ok.status, 200); assert.equal(ok.headers.get("content-type"), "image/png"); assert.equal(ok.headers.get("content-disposition"), "attachment"); assert.equal(ok.headers.get("x-content-type-options"), "nosniff"); assert.deepEqual(Buffer.from(await ok.arrayBuffer()), png);
    const home = await ask(`${o}/`); assert.equal(home.status, 200, "dalla home: l'icona dichiarata, saltando l'SVG"); assert.deepEqual(Buffer.from(await home.arrayBuffer()), png);
    for (const u of ["http://10.0.0.1/a.png", "http://169.254.169.254/latest/meta-data/", "http://[::1]/a.png", "https://192.168.1.1/", "http://100.64.1.1/x.png", "file:///etc/passwd", "gopher://127.0.0.1/", "http://user:pw@127.0.0.1/x.png", `${o}/interno`, `${o}/metadati`]) assert.equal(await err(u), "indirizzo", u);
    assert.equal(await err(`${o}/logo.svg`), "immagine", "SVG mai"); assert.equal(await err(`${o}/finto.png`), "immagine", "il tipo si guarda dai byte");
    assert.equal(await err(`${o}/grande.png`), "troppo_grande"); assert.equal((await ask(`${o}/giro`)).status, 502, "al massimo 3 redirect");
  } finally { site.closeAllConnections(); site.close(); }
});
test("password violate: al servizio va solo il prefisso, con riempimento; risposte in cache", async () => {
  assert.equal((await call(null, "GET", "/violate/0018A")).status, 401);
  const r = await call(pia, "GET", "/violate/0018A"); assert.equal(r.status, 200); assert.match(r.body.range, /^0018A45C4D1DEF81644B54AB7F969B88D65:3/m);
  assert.equal(pwnedCalls.length, 1); assert.equal(pwnedCalls[0].url, "https://api.pwnedpasswords.com/range/0018A"); assert.equal(pwnedCalls[0].headers.get("add-padding"), "true"); assert.equal(pwnedCalls[0].headers.get("user-agent"), "Safe password manager");
  await call(pia, "GET", "/violate/0018A"); assert.equal(pwnedCalls.length, 1, "la seconda volta dalla cache");
  for (const p of ["0018a", "0018", "0018AB", "GGGGG"]) assert.equal((await call(pia, "GET", `/violate/${p}`)).status, 400, p);
  assert.equal((await call(pia, "GET", "/violate/FFFFF")).body.error, "servizio_esterno");
});
test("tentativi falliti in massa: non riempiono il registro e non nascondono un accesso riuscito", async () => {
  const count = () => Number(store.get("SELECT count(*) n FROM audit WHERE action = 'accesso_fallito' AND target = ?", anna.id)!.n), was = count(), at = Date.now();
  store.run("INSERT INTO audit (at, actor, target, action, ip, detail, session) VALUES (?, ?, NULL, 'accesso', '198.18.7.9', 'password', 'un-altro')", at, anna.id);
  for (let i = 0; i < 60; i++) assert.equal((await call(null, "POST", "/accesso", { email: anna.email, auth: key() }, { "X-Forwarded-For": `198.18.7.${i}` })).body.error, "credenziali");
  assert.ok(count() - was <= 10, `scritti ${count() - was}`);
  // anche se il registro ne avesse centinaia, da giorni diversi
  for (let i = 0; i < 300; i++) store.run("INSERT INTO audit (at, actor, target, action, ip) VALUES (?, NULL, ?, 'accesso_fallito', '198.18.7.7')", at, anna.id);
  const l = (await call(anna, "GET", "/sync")).body.notices.list; assert.ok(l.some((x: any) => x.kind === "accesso" && x.ip === "198.18.7.9"), "l'accesso riuscito si vede ancora"); assert.equal(l.filter((x: any) => x.kind === "accesso_fallito").length, 5);
  assert.deepEqual(l.map((x: any) => x.id), l.map((x: any) => x.id).sort((a: number, b: number) => b - a)); store.run("DELETE FROM audit WHERE ip LIKE '198.18.7.%'"); store.run("DELETE FROM limits WHERE key LIKE '%198.18.7.%'");
});
test("limiti: l'elenco ha un tetto, e i blocchi di una persona non si cacciano via con tanti indirizzi", () => {
  const d = mkdtempSync(join(tmpdir(), "safe-lim-")), st = new Store(d), l = new Limits(st, 100); try {
    for (let i = 0; i < 6; i++) l.fail("2fa|anna"); assert.ok(l.wait("2fa|anna") > 0);
    st.tx(() => { for (let i = 0; i < 500; i++) st.run("INSERT INTO limits VALUES (?, 1, 0, ?)", `login|x|rete${i}`, Date.now() + i); });
    const next = new Limits(st, 100); next.fail("ip|y"); assert.ok(Number(st.get("SELECT count(*) n FROM limits")!.n) <= 102); assert.ok(next.wait("2fa|anna") > 0);
  } finally { st.close(); rmSync(d, { recursive: true, force: true }); }
});
test("una richiesta lasciata a meta' non scrive errori nel registro del server", async () => {
  const err = console.error, seen: unknown[] = []; console.error = (...a: unknown[]) => seen.push(a); try {
    for (let i = 0; i < 5; i++) await new Promise<void>((ok) => { const k = connect((server.address() as AddressInfo).port, "127.0.0.1", () => { k.write(`POST /api/accesso HTTP/1.1\r\nHost: x\r\nOrigin: ${url.origin}\r\nContent-Type: application/json\r\nContent-Length: 500\r\n\r\n{`); setTimeout(() => k.destroy(), 30); }); k.on("close", () => ok()); });
    await new Promise((ok) => setTimeout(ok, 100)); assert.equal((await call(null, "GET", "/salute")).status, 200);
  } finally { console.error = err; } assert.deepEqual(seen, []);
});
test("ognuno puo' eliminare il proprio account, ma l'ultimo amministratore no finche' c'e' qualcun altro", async () => {
  await call(anna, "POST", "/conferma", { auth: anna.auth }); const inv = (await call(anna, "POST", "/admin/inviti", { label: "Ugo" })).body.invite, ugo = await register("ugo@casa.it", { invite: inv });
  await call(ugo, "POST", "/blocco"); assert.equal((await call(ugo, "DELETE", "/account")).body.error, "conferma", "serve la password recente");
  await call(ugo, "POST", "/conferma", { auth: ugo.auth }); const r = await call(ugo, "DELETE", "/account"); assert.equal(r.status, 200); assert.match(r.cookie, /=$/, "il cookie si cancella");
  assert.equal((await call(ugo, "GET", "/sync")).status, 401); assert.equal(store.get("SELECT 1 FROM users WHERE id = ?", ugo.id), undefined);
  assert.equal(store.get("SELECT 1 FROM vaults WHERE id = ?", ugo.vault), undefined, "la sua cassaforte personale se ne va");
  await call(anna, "POST", "/conferma", { auth: anna.auth }); assert.equal((await call(anna, "DELETE", "/account")).body.error, "ultimo_admin");
});
test("chiavi nuove per tutto l'account: tutto o niente, firma ancora l'identita' di prima, gli altri dispositivi si svuotano", async () => {
  const inv = await call(anna, "POST", "/admin/inviti", { label: "Rita" }); await call(anna, "POST", "/conferma", { auth: anna.auth });
  const invite = inv.body.invite ?? (await call(anna, "POST", "/admin/inviti", { label: "Rita" })).body.invite, rita = await register("rita@casa.it", { invite });
  // Rita e' ospite in una cassaforte di Anna, e ha una sua cassaforte con una voce
  const v = crypto.randomUUID(), item = crypto.randomUUID();
  assert.equal((await call(anna, "POST", "/casseforti", { id: v, meta: box(), box: box(), members: [{ id: rita.id, role: "editor", box: box() }], roster: roster(v, 1, anna.id, [{ id: anna.id, role: "owner" }, { id: rita.id, role: "editor" }]) })).status, 200);
  assert.equal((await call(rita, "POST", `/casseforti/${v}/accetta`, {})).status, 200);
  const rev = (await call(rita, "PUT", `/voci/${item}`, { vault: rita.vault, baseRev: 0, keyVersion: 1, blob: box() })).body.rev;
  const u = () => store.get("SELECT * FROM users WHERE id = ?", rita.id)!, before = u();
  const other = store.get("SELECT id FROM sessions WHERE user_id = ?", rita.id)!.id; store.run("INSERT INTO sessions SELECT 'altra-sessione', 'altro-hash', user_id, 'telefono', ip, created_at, seen_at, 0, NULL FROM sessions WHERE id = ?", other);
  const mine = (o = {}) => ({ id: rita.vault, keyVersion: 1, meta: box(), members: [{ id: rita.id, box: box() }], roster: roster(rita.vault, 2, rita.id, [{ id: rita.id, role: "owner" }], 2), items: [{ id: item, rev, blob: box() }], ...o });
  const neu = creds(), body = (o = {}) => ({ ...neu, profileRev: u().profile_rev, vaults: [mine()], publicId: pub(), privateBox: box(), recoveryBox: box(), profileBox: box(), kit: { auth: key(), box: box() }, recovery: null, share: null, links: [], ...o });
  const go = (o = {}) => call(rita, "POST", "/chiavi", body(o));
  store.run("UPDATE sessions SET reauth_until = 0 WHERE id = ?", other); assert.equal((await go()).body.error, "conferma", "serve la password recente"); assert.equal((await call(rita, "POST", "/conferma", { auth: rita.auth })).status, 200);
  // ogni pezzo mancante o vecchio ferma tutto
  for (const [o, why] of [[{ vaults: [] }, "conflitto"], [{ vaults: [mine(), mine()] }, "conflitto"], [{ vaults: [mine({ items: [] })] }, "conflitto"], [{ vaults: [mine({ keyVersion: 9 })] }, "chiave"], [{ profileRev: 999 }, "conflitto"], [{ recovery: pub() }, "conflitto"]] as const) assert.equal((await go(o)).body.error, why, JSON.stringify(Object.keys(o)));
  assert.equal((await go({ publicId: JSON.parse(before.public_id as string) })).status, 400, "la stessa identita' non e' un cambio"); assert.equal((await go({ kit: { auth: "x", box: "y" } })).status, 400);
  assert.deepEqual(u(), before, "un tentativo fallito non cambia niente"); assert.equal(store.get("SELECT key_version k FROM vaults WHERE id = ?", rita.vault)!.k, 1);
  const p = pub(), r = await go({ publicId: p }); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.codes.length, 10); assert.deepEqual(r.body.me.publicId, p);
  const pages = store.all("SELECT seq, pub FROM rosters WHERE vault_id = ? ORDER BY seq", rita.vault); assert.equal(pages[1].pub, before.public_id, "la pagina del passaggio la firma l'identita' vecchia");
  assert.equal(store.get("SELECT key_version k FROM items WHERE id = ?", item)!.k, 2);
  assert.equal(store.get("SELECT 1 FROM members WHERE vault_id = ? AND user_id = ?", v, rita.id), undefined); assert.equal(store.get("SELECT stale FROM vaults WHERE id = ?", v)!.stale, 1, "il proprietario deve rinnovare la chiave che l'altro conosceva");
  assert.equal(store.get("SELECT ended FROM sessions WHERE id = 'altra-sessione'")!.ended, "revocato"); assert.equal((await call(rita, "GET", "/sync")).status, 200, "chi cambia resta dentro");
  assert.equal((await call(rita, "POST", "/conferma", { auth: rita.auth })).status, 403, "la password vecchia non vale piu'"); assert.equal((await call(rita, "POST", "/conferma", { auth: neu.auth })).status, 200);
});

test("togliere le persone una a una non aggira la conferma di chi elimina una cassaforte", async () => {
  const pia = await join2("pia9@casa.it"), leo = await join2("leo9@casa.it"), v = crypto.randomUUID(), hers = [{ id: pia.id, role: "owner" }, { id: leo.id, role: "editor" }];
  assert.equal((await call(pia, "POST", "/casseforti", { id: v, meta: box(), box: box(), members: [{ id: leo.id, role: "editor", box: box() }], roster: roster(v, 1, pia.id, hers) })).status, 200);
  store.run("UPDATE sessions SET reauth_until = 0 WHERE user_id IN (?, ?)", pia.id, leo.id);
  assert.equal((await call(pia, "DELETE", `/casseforti/${v}/persone/${leo.id}`)).body.error, "conferma"); assert.equal((await call(leo, "DELETE", `/casseforti/${v}/persone/${leo.id}`)).status, 200, "uscire si puo' sempre");
  assert.equal((await call(pia, "DELETE", `/casseforti/${v}/persone/${pia.id}`)).body.error, "conferma", "l'ultima che esce la elimina"); assert.ok(store.get("SELECT 1 FROM vaults WHERE id = ?", v));
  assert.equal((await call(pia, "POST", "/conferma", { auth: pia.auth })).status, 200); assert.equal((await call(pia, "DELETE", `/casseforti/${v}/persone/${pia.id}`)).status, 200);
});
test("proposte: una persona sola non riempie i posti di un'altra", async () => {
  const mel = await join2("mel@casa.it"), vic = await join2("vic@casa.it"), offer = (w: Who) => { const v = crypto.randomUUID(); return call(w, "POST", "/casseforti", { id: v, meta: box(), box: box(), members: [{ id: vic.id, role: "reader", box: box() }], roster: roster(v, 1, w.id, [{ id: w.id, role: "owner" }, { id: vic.id, role: "reader" }]) }); };
  for (let i = 0; i < 10; i++) assert.equal((await offer(mel)).status, 200); assert.equal((await offer(mel)).body.error, "troppi_inviti"); assert.equal((await offer(anna)).status, 200);
});
