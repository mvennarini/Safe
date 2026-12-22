import test from "node:test";
import assert from "node:assert/strict";
import { argon2id } from "hash-wasm";
import * as c from "../core/crypto.ts";
import { follow, writeRoster } from "../core/roster.ts";

export const argon: c.Argon = async (password, salt, k) =>
  new Uint8Array(await argon2id({ password, salt, memorySize: k.m, iterations: k.t, parallelism: k.p, hashLength: 64, outputType: "binary" }));

test("cifra e riapre; contesto, chiave o byte cambiati vengono rifiutati", async () => {
  const k = c.random(32), msg = c.utf8("segreto àèì");
  const box = await c.seal(k, "voce|a", msg);
  assert.deepEqual(await c.open(k, "voce|a", box), msg);
  await assert.rejects(c.open(k, "voce|b", box), c.CryptoError);
  await assert.rejects(c.open(c.random(32), "voce|a", box), c.CryptoError);
  for (const i of [0, 1, 33, 65, box.length - 1]) {
    const bad = box.slice(); bad[i] ^= 1;
    await assert.rejects(c.open(k, "voce|a", bad), c.CryptoError, `byte ${i}`);
  }
});

test("la lunghezza non trapela e due cifrature dello stesso testo sono diverse", async () => {
  const k = c.random(32);
  const a = await c.seal(k, "x", c.utf8("1")), b = await c.seal(k, "x", c.utf8("una password molto lunga, 123456789"));
  assert.equal(a.length, b.length);
  assert.notDeepEqual(a, await c.seal(k, "x", c.utf8("1")));
  assert.equal((await c.open(k, "x", await c.seal(k, "x", new Uint8Array(0)))).length, 0);
  assert.equal((await c.open(k, "x", await c.seal(k, "x", c.random(252)))).length, 252);
});

test("Argon2id coincide con il vettore dell'implementazione di riferimento PHC", async () => {
  // riferimento calcolato dall'implementazione ufficiale (phc-winner-argon2, test.c)
  const out = await argon2id({ password: "password", salt: "somesalt", memorySize: 65536, iterations: 2, parallelism: 1, hashLength: 32, outputType: "hex" });
  assert.equal(out, "09316115d5cf24ed5a15a31a3ba326e5cf32edc24702987c02b6566f61913cf7");
});

test("password e chiave segreta servono entrambe", async () => {
  const salt = c.random(32), sk = c.random(32);
  const a = await c.passwordKeys(argon, "cavallo batteria", sk, salt, c.KDF);
  const b = await c.passwordKeys(argon, "cavallo batteria", sk, salt, c.KDF);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a.auth, a.wrap);
  assert.notDeepEqual((await c.passwordKeys(argon, "cavallo batteria", c.random(32), salt, c.KDF)).auth, a.auth);
  assert.notDeepEqual((await c.passwordKeys(argon, "cavallo batterie", sk, salt, c.KDF)).auth, a.auth);
  await assert.rejects(c.passwordKeys(argon, "x", sk, salt, { m: 1024, t: 1, p: 1 }), /deboli/);
});

test("codici leggibili: andata, ritorno, errori di battitura", async () => {
  const b = c.random(32), code = await c.toCode(b);
  assert.match(code, /^([0-9A-Z]{7}-){7}[0-9A-Z]{7}$/);
  assert.deepEqual(await c.fromCode(code.toLowerCase().replace(/-/g, " ")), b);
  const bad = (code[0] === "7" ? "8" : "7") + code.slice(1);
  await assert.rejects(c.fromCode(bad), c.CryptoError);
  await assert.rejects(c.fromCode("ABC"), c.CryptoError);
});

test("scatola ibrida: la apre solo il destinatario, nel contesto giusto", async () => {
  const a = await c.newIdentity(), b = await c.newIdentity(), msg = c.random(32);
  const box = await c.sealTo(a.pub, "ctx", msg);
  assert.deepEqual(await c.openFrom(a, "ctx", box), msg);
  assert.deepEqual(await c.openFrom(await c.loadIdentity(a.stored), "ctx", box), msg);
  await assert.rejects(c.openFrom(b, "ctx", box));
  await assert.rejects(c.openFrom(a, "altro", box));
  // rotta solo meta' dello scambio (classica o quantistica): non si apre
  for (const at of [50, 500]) { const x = c.unb64(box); x[at] ^= 1; await assert.rejects(c.openFrom(a, "ctx", c.b64(x))); }
});

test("firma doppia: basta una meta' sbagliata e non vale", async () => {
  const a = await c.newIdentity(), b = await c.newIdentity(), m = c.utf8("messaggio");
  const s = await c.sign(a, "ctx", m);
  assert.ok(await c.verify(a.pub, "ctx", m, s));
  assert.ok(!(await c.verify(b.pub, "ctx", m, s)));
  assert.ok(!(await c.verify(a.pub, "altro", m, s)));
  assert.ok(!(await c.verify({ ...a.pub, dsa: b.pub.dsa }, "ctx", m, s)));
  assert.ok(!(await c.verify({ ...a.pub, ecdsa: b.pub.ecdsa }, "ctx", m, s)));
  assert.ok(!(await c.verify(a.pub, "ctx", m, "")));
});

test("accesso a una cassaforte: vale solo la chiave scritta nel registro", async () => {
  const luca = await c.newIdentity(), key = c.random(32), tag = await c.keyTag("v1", key), g = await c.grantKey("v1", 1, "luca", luca.pub, key);
  assert.deepEqual(await c.openGrant(luca, "v1", 1, "luca", g, tag), key);
  await assert.rejects(c.openGrant(luca, "v1", 2, "luca", g, tag)); await assert.rejects(c.openGrant(luca, "v2", 1, "luca", g, tag));
  await assert.rejects(c.openGrant(luca, "v1", 1, "luca", await c.grantKey("v1", 1, "luca", luca.pub, c.random(32)), tag), /registrata/);
});

test("registro dei membri: il server non aggiunge persone, non cambia ruoli, non torna indietro", async () => {
  const [anna, luca, server] = await Promise.all([c.newIdentity(), c.newIdentity(), c.newIdentity()]), k1 = await c.keyTag("v", c.random(32)), k2 = await c.keyTag("v", c.random(32));
  const m = async (id: string, who: c.Identity, role: "owner" | "editor" | "reader") => ({ id, role, hash: await c.idHash(who.pub) });
  const A = await m("anna", anna, "owner"), L = await m("luca", luca, "editor"), S = await m("server", server, "owner");
  const link = async (who: c.Identity, id: string, prev: string | null, version: number, key: string, members: any[], vault = "v") => ({ ...(await writeRoster(who, id, prev, { vault, version, key, members })), pub: who.pub });
  const one = await link(anna, "anna", null, 1, k1, [A]), two = await link(anna, "anna", one.body, 1, k1, [A, L]), three = await link(anna, "anna", two.body, 2, k2, [A]);
  assert.equal(await follow("v", null, [one, two, three]), three.body); assert.equal(await follow("v", two.body, [three]), three.body);
  const no = (known: string | null, l: any[], why: RegExp) => assert.rejects(follow("v", known, l), why);
  await no(one.body, [await link(server, "server", one.body, 1, k1, [A, S])], /proprietario/); // firma di uno sconosciuto
  await no(one.body, [{ ...(await link(server, "anna", one.body, 1, k1, [A, S])), pub: server.pub }], /proprietario/); // si spaccia per Anna
  await no(one.body, [{ ...(await link(server, "anna", one.body, 1, k1, [A, S])), pub: anna.pub }], /firma/);
  await no(two.body, [await link(luca, "luca", two.body, 1, k1, [A, { ...L, role: "owner" }])], /proprietario/); // un editor si promuove
  await no(two.body, [one], /catena/); await no(one.body, [three], /catena/); await no(null, [two], /catena/); // indietro, salti, inizio mancante
  await no(two.body, [await link(anna, "anna", two.body, 1, k1, [A])], /chiave nuova/); await no(one.body, [await link(anna, "anna", one.body, 1, k2, [A])], /chiave nuova/);
  await no(one.body, [await link(anna, "anna", one.body, 2, k1, [A])], /versione/); await no(null, [await link(anna, "anna", null, 1, k1, [A], "altra")], /catena/);
});

test("link: cancello e contenuto separati, password che cambia tutto, parametri deboli rifiutati", async () => {
  const k = c.random(32), salt = c.random(32), kdf = { m: 65536, t: 3, p: 1 };
  const open = await c.linkKeys(null, k, null), locked = await c.linkKeys(argon, k, "cavallo", salt, kdf), other = await c.linkKeys(argon, k, "cavallo!", salt, kdf);
  assert.notDeepEqual(open.gate, open.content); assert.notDeepEqual(open.gate, locked.gate); assert.notDeepEqual(locked.gate, other.gate); assert.notDeepEqual(locked.content, other.content);
  assert.deepEqual((await c.linkKeys(argon, k, "cavallo", salt, kdf)).content, locked.content);
  assert.notDeepEqual((await c.linkKeys(null, c.random(32), null)).gate, open.gate, "il cancello dipende dalla chiave dell'indirizzo");
  await assert.rejects(c.linkKeys(argon, k, "x", salt, { m: 1024, t: 1, p: 1 }), c.CryptoError);
  await assert.rejects(c.linkKeys(null, c.random(16), null), c.CryptoError);
});
test("registro: chi e' proprietario puo' passare a un'identita' nuova, firmando con la vecchia e cambiando chiave", async () => {
  const old = await c.newIdentity(), neu = await c.newIdentity(), luca = await c.newIdentity(), H = async (i: c.Identity) => c.idHash(i.pub), k1 = c.random(32), k2 = c.random(32), k3 = c.random(32);
  const L = { id: "luca", hash: await H(luca), role: "editor" as const }, A = async (i: c.Identity) => ({ id: "anna", hash: await H(i), role: "owner" as const });
  const page = async (by: c.Identity, prev: string | null, version: number, key: Uint8Array<ArrayBuffer>, members: any[]) => ({ ...(await writeRoster(by, "anna", prev, { vault: "v", version, key: await c.keyTag("v", key), members })), pub: by.pub });
  const one = await page(old, null, 1, k1, [await A(old), L]), two = await page(old, one.body, 2, k2, [await A(neu), L]), three = await page(neu, two.body, 3, k3, [await A(neu)]);
  assert.equal(await follow("v", null, [one, two, three]), three.body); assert.equal(await follow("v", one.body, [two, three]), three.body, "chi si fidava della vecchia segue il passaggio");
  await assert.rejects(follow("v", one.body, [await page(neu, one.body, 2, k2, [await A(neu), L])]), /proprietario/, "la nuova non si nomina da sola");
  await assert.rejects(follow("v", one.body, [await page(old, one.body, 1, k1, [await A(neu), L])]), /chiave nuova/, "non basta cambiare identita': serve la chiave nuova");
  await assert.rejects(follow("v", two.body, [await page(old, two.body, 3, k3, [await A(old)])]), /proprietario/, "dopo il passaggio la vecchia non firma piu'");
});
