// L'app per Mac: il server che risponde solo all'app, la persona unica senza sessioni, e due Mac che si parlano attraverso una cartella.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import type { AddressInfo } from "node:net";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../server/db.ts";
import { api } from "../server/api.ts";
import { serve } from "../server/http.ts";
import { replicate, resolve, type Folder } from "../server/cartella.ts";
import { bridge, onlyData } from "../server/ponte.ts";
import { MARK, parseReleases, RELEASES, updates } from "../server/versioni.ts";
import { newer, pick } from "../web/src/versions.ts";
import http from "node:http";

const box = (n = 100) => crypto.randomBytes(n).toString("base64url"), key = () => crypto.randomBytes(32).toString("base64url");
const pub = () => ({ ecdh: box(97), kem: box(1568), ecdsa: box(97), dsa: box(2592) });
const roster = (vault: string, seq: number, by: string, members: object[], version = 1) => ({ body: JSON.stringify({ v: 1, vault, seq, version, by, members }), sig: box(4723) });
const pad = (x: string) => x.padEnd(48, "0");
const cleanup: (() => void)[] = []; after(() => { for (const f of cleanup) f(); });

/** Un Mac: database, server dell'app con il suo gettone, e (volendo) la cartella. */
async function mac(shared?: string) {
  const dir = mkdtempSync(join(tmpdir(), "safe-mac-")), store = new Store(dir), url = new URL("http://127.0.0.1:1"), token = crypto.randomBytes(24).toString("base64url");
  const bus: { notify?: () => void } = {}; let notified = 0;
  const srv = serve({ url, trustProxy: false, dist: join(dir, "niente"), app: { token } }, api({ store, url, version: "test", app: true, bus }));
  await new Promise<void>((ok) => srv.listen(0, "127.0.0.1", ok));
  const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/api`;
  const folder: Folder | null = shared ? replicate(store, shared, () => { notified++; bus.notify?.(); }) : null;
  cleanup.push(() => { folder?.stop(); srv.closeAllConnections(); srv.close(); store.close(); rmSync(dir, { recursive: true, force: true }); });
  const call = async (method: string, path: string, body?: object, cookie = `safe-app=${token}`) => {
    const r = await fetch(base + path, { method, headers: { Origin: url.origin, "Content-Type": "application/json", Cookie: cookie }, body: method === "GET" ? undefined : JSON.stringify(body ?? {}) });
    const text = await r.text(); let json: any = null; try { json = JSON.parse(text); } catch { /* non JSON */ }
    return { status: r.status, body: json };
  };
  return { store, call, folder, base, token, notified: () => notified };
}
async function register(m: Awaited<ReturnType<typeof mac>>) {
  const b = await m.call("POST", "/registrazione", { email: "mac@safe.locale" }); assert.equal(b.status, 200, JSON.stringify(b.body));
  const vault = crypto.randomUUID();
  const r = await m.call("POST", "/registrazione/fine", { token: b.body.token, code: "", name: "Io", device: "Mac", salt: key(), kdf: { m: 131072, t: 4, p: 1 }, auth: key(), accountBox: box(), secretBox: box(), publicId: pub(), privateBox: box(), recoveryBox: box(), profileBox: box(),
    recovery: { publicId: pub(), share: box() }, kit: { auth: key(), box: box() }, vault: { id: vault, meta: box(), box: box(), roster: roster(vault, 1, b.body.userId, [{ id: b.body.userId, hash: box(64), role: "owner" }]) } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return { id: r.body.me.id as string, vault };
}
const put = (m: Awaited<ReturnType<typeof mac>>, vault: string, id: string, baseRev: number, blob: string | null) => m.call("PUT", `/voci/${id}`, { vault, baseRev, keyVersion: 1, blob, deleted: blob === null });
const items = async (m: Awaited<ReturnType<typeof mac>>) => new Map(((await m.call("GET", "/sync")).body.items as any[]).map((i) => [i.id, i]));

test("senza il gettone dell'app non risponde niente, nemmeno le pagine", async () => {
  const m = await mac();
  for (const c of ["", "safe-app=", `safe-app=${m.token.slice(0, -1)}${m.token.endsWith("x") ? "y" : "x"}`, `safe=${m.token}`]) {
    assert.equal((await m.call("GET", "/stato", undefined, c)).status, 403);
    assert.equal((await fetch(m.base.replace("/api", "/"), { headers: { Cookie: c } })).status, 403);
  }
  assert.deepEqual((await m.call("GET", "/stato")).body, { setup: true, version: "test", app: true });
});

test("nell'app la prima persona entra senza codice di avvio e senza secondo fattore, e poi non serve una sessione", async () => {
  const m = await mac();
  assert.equal((await m.call("GET", "/sync")).status, 401); // nessuno ancora
  const me = await register(m);
  assert.equal((await m.call("GET", "/io")).body.me.id, me.id);
  assert.equal((await m.call("GET", "/sync")).status, 200);
  // una sola persona: un secondo account non si crea
  assert.equal((await m.call("POST", "/registrazione", { email: "altro@safe.locale" })).status, 403);
  const id = crypto.randomUUID(); assert.equal((await put(m, me.vault, id, 0, box(200))).status, 200);
  assert.ok((await items(m)).has(id));
});

test("due Mac sulla stessa cartella: arrivano persona, cassaforte, voci e allegati", async () => {
  const shared = mkdtempSync(join(tmpdir(), "safe-cartella-")); cleanup.push(() => rmSync(shared, { recursive: true, force: true }));
  const a = await mac(shared), me = await register(a);
  const x = crypto.randomUUID(), y = crypto.randomUUID();
  await put(a, me.vault, x, 0, pad("xxx-1")); await put(a, me.vault, y, 0, pad("yyy-1"));
  const bytes = crypto.randomBytes(5000), fid = crypto.randomUUID();
  const up = await fetch(`${a.base}/allegati/${fid}?vault=${me.vault}&item=${x}`, { method: "PUT", headers: { Origin: "http://127.0.0.1:1", "Content-Type": "application/octet-stream", Cookie: `safe-app=${a.token}` }, body: bytes });
  assert.equal(up.status, 200, await up.text());
  a.folder!.now();
  assert.ok(existsSync(join(shared, "safe.json")) && existsSync(join(shared, "voci", `${x}.json`)) && existsSync(join(shared, "allegati", `${fid}.json`)));
  // nei file c'e' solo cio' che vedrebbe un server
  assert.doesNotMatch(readFileSync(join(shared, "persona", `${me.id}.json`), "utf8"), /"[a-z_]*(totp|password)[a-z_]*\\?":/i); // i nomi dei campi: nel base64 delle chiavi quelle lettere possono capitare

  const b = await mac(shared);
  assert.equal((await b.call("GET", "/stato")).body.setup, false);
  assert.equal((await b.call("GET", "/io")).body.me.id, me.id);
  const got = await items(b); assert.equal(got.get(x)?.blob, pad("xxx-1")); assert.equal(got.get(y)?.blob, pad("yyy-1"));
  const f = await fetch(`${b.base}/allegati/${fid}?vault=${me.vault}`, { headers: { Cookie: `safe-app=${b.token}` } });
  assert.deepEqual(Buffer.from(await f.arrayBuffer()), bytes);

  // modifica su B, arriva su A
  await put(b, me.vault, x, got.get(x)!.rev, pad("xxx-2")); b.folder!.now(); a.folder!.now();
  assert.equal((await items(a)).get(x)?.blob, pad("xxx-2"));
  assert.ok(a.notified() > 0);

  // eliminazione su A, arriva su B come voce eliminata
  await put(a, me.vault, y, (await items(a)).get(y)!.rev, null); a.folder!.now(); b.folder!.now();
  assert.equal((await items(b)).get(y)?.deleted, true);

  // la stessa voce cambiata su entrambi i Mac prima di sincronizzare: vince la piu' recente, l'altra torna come persa
  await put(a, me.vault, x, (await items(a)).get(x)!.rev, pad("xxx-A"));
  await new Promise((r) => setTimeout(r, 5));
  await put(b, me.vault, x, (await items(b)).get(x)!.rev, pad("xxx-B"));
  b.folder!.now(); a.folder!.now(); b.folder!.now();
  assert.equal((await items(a)).get(x)?.blob, pad("xxx-B")); assert.equal((await items(b)).get(x)?.blob, pad("xxx-B"));
  const lost = (await a.call("GET", "/sync")).body.lost as any[];
  assert.equal(lost.length, 1); assert.equal(lost[0].blob, pad("xxx-A")); assert.equal(lost[0].vault, me.vault);
  assert.equal((await a.call("DELETE", `/persi/${lost[0].id}`)).status, 200);
  assert.equal(((await a.call("GET", "/sync")).body.lost as any[]).length, 0);
});

test("le copie in conflitto create dal servizio di sincronizzazione si riconoscono e si riuniscono", async () => {
  const shared = mkdtempSync(join(tmpdir(), "safe-cartella-")); cleanup.push(() => rmSync(shared, { recursive: true, force: true }));
  const a = await mac(shared), me = await register(a), x = crypto.randomUUID();
  await put(a, me.vault, x, 0, pad("uno")); a.folder!.now();
  // come fanno iCloud e Google Drive quando due Mac scrivono lo stesso file insieme
  const file = join(shared, "voci", `${x}.json`), raw = JSON.parse(readFileSync(file, "utf8"));
  writeFileSync(join(shared, "voci", `${x} 2.json`), JSON.stringify({ ...raw, stamp: raw.stamp + 1000, data: { ...raw.data, blob: pad("due") } }));
  a.folder!.now();
  assert.equal((await items(a)).get(x)?.blob, pad("due"));
  assert.deepEqual(readdirSync(join(shared, "voci")).filter((f) => !f.startsWith(".")), [`${x}.json`]);
  assert.equal(JSON.parse(readFileSync(file, "utf8")).data.blob, pad("due"));
});

test("una cartella di un altro caveau non si mescola con questo", async () => {
  const shared = mkdtempSync(join(tmpdir(), "safe-cartella-")); cleanup.push(() => rmSync(shared, { recursive: true, force: true }));
  const a = await mac(shared); await register(a); a.folder!.now();
  const b = await mac(), other = await register(b);
  const fb = replicate(b.store, shared, () => {}); cleanup.push(() => fb.stop());
  assert.equal(fb.state().error, "altro");
  assert.equal((await b.call("GET", "/io")).body.me.id, other.id);
  assert.ok(!existsSync(join(shared, "persona", `${other.id}.json`)));
});

test("la cartella scelta: vuota o gia' di Safe si usa com'e', altrimenti dentro una sottocartella Safe", () => {
  const d = mkdtempSync(join(tmpdir(), "safe-scelta-")); cleanup.push(() => rmSync(d, { recursive: true, force: true }));
  assert.equal(resolve(d), d);
  writeFileSync(join(d, "foto.jpg"), "x"); assert.equal(resolve(d), join(d, "Safe"));
  mkdirSync(join(d, "persona")); assert.equal(resolve(d), d, "ha gia' le cartelle di un caveau: manca solo il segno");
});
test("un caveau arrivato a meta' (prima le cartelle, poi i file): si aspetta, non se ne fa un altro", async () => {
  const src = mkdtempSync(join(tmpdir(), "safe-cartella-")), dst = mkdtempSync(join(tmpdir(), "safe-cartella-")); cleanup.push(() => { for (const d of [src, dst]) rmSync(d, { recursive: true, force: true }); });
  const a = await mac(src), me = await register(a), x = crypto.randomUUID(); await put(a, me.vault, x, 0, pad("uno")); a.folder!.now();
  // la versione di prima, davanti alle sole cartelle, aveva fatto una sottocartella "Safe" col suo segno: non deve vincere
  for (const k of ["persona", "casseforti", "Safe"]) mkdirSync(join(dst, k)); writeFileSync(join(dst, "Safe", "safe.json"), JSON.stringify({ app: "Safe", id: "altra" }));
  const b = await mac(dst); assert.equal(b.folder!.state().error, "incompleta"); assert.equal(b.folder!.state().path, dst); assert.ok(!existsSync(join(dst, "safe.json"))); assert.deepEqual(readdirSync(join(dst, "Safe")), ["safe.json"]);
  cpSync(join(src, "persona"), join(dst, "persona"), { recursive: true }); b.folder!.now(); assert.equal(b.folder!.state().error, "incompleta", "manca ancora il segno");
  cpSync(src, dst, { recursive: true }); b.folder!.now(); assert.equal(b.folder!.state().error, null); assert.equal((await items(b)).size, 1);
  assert.equal(JSON.parse(readFileSync(join(dst, "safe.json"), "utf8")).id, JSON.parse(readFileSync(join(src, "safe.json"), "utf8")).id);
});
test("il segno perso davvero: con la persona al suo posto, dopo un po' si rimette", async () => {
  const src = mkdtempSync(join(tmpdir(), "safe-cartella-")); cleanup.push(() => rmSync(src, { recursive: true, force: true }));
  const a = await mac(src), me = await register(a); await put(a, me.vault, crypto.randomUUID(), 0, pad("uno")); a.folder!.now(); a.folder!.stop(); rmSync(join(src, "safe.json"));
  const b = await mac(); const f = replicate(b.store, src, () => {}, 0); f.now(); f.stop(); assert.equal(f.state().error, null); assert.ok(existsSync(join(src, "safe.json"))); assert.equal((await items(b)).size, 1);
});

/** Due Mac con lo stesso caveau, una voce, un allegato e una cassaforte in piu' con la sua voce. */
async function pair() {
  const shared = mkdtempSync(join(tmpdir(), "safe-cartella-")); cleanup.push(() => rmSync(shared, { recursive: true, force: true }));
  const a = await mac(shared), me = await register(a), x = crypto.randomUUID(), y = crypto.randomUUID(), two = crypto.randomUUID(), fid = crypto.randomUUID();
  await put(a, me.vault, x, 0, pad("xxx")); assert.equal((await a.call("POST", "/casseforti", { id: two, meta: box(), box: box(), members: [], roster: roster(two, 1, me.id, [{ id: me.id, role: "owner" }]) })).status, 200); await put(a, two, y, 0, pad("yyy"));
  assert.equal((await fetch(`${a.base}/allegati/${fid}?vault=${me.vault}&item=${x}`, { method: "PUT", headers: { Origin: "http://127.0.0.1:1", "Content-Type": "application/octet-stream", Cookie: `safe-app=${a.token}` }, body: crypto.randomBytes(500) })).status, 200);
  a.folder!.now(); const b = await mac(shared); assert.equal((await items(b)).size, 2);
  const all = async (m: typeof a) => { const s = (await m.call("GET", "/sync")).body; return [s.vaults.length, s.items.filter((i: any) => !i.deleted).length, Number(m.store.get("SELECT count(*) n FROM files")!.n)]; };
  return { shared, a, b, me, x, y, two, fid, all, voce: (id: string) => join(shared, "voci", `${id}.json`) };
}
const quiet = async (f: () => void | Promise<void>) => { const e = console.error; console.error = () => {}; try { await f(); } finally { console.error = e; } };

test("cartella svuotata, sparita o senza segno: qui non si cancella niente, e si riempie di nuovo solo a richiesta", async () => {
  const p = await pair();
  await quiet(async () => {
    for (const f of readdirSync(p.shared)) rmSync(join(p.shared, f), { recursive: true }); p.a.folder!.now(); p.b.folder!.now();
    assert.equal(p.a.folder!.state().error, "vuota"); assert.deepEqual(await p.all(p.a), [2, 2, 1]); assert.deepEqual(await p.all(p.b), [2, 2, 1]); assert.deepEqual(readdirSync(p.shared), []);
    rmSync(p.shared, { recursive: true }); p.a.folder!.now(); assert.equal(p.a.folder!.state().error, "vuota"); assert.ok(!existsSync(p.shared), "una cartella sparita non si ricrea");
    p.a.folder!.again(); assert.equal(p.a.folder!.state().error, null); p.b.folder!.now(); assert.equal(p.b.folder!.state().error, null); assert.deepEqual(await p.all(p.b), [2, 2, 1]);
    // resta solo il segno: come vuota
    for (const k of ["persona", "casseforti", "voci", "allegati"]) rmSync(join(p.shared, k), { recursive: true }); p.b.folder!.now(); assert.equal(p.b.folder!.state().error, "vuota"); assert.deepEqual(await p.all(p.b), [2, 2, 1]);
  });
});

test("scegliere un'altra cartella, vuota o con una copia vecchia, non elimina niente", async () => {
  const p = await pair(), old = mkdtempSync(join(tmpdir(), "safe-cartella-")), empty = mkdtempSync(join(tmpdir(), "safe-cartella-")); cleanup.push(() => { rmSync(old, { recursive: true, force: true }); rmSync(empty, { recursive: true, force: true }); });
  cpSync(p.shared, old, { recursive: true }); const z = crypto.randomUUID(); await put(p.a, p.me.vault, z, 0, pad("zzz")); p.a.folder!.now(); p.a.folder!.stop();
  const f = replicate(p.a.store, empty, () => {}); f.stop(); assert.equal(f.state().error, null); assert.deepEqual(await p.all(p.a), [2, 3, 1]); assert.ok(existsSync(join(empty, "voci", `${z}.json`)));
  const g = replicate(p.a.store, old, () => {}); g.stop(); assert.deepEqual(await p.all(p.a), [2, 3, 1]); assert.ok(existsSync(join(old, "voci", `${z}.json`)));
});

test("file spariti, rovinati o non ancora scaricati: le voci tornano, e gli altri file continuano ad arrivare", async () => {
  const p = await pair();
  rmSync(p.voce(p.x)); p.b.folder!.now(); assert.ok(existsSync(p.voce(p.x)), "una voce eliminata lascia un file: se manca, si rimette"); assert.deepEqual(await p.all(p.b), [2, 2, 1]);
  rmSync(join(p.shared, "allegati"), { recursive: true }); p.b.folder!.now(); assert.deepEqual(await p.all(p.b), [2, 2, 1]); assert.ok(existsSync(join(p.shared, "allegati", `${p.fid}.json`)));
  // iCloud ha tolto il file dal disco e lasciato il segnaposto
  renameSync(p.voce(p.x), join(p.shared, "voci", `.${p.x}.json.icloud`)); p.b.folder!.now(); assert.deepEqual(await p.all(p.b), [2, 2, 1]); assert.equal(p.b.folder!.state().bad, 1); renameSync(join(p.shared, "voci", `.${p.x}.json.icloud`), p.voce(p.x));
  // file a meta' e cassaforte senza la forma giusta: gli altri passano lo stesso
  writeFileSync(p.voce(p.x), "{\"v\":1,"); const vf = join(p.shared, "casseforti", `${p.two}.json`), raw = JSON.parse(readFileSync(vf, "utf8")); writeFileSync(vf, JSON.stringify({ ...raw, stamp: Date.now(), data: { ...raw.data, members: undefined } }));
  const z = crypto.randomUUID(); await put(p.b, p.me.vault, z, 0, pad("zzz")); p.b.folder!.now(); assert.equal(p.b.folder!.state().error, null); assert.equal(p.b.folder!.state().bad, 2); assert.ok(existsSync(p.voce(z))); assert.deepEqual(await p.all(p.b), [2, 3, 1]);
  // un file rovinato da tempo si riscrive con quello che c'e' qui
  utimesSync(p.voce(p.x), new Date(Date.now() - 3600e3), new Date(Date.now() - 3600e3)); p.b.folder!.now(); assert.equal(JSON.parse(readFileSync(p.voce(p.x), "utf8")).data.blob, pad("xxx"));
});

test("eliminare una cassaforte arriva sugli altri Mac, ma solo quando e' sparita per intero, e resta una copia", async () => {
  const p = await pair(), vf = join(p.shared, "casseforti", `${p.two}.json`), raw = readFileSync(vf);
  rmSync(vf); p.b.folder!.now(); assert.deepEqual(await p.all(p.b), [2, 2, 1], "le sue voci sono ancora nella cartella: si aspetta"); writeFileSync(vf, raw);
  assert.equal((await p.a.call("DELETE", `/casseforti/${p.two}`)).status, 200); p.a.folder!.now(); assert.ok(!existsSync(vf) && !existsSync(p.voce(p.y)));
  p.b.folder!.now(); assert.deepEqual(await p.all(p.b), [1, 1, 1]); assert.ok(existsSync(join(p.b.store.dir, "backup", "prima-di-eliminare.db"))); p.a.folder!.now(); assert.deepEqual(await p.all(p.a), [1, 1, 1]);
  // togliere un allegato arriva come prima
  assert.equal((await p.a.call("DELETE", `/allegati/${p.fid}`)).status, 200); p.a.folder!.now(); p.b.folder!.now(); assert.deepEqual(await p.all(p.b), [1, 1, 0]);
});

test("cassaforte sparita a meta' da troppo tempo: si rimette nella cartella", async () => {
  const p = await pair(); p.b.folder!.stop(); const f = replicate(p.b.store, p.shared, () => {}, 0), vf = join(p.shared, "casseforti", `${p.two}.json`); f.stop();
  const g = replicate(p.b.store, p.shared, () => {}, 0); cleanup.push(() => g.stop()); rmSync(vf); g.now(); await new Promise((r) => setTimeout(r, 10)); g.now(); assert.ok(existsSync(vf)); assert.deepEqual(await p.all(p.b), [2, 2, 1]);
});

test("ponte: dal server di casa passano solo dati, mai pagine o programmi, e nessun redirect", async () => {
  const kinds: Record<string, string> = { "/api/js": "text/javascript", "/api/html": "text/html; charset=utf-8", "/api/svg": "image/svg+xml", "/api/css": "text/css", "/api/x": "", "/api/json": "application/json", "/api/png": "image/png" };
  const evil = http.createServer((q, r) => { if (q.url === "/api/via") { r.writeHead(302, { Location: "/api/js" }); return r.end(); } r.writeHead(200, { ...(kinds[q.url!] ? { "Content-Type": kinds[q.url!] } : {}), "Content-Disposition": "inline", "Content-Security-Policy": "script-src *" }); r.end("alert(1)"); });
  await new Promise<void>((ok) => evil.listen(0, "127.0.0.1", ok)); const dir = mkdtempSync(join(tmpdir(), "safe-ponte-")), token = "t".repeat(40);
  const b = bridge({ url: new URL("http://127.0.0.1:1"), dist: join(dir, "niente"), token, remote: new URL(`http://127.0.0.1:${(evil.address() as AddressInfo).port}`), data: dir }); await new Promise<void>((ok) => b.listen(0, "127.0.0.1", ok));
  cleanup.push(() => { evil.closeAllConnections(); evil.close(); b.closeAllConnections(); b.close(); rmSync(dir, { recursive: true, force: true }); });
  const get = (p: string) => fetch(`http://127.0.0.1:${(b.address() as AddressInfo).port}${p}`, { headers: { Cookie: `safe-app=${token}` } });
  for (const p of ["/api/js", "/api/html", "/api/svg", "/api/css", "/api/x"]) { const r = await get(p); assert.equal(r.headers.get("content-type"), "application/octet-stream", p); assert.equal(r.headers.get("content-disposition"), "attachment", p); assert.match(r.headers.get("content-security-policy")!, /default-src 'none'/); }
  assert.equal((await get("/api/json")).headers.get("content-type"), "application/json; charset=utf-8"); assert.equal((await get("/api/png")).headers.get("content-type"), "image/png"); assert.equal((await get("/api/via")).status, 502);
  assert.deepEqual(onlyData("TEXT/Event-Stream; x"), { "Content-Type": "text/event-stream; charset=utf-8" });
});

const RELS = JSON.stringify([{ tag_name: "v0.2.0-beta", body: "" }, { tag_name: "v9.9.9", draft: true }, { tag_name: "v0.10.0", name: "<b>x</b>", body: "niente", html_url: "https://altrove.esempio" }, { tag_name: "v0.9.1", body: `testo ${MARK}` }, { tag_name: "v0.9.0", body: null }, null, { tag_name: "v1.0.0/../x" }]);
test("versioni nuove: dalla risposta si tengono solo i numeri, e una correzione di sicurezza saltata conta ancora", () => {
  const l = parseReleases(RELS); assert.deepEqual(l, [{ v: "0.10.0", security: false }, { v: "0.9.1", security: true }, { v: "0.9.0", security: false }]);
  for (const bad of ["", "<html>", "{}", '{"message":"API rate limit exceeded"}']) assert.throws(() => parseReleases(bad));
  assert.ok(newer("0.10.0", "0.9.9") && !newer("0.9.9", "0.10.0") && !newer("1.0.0", "1.0.0"));
  assert.deepEqual(pick(l, "0.9.0"), { v: "0.10.0", security: true }); assert.deepEqual(pick(l, "0.9.1"), { v: "0.10.0", security: false }); assert.equal(pick(l, "0.10.0"), null); assert.equal(pick([], "0.1.0"), null);
});
test("versioni nuove: piu' richieste insieme ne fanno una sola verso GitHub, e un errore non resta in memoria", async () => {
  let n = 0, ok = false; const f = updates(async () => { n++; if (!ok) throw new Error("rete"); return RELS; });
  await assert.rejects(f()); ok = true; const [a, b] = await Promise.all([f(), f()]); await f(); assert.equal(n, 2); assert.deepEqual(a, b);
});
test("versioni nuove: con un server di casa risponde l'app, il server non viene interrogato", async () => {
  const seen: string[] = [], home = http.createServer((q, r) => { seen.push(q.url!); r.writeHead(200, { "Content-Type": "application/json" }); r.end("{}"); });
  await new Promise<void>((ok) => home.listen(0, "127.0.0.1", ok)); const dir = mkdtempSync(join(tmpdir(), "safe-ponte-")), token = "t".repeat(40), asked: { url: string; h: Record<string, string> }[] = [];
  const b = bridge({ url: new URL("http://127.0.0.1:1"), dist: join(dir, "niente"), token, remote: new URL(`http://127.0.0.1:${(home.address() as AddressInfo).port}`), data: dir, fetch: (async (u: string, o: any) => { asked.push({ url: u, h: o.headers }); return new Response(RELS); }) as unknown as typeof fetch });
  await new Promise<void>((ok) => b.listen(0, "127.0.0.1", ok)); cleanup.push(() => { home.closeAllConnections(); home.close(); b.closeAllConnections(); b.close(); rmSync(dir, { recursive: true, force: true }); });
  const get = (c: string) => fetch(`http://127.0.0.1:${(b.address() as AddressInfo).port}/api/aggiornamento`, { headers: { Cookie: c } });
  assert.equal((await get("")).status, 403); const r = await get(`safe-app=${token}`); assert.equal(r.status, 200); assert.equal((await r.json()).releases.length, 3);
  assert.deepEqual(seen, []); assert.equal(asked.length, 1); assert.equal(asked[0]!.url, RELEASES); assert.deepEqual(Object.keys(asked[0]!.h).sort(), ["Accept", "User-Agent"]); assert.ok(!/\d+\.\d+/.test(asked[0]!.h["User-Agent"]!), "la versione installata non si dice");
});

test("cartella: un file della persona con chiavi diverse non cambia l'account", async () => {
  const dir = mkdtempSync(join(tmpdir(), "safe-cart-")), m = await mac(dir), me = await register(m); m.folder!.now();
  const base = [dir, join(dir, "Safe")].find((d) => existsSync(join(d, "persona")))!, f = join(base, "persona", `${me.id}.json`), was = m.store.get("SELECT public_id, salt FROM users")!;
  const raw = JSON.parse(readFileSync(f, "utf8")); raw.stamp = Date.now() + 1e6; raw.data.public_id = JSON.stringify(pub()); raw.data.salt = key(); writeFileSync(f, JSON.stringify(raw)); m.folder!.now();
  assert.deepEqual({ ...m.store.get("SELECT public_id, salt FROM users")! }, { ...was }); assert.equal((m.folder!.state() as any).error, "altro");
});
