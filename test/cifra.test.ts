// Cifrare file e testi: avanti e indietro, scambio con il programma age ufficiale nei due versi, e tutto quello che deve fallire senza dare niente.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Encrypter, generateX25519Identity, identityToRecipient } from "age-encryption";
import { isArmored, isSealed, newKey, newName, seal, SealError, sealId, unseal } from "../web/src/cifra.ts";

const bytes = async (b: Blob) => new Uint8Array(await b.arrayBuffer()), rnd = (n: number) => { const o = new Uint8Array(n); for (let i = 0; i < n; i += 65536) crypto.getRandomValues(o.subarray(i, i + 65536)); return o; };
const why = (w: string) => (e: unknown) => e instanceof SealError && e.why === w;
const KEY = newKey(), CH = 65536;

test("la chiave ha 160 bit, senza segni preferiti", () => {
  assert.match(KEY, /^([a-km-np-z2-9]{4}-){7}[a-km-np-z2-9]{4}$/); assert.match(newName(), /^safe-[a-z2-9]{8}\.age$/);
  const n = new Map<string, number>(), many = Array.from({ length: 4000 }, newKey); assert.equal(new Set(many).size, 4000);
  for (const k of many) for (const c of k.replaceAll("-", "")) n.set(c, (n.get(c) ?? 0) + 1);
  assert.equal(n.size, 32); for (const [c, x] of n) assert.ok(Math.abs(x - 4000) < 400, `${c}: ${x}`); // attesi 4000 per segno
});

test("avanti e indietro, anche vuoto e ai bordi dei blocchi", async () => {
  for (const size of [0, 1, CH - 1, CH, CH + 1, 3 * CH, 3 * CH + 777]) {
    const p = rnd(size), s = await seal(new Blob([p]), KEY); assert.ok(await isSealed(s.blob));
    const o = await unseal(s.blob, [KEY]); assert.deepEqual(await bytes(o.blob), p, `${size}`); assert.equal(await sealId(s.blob), s.id);
  }
});

test("lo stesso contenuto cifrato due volte non si somiglia e ha un'impronta diversa", async () => {
  const p = new Blob(["uguale"]), a = await seal(p, KEY), b = await seal(p, KEY); assert.notEqual(a.id, b.id); assert.notDeepEqual(await bytes(a.blob), await bytes(b.blob));
});

test("testo: il blocco si incolla, anche con righe di Windows e spazi attorno", async () => {
  const txt = "Segreto: perché no? ✓\nseconda riga", s = await seal(new Blob([txt]), KEY, true); assert.ok(isArmored(s.text!)); assert.ok(!s.text!.includes("Segreto"));
  for (const v of [s.text!, `\n  ${s.text!.replaceAll("\n", "\r\n")}  \n`]) { const b = new Blob([v]); assert.equal(await sealId(b), s.id); assert.equal(await (await unseal(b, [KEY])).blob.text(), txt); }
  await assert.rejects(unseal(new Blob([s.text!.replace("-----END AGE", "-----END")]), [KEY]), why("rovinato"));
});

test("fra piu' chiavi trova quella giusta; con quelle sbagliate non da' niente", async () => {
  const s = await seal(new Blob(["x"]), KEY); assert.equal((await unseal(s.blob, [newKey(), KEY])).used, 1);
  await assert.rejects(unseal(s.blob, [newKey(), newKey()]), why("chiave")); await assert.rejects(unseal(s.blob, []), why("chiave"));
});

test("un bit cambiato in qualsiasi punto, o un pezzo tolto, aggiunto o scambiato: niente risultato", async () => {
  const p = rnd(2 * CH + 500), good = await bytes((await seal(new Blob([p]), KEY)).blob), head = good.length - (p.length + 16 + 3 * 16); // nonce e tre etichette
  const bad = (f: (b: Uint8Array) => Uint8Array) => assert.rejects(unseal(new Blob([f(good.slice()) as Uint8Array<ArrayBuffer>]), [KEY]), (e) => e instanceof SealError);
  const spots = [0, 5, 25, 40, head - 40, head - 2, head, head + 15, head + 16, head + 16 + CH, head + 16 + CH + 16, good.length - 17, good.length - 1];
  for (const i of spots) await bad((b) => { b[i]! ^= 1; return b; });
  for (const cut of [1, 16, 17, 516, 517, CH, CH + 516, p.length, good.length - head, good.length - 10]) await bad((b) => b.subarray(0, b.length - cut));
  await bad((b) => { const o = new Uint8Array(b.length + 1); o.set(b); return o; }); await bad((b) => { const o = new Uint8Array(b.length * 2); o.set(b); o.set(b, b.length); return o; });
  await bad((b) => { const at = head + 16, c = CH + 16, x = b.slice(at, at + c); b.copyWithin(at, at + c, at + 2 * c); b.set(x, at + c); return b; });
});

test("file che non sono di Safe: motivo chiaro, e nessuna memoria sprecata", async () => {
  await assert.rejects(unseal(new Blob(["ciao"]), [KEY]), why("formato")); await assert.rejects(unseal(new Blob([]), [KEY]), why("formato"));
  await assert.rejects(unseal(new Blob(["age-encryption.org/v1\n"]), [KEY]), why("rovinato")); await assert.rejects(unseal(new Blob(["age-encryption.org/v1\n", "x".repeat(200000)]), [KEY]), why("rovinato"));
  const e = new Encrypter(); e.addRecipient(await identityToRecipient(await generateX25519Identity())); await assert.rejects(unseal(new Blob([await e.encrypt("x") as Uint8Array<ArrayBuffer>]), [KEY]), why("pubblica"));
  const h = await (await seal(new Blob(["x"]), KEY)).blob.text(), t0 = Date.now(); await assert.rejects(unseal(new Blob([h.replace(/( scrypt \S+) 16\n/, "$1 30\n")]), [KEY]), why("pesante")); assert.ok(Date.now() - t0 < 200);
});

test("scambio nei due versi con il programma age ufficiale", { skip: (() => { try { execFileSync("which", ["age", "age-plugin-batchpass"], { stdio: "pipe" }); return false; } catch { return "programma age non installato"; } })() }, async () => {
  const d = mkdtempSync(join(tmpdir(), "safe-age-")), at = (n: string) => join(d, n), age = (key: string, ...a: string[]) => execFileSync("age", [...a.slice(0, 1), "-j", "batchpass", ...a.slice(1)], { env: { ...process.env, AGE_PASSPHRASE: key }, stdio: "pipe" });
  try {
    const p = rnd(3 * CH + 9), s = await seal(new Blob([p]), KEY, true);
    writeFileSync(at("a.age"), await bytes(s.blob)); age(KEY, "-d", "-o", at("a"), at("a.age")); assert.deepEqual(new Uint8Array(readFileSync(at("a"))), p);
    writeFileSync(at("t.age"), s.text!); age(KEY, "-d", "-o", at("t"), at("t.age")); assert.deepEqual(new Uint8Array(readFileSync(at("t"))), p);
    assert.throws(() => age(newKey(), "-d", "-o", at("no"), at("a.age")));
    writeFileSync(at("b"), p); age(KEY, "-e", "-o", at("b.age"), at("b")); assert.deepEqual(await bytes((await unseal(new Blob([readFileSync(at("b.age"))]), [KEY])).blob), p);
    age(KEY, "-e", "-a", "-o", at("c.age"), at("b")); assert.deepEqual(await bytes((await unseal(new Blob([readFileSync(at("c.age"))]), [KEY])).blob), p);
  } finally { rmSync(d, { recursive: true, force: true }); }
});
