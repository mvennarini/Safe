// L'app per Mac: il server che risponde solo all'app, la persona unica senza sessioni, e due Mac che si parlano attraverso una cartella.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import type { AddressInfo } from "node:net";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../server/db.ts";
import { api } from "../server/api.ts";
import { serve } from "../server/http.ts";
import { replicate, resolve, type Folder } from "../server/cartella.ts";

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
  for (const c of ["", "safe-app=", `safe-app=${m.token.slice(0, -1)}x`, `safe=${m.token}`]) {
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
  assert.doesNotMatch(readFileSync(join(shared, "persona", `${me.id}.json`), "utf8"), /totp|password/i);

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
});
