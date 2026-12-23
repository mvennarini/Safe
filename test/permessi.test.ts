// Ogni operazione del server, una per una, bussando come anonimo, come persona estranea e come persona non amministratrice.
// Le operazioni si leggono dall'elenco vero: chi ne aggiunge una deve dire qui chi puo' usarla, altrimenti la prova si ferma.
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { api } from "../server/api.ts";
import { Store } from "../server/db.ts";
import { serve } from "../server/http.ts";
import { hotp } from "../server/secure.ts";

const dir = mkdtempSync(join(tmpdir(), "safe-perm-")), url = new URL("http://localhost:8494"), store = new Store(dir), routes = api({ store, url, setupCode: "PROV-ACOD", version: "test", fetch: (async () => { throw new Error("niente rete nelle prove"); }) as typeof fetch });
const server = serve({ url, trustProxy: true, dist: join(dir, "niente") }, routes); let base = "";
before(async () => { await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok)); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`; });
after(() => { server.closeAllConnections(); server.close(); store.close(); rmSync(dir, { recursive: true, force: true }); });

const box = (n = 100) => crypto.randomBytes(n).toString("base64url"), key = () => box(32), pub = () => ({ ecdh: box(97), kem: box(1568), ecdsa: box(97), dsa: box(2592) });
interface Who { id: string; cookie: string; vault: string }
let net = 0;
async function call(who: Who | null, method: string, path: string, body: object | Buffer = {}) {
  const raw = Buffer.isBuffer(body), r = await fetch(base + path, { method, headers: { Origin: url.origin, "X-Forwarded-For": `10.0.${net >> 8}.${net++ & 255}`, "Content-Type": raw ? "application/octet-stream" : "application/json", ...(who ? { Cookie: who.cookie } : {}) }, body: method === "GET" ? undefined : raw ? new Uint8Array(body) : JSON.stringify(body) });
  const t = await r.text(); let b: any = {}; try { b = JSON.parse(t); } catch { /* byte */ } return { status: r.status, body: b, text: t, cookie: r.headers.get("set-cookie")?.split(";")[0] ?? "" };
}
const roster = (vault: string, by: string) => ({ body: JSON.stringify({ v: 1, vault, seq: 1, version: 1, by, members: [{ id: by, role: "owner" }] }), sig: box(4723) });
async function join_(email: string, from: object): Promise<Who> {
  const a = (await call(null, "POST", "/registrazione", { email, ...from })).body, vault = crypto.randomUUID();
  const r = await call(null, "POST", "/registrazione/fine", { token: a.token, code: hotp(a.totp, Math.floor(Date.now() / 30000)), name: email, device: "t", salt: key(), kdf: { m: 131072, t: 4, p: 1 }, auth: key(), accountBox: box(), secretBox: box(), publicId: pub(), privateBox: box(), recoveryBox: box(), profileBox: box(), kit: { auth: key(), box: box() }, recovery: { publicId: pub(), share: box() }, vault: { id: vault, meta: box(), box: box(), roster: roster(vault, a.userId) } });
  assert.equal(r.status, 200, r.text); return { id: r.body.me.id, cookie: r.cookie, vault };
}
const OPEN = new Set(["GET /stato", "GET /salute", "POST /registrazione", "POST /registrazione/fine", "POST /accesso/inizio", "POST /accesso", "POST /accesso/codice", "POST /passkey/accesso", "POST /passkey/accesso/fine", "POST /kit", "POST /kit/fine", "POST /uscita", "GET /link/:id", "POST /link/:id/apri"]);
/** Vogliono la password o la passkey negli ultimi cinque minuti. */
const FRESH = ["DELETE /casseforti/:id", "PUT /viaggio", "DELETE /account", "POST /password", "POST /chiavi", "POST /kit/nuovo", "POST /codici", "POST /2fa", "POST /2fa/fine", "POST /passkey", "POST /passkey/fine", "DELETE /passkey/:id"];
const ADMIN = routes.filter(([, p]) => p.startsWith("/admin")).map(([m, p]) => `${m} ${p}`);

test("ogni operazione: chi non deve non passa, e niente cambia", async () => {
  const anna = await join_("anna@casa.it", { code: "PROV-ACOD" }), inv = await call(anna, "POST", "/admin/inviti", { label: "x" }), eva = await join_("eva@casa.it", { invite: inv.body.invite });
  const item = crypto.randomUUID(), file = crypto.randomUUID(), link = crypto.randomUUID(), secret = box(600), bytes = crypto.randomBytes(300);
  assert.equal((await call(anna, "PUT", `/voci/${item}`, { vault: anna.vault, baseRev: 0, keyVersion: 1, blob: secret })).status, 200); assert.equal((await call(anna, "PUT", `/allegati/${file}?vault=${anna.vault}&item=${item}`, bytes)).status, 200); assert.equal((await call(anna, "POST", "/link", { id: link, label: box(), blob: secret, gate: key(), expires: 864e5, views: 3 })).status, 200);
  const session = (await call(anna, "GET", "/dispositivi")).body.devices[0].id, invite = (await call(anna, "POST", "/admin/inviti", { label: "y" }), await call(anna, "GET", "/admin")).body.invites[0].id;
  const photo = () => JSON.stringify(["users", "vaults", "members", "items", "files", "sends", "invites", "passkeys", "recovery", "recovery_shares", "recovery_codes", "rosters"].map((t) => store.all(`SELECT * FROM ${t}`)).map((l) => l.map((x) => ({ ...x, data: x.data ? "si" : undefined })))), was = photo();

  // anonimo, sessione inventata
  for (const [m, p] of routes) { const n = `${m} ${p}`; if (OPEN.has(n)) continue; for (const who of [null, { ...eva, cookie: `safe=${key()}` }]) { const raw = n === "PUT /allegati/:id", r = await call(who, m, p.replaceAll(":id", p.startsWith("/voci") ? item : p.startsWith("/allegati/:") ? file : anna.vault), raw ? bytes : {}); assert.equal(r.status, 401, `${n}: ${r.status} ${r.text}`); } }
  assert.equal(photo(), was);

  // un'altra persona, con una sessione vera e appena confermata, sulle cose di Anna
  const body: Record<string, object | Buffer> = { "PUT /voci/:id": { vault: anna.vault, baseRev: store.get("SELECT rev FROM items WHERE id = ?", item)!.rev, keyVersion: 1, deleted: true }, "PUT /casseforti/:id": { meta: box(), keyVersion: 1 }, "POST /casseforti/:id/persone": { user: eva.id, role: "owner", keyVersion: 1, box: box(), roster: roster(anna.vault, eva.id) }, "POST /casseforti/:id/chiave": { keyVersion: 1, members: [], items: [], meta: box(), roster: roster(anna.vault, eva.id) }, "PUT /casseforti/:id/nascosta": { hide: true }, "PUT /allegati/:id": bytes, "POST /allegati/sposta": { from: anna.vault, item, to: eva.vault, toItem: item, ids: [file] } };
  for (const [m, p] of routes) {
    const n = `${m} ${p}`; if (!/^\/(voci|casseforti|allegati)/.test(p) || n === "POST /casseforti") continue;
    const path = n === "PUT /allegati/:id" ? `/allegati/${crypto.randomUUID()}?vault=${anna.vault}&item=${item}` : p.startsWith("/voci") ? `/voci/${item}` : p.startsWith("/allegati/:") ? `/allegati/${file}` : p.replace(":id", anna.vault).replace(":id", anna.id);
    const r = await call(eva, m, path, body[n] ?? {}); assert.equal(r.status, 404, `${n}: ${r.status} ${r.text}`); assert.ok(!r.text.includes(secret.slice(0, 40)));
  }
  // la stessa voce portata nella propria cassaforte: ne' letta ne' sovrascritta
  assert.equal((await call(eva, "PUT", `/voci/${item}`, { vault: eva.vault, baseRev: 0, keyVersion: 1, blob: box(600) })).status, 404); assert.equal((await call(eva, "GET", `/allegati/${file}?vault=${eva.vault}`)).status, 404);
  await call(eva, "DELETE", `/link/${link}`); await call(eva, "DELETE", `/dispositivi/${session}`); await call(eva, "DELETE", `/passkey/${file}`); assert.ok(!(await call(eva, "GET", "/sync")).text.includes(secret.slice(0, 40)));
  assert.equal(photo(), was); assert.equal((await call(anna, "GET", "/sync")).status, 200);

  // amministrazione: una persona normale mai
  assert.ok(ADMIN.length >= 7); for (const n of ADMIN) { const [m, p] = n.split(" ") as [string, string], r = await call(eva, m, p.replace(":id", p.includes("inviti") ? invite : anna.id), { role: "admin", status: "suspended", share: box(), label: "x", token: key(), code: "000000" }); assert.equal(r.status, 403, `${n}: ${r.status} ${r.text}`); assert.equal(r.body.error, "permesso", n); }
  assert.equal(photo(), was);

  // sessione vecchia di cinque minuti: le operazioni delicate chiedono la password, anche a un'amministratrice
  store.run("UPDATE sessions SET reauth_until = 0");
  const names = new Set(routes.map(([m, p]) => `${m} ${p}`)); for (const n of [...FRESH, ...ADMIN.filter((x) => !["GET /admin", "DELETE /admin/inviti/:id", "POST /admin/reset"].includes(x))]) { assert.ok(names.has(n), n); const [m, p] = n.split(" ") as [string, string], r = await call(anna, m, p.replace(":id", p.startsWith("/casseforti") ? anna.vault : eva.id), {}); assert.equal(r.status, 403, `${n}: ${r.status} ${r.text}`); assert.equal(r.body.error, "conferma", n); }
  assert.equal(photo(), was);
});

test("dati storti su ogni operazione: mai un errore interno", async () => {
  const me = (await call(null, "GET", "/stato")).body; assert.equal(me.setup, false);
  const email = "luca@casa.it"; store.run("UPDATE sessions SET reauth_until = ?", Date.now() + 1e6); const admin = store.get("SELECT id FROM users WHERE role = 'admin'")!; const cookie = key(); store.run("INSERT INTO sessions VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)", crypto.randomUUID(), crypto.createHash("sha512").update(cookie).digest("base64url"), admin.id, "t", "", Date.now(), Date.now(), Date.now() + 1e7);
  const who = { id: admin.id as string, cookie: `safe=${cookie}`, vault: "" }, odd: unknown[] = [null, true, -1, 1e308, "", "x".repeat(5000), "\u0000", "__proto__", "' OR 1=1 --", [], [null], [[[]]], {}, { toString: 1 }, { __proto__: null, id: {} }];
  const fields = ["email", "auth", "token", "code", "invite", "vault", "blob", "baseRev", "keyVersion", "deleted", "members", "items", "roster", "meta", "box", "user", "role", "status", "share", "label", "name", "response", "publicId", "salt", "kdf", "accountBox", "secretBox", "profileBox", "profileRev", "rev", "vaults", "recovery", "links", "gate", "expires", "views", "from", "to", "item", "toItem", "ids", "hide", "on", "id", "kit", "device"];
  let n = 0; const errs: string[] = [], old = console.error; console.error = (...a) => void errs.push(a.join(" "));
  try {
    for (const [m, p] of routes) { if (["DELETE /account", "POST /uscita", "GET /live"].includes(`${m} ${p}`)) continue;
      for (const v of odd) for (const q of m === "GET" ? ["", "?dopo=%00&since=NaN&epoca[]=1&vault[]=2&url=%ff"] : [""]) { const r = await call(who, m, p.replaceAll(":id", "A".repeat(20)) + q, Object.fromEntries(fields.map((f) => [f, v]))); n++; assert.ok(r.status < 500 || (r.status === 502 || r.status === 503), `${m} ${p} con ${JSON.stringify(v)?.slice(0, 40)}: ${r.status} ${r.text}`); } }
  } finally { console.error = old; }
  assert.deepEqual(errs, []); assert.ok(n > 700, String(n)); assert.ok(store.get("SELECT 1 FROM users WHERE id = ?", admin.id)); void email;
});
