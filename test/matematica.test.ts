// La matematica della cifratura, rifatta da capo con altri programmi: node:crypto e OpenSSL seguono docs/crittografia.md
// senza usare core/crypto.ts. Se i due conti non coincidono, o il codice o la descrizione sbaglia.
import test from "node:test";
import assert from "node:assert/strict";
import nc from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { argon2id } from "hash-wasm";
import { ml_kem1024 } from "@noble/post-quantum/ml-kem.js";
import { ml_dsa87 } from "@noble/post-quantum/ml-dsa.js";
import * as c from "../core/crypto.ts";

const hex = (s: string) => Buffer.from(s.replace(/\s/g, ""), "hex"), u = (b: Uint8Array) => Buffer.from(b), url = (s: string) => Buffer.from(s, "base64url");
/** HKDF-SHA512 scritto dalla definizione (RFC 5869), solo con HMAC. */
function hkdf(ikm: Uint8Array, salt: Uint8Array, info: string, len: number): Buffer {
  const prk = nc.createHmac("sha512", salt).update(ikm).digest(); let t = Buffer.alloc(0), out = Buffer.alloc(0);
  for (let i = 1; out.length < len; i++) { t = nc.createHmac("sha512", prk).update(Buffer.concat([t, Buffer.from(info), Buffer.from([i])])).digest(); out = Buffer.concat([out, t]); }
  return out.subarray(0, len);
}
const frame = (...p: Uint8Array[]) => Buffer.concat(p.flatMap((x) => { const n = Buffer.alloc(4); n.writeUInt32BE(x.length); return [n, u(x)]; }));
/** Apre un blocco come lo descrive la documentazione: versione, sale, impegno, AES-256-GCM, riempimento a 256. */
function open(key: Uint8Array, ctx: string, box: Uint8Array): Buffer {
  const b = u(box), k = hkdf(key, b.subarray(1, 33), `safe/v1/aead|${ctx}`, 76); assert.equal(b[0], 1); assert.deepEqual(b.subarray(33, 65), k.subarray(44)); assert.equal((b.length - 81) % 256, 0);
  const d = nc.createDecipheriv("aes-256-gcm", k.subarray(0, 32), k.subarray(32, 44)).setAAD(Buffer.from(ctx)).setAuthTag(b.subarray(-16)), p = Buffer.concat([d.update(b.subarray(65, -16)), d.final()]), n = p.readUInt32BE(0);
  assert.ok(p.subarray(4 + n).every((x) => x === 0)); return p.subarray(4, 4 + n);
}
const OPENSSL = ["openssl", "/opt/homebrew/bin/openssl"].find((o) => { try { return /ML-KEM-1024/.test(execFileSync(o, ["list", "-kem-algorithms"], { stdio: ["ignore", "pipe", "ignore"] }).toString()); } catch { return false; } });
const noOpenssl = OPENSSL ? false : "serve OpenSSL 3.5 o piu' nuovo";
/** Una chiave privata post-quantistica da seme, nella busta PKCS#8 dello standard (solo il seme). */
const seedKey = (oid: string, seed: Uint8Array) => { const tlv = (t: number, v: Buffer) => Buffer.concat([Buffer.from([t, v.length]), v]); return tlv(0x30, Buffer.concat([hex("020100"), tlv(0x30, tlv(0x06, hex(oid))), tlv(0x04, tlv(0x80, u(seed)))])); };
const inDir = <T>(f: (put: (n: string, b: Uint8Array) => string, run: (...a: string[]) => Buffer, dir: string) => T): T => { const d = mkdtempSync(join(tmpdir(), "safe-mat-")); try { return f((n, b) => { writeFileSync(join(d, n), b); return join(d, n); }, (...a) => execFileSync(OPENSSL!, a, { stdio: ["ignore", "pipe", "pipe"] }), d); } finally { rmSync(d, { recursive: true, force: true }); } };

test("HKDF: il conto scritto dalla definizione coincide con quello di OpenSSL", () => {
  for (const n of [32, 64, 76, 200]) { const k = nc.randomBytes(32), s = nc.randomBytes(32); assert.deepEqual(hkdf(k, s, "prova|è", n), Buffer.from(nc.hkdfSync("sha512", k, s, Buffer.from("prova|è"), n))); }
});

test("blocco cifrato: si riapre con un'altra implementazione, per ogni lunghezza intorno al riempimento", async () => {
  for (const n of [0, 1, 251, 252, 253, 508, 509, 5000]) { const k = c.random(32), p = c.random(n), b = await c.seal(k, "voce|v|é", p); assert.deepEqual(open(k, "voce|v|é", b), u(p)); assert.equal(b.length, 81 + Math.ceil((n + 4) / 256) * 256); }
});

test("blocco cifrato: ogni byte e' protetto, e un blocco tagliato o allungato non si apre", async () => {
  const k = c.random(32), b = await c.seal(k, "x", c.utf8("segreto"));
  for (let i = 0; i < b.length; i++) { const x = b.slice(); x[i]! ^= 1 << (i % 8); await assert.rejects(c.open(k, "x", x), c.CryptoError, `byte ${i}`); }
  for (const x of [b.slice(0, -1), b.slice(0, 80), new Uint8Array(0), c.concat(b, new Uint8Array(1)), c.concat(b, new Uint8Array(256))]) await assert.rejects(c.open(k, "x", x), c.CryptoError);
});

test("nessun sale si ripete, quindi nessuna coppia chiave e nonce", async () => {
  const k = c.random(32), seen = new Set<string>(); for (let i = 0; i < 5000; i++) seen.add(u((await c.seal(k, "x", c.utf8("1"))).subarray(1, 33)).toString("hex")); assert.equal(seen.size, 5000);
});

test("password principale: Argon2id, chiave segreta e HKDF rifatti da capo danno le stesse chiavi", { skip: noOpenssl }, async () => {
  const argon: c.Argon = async (password, salt, k) => new Uint8Array(await argon2id({ password, salt, memorySize: k.m, iterations: k.t, parallelism: k.p, hashLength: 64, outputType: "binary" }));
  const pw = "Caffè ﬁne 😀", sk = c.random(32), salt = c.random(32), got = await c.passwordKeys(argon, pw, sk, salt, c.KDF);
  const slow = hex(execFileSync(OPENSSL!, ["kdf", "-keylen", "64", "-kdfopt", `hexpass:${Buffer.from(pw.normalize("NFKC")).toString("hex")}`, "-kdfopt", `hexsalt:${u(salt).toString("hex")}`, "-kdfopt", `memcost:${c.KDF.m}`, "-kdfopt", `iter:${c.KDF.t}`, "-kdfopt", "lanes:1", "ARGON2ID"]).toString().replace(/[:\s]/g, ""));
  const root = hkdf(Buffer.concat([slow, u(sk)]), salt, "safe/v1/root", 64);
  assert.deepEqual(u(got.auth), hkdf(root, salt, "safe/v1/auth", 32)); assert.deepEqual(u(got.wrap), hkdf(root, salt, "safe/v1/wrap", 32));
  for (const bad of [{ m: 65535, t: 4, p: 1 }, { m: 131072, t: 2, p: 1 }, { m: 131072, t: 4, p: 0 }, { m: 131072, t: 4, p: 5 }, { m: 2 ** 21, t: 4, p: 1 }, { m: 131072, t: 21, p: 1 }, { m: NaN, t: 4, p: 1 }]) await assert.rejects(c.passwordKeys(async () => { throw new Error("non deve arrivare qui"); }, pw, sk, salt, bad), /deboli/);
});

test("chiave per una persona: OpenSSL e node:crypto aprono cio' che chiude Safe (P-384 e ML-KEM-1024)", { skip: noOpenssl }, async () => {
  const me = await c.newIdentity(), priv = JSON.parse(me.stored), msg = c.random(32), b = url(await c.sealTo(me.pub, "ctx", msg)), eph = b.subarray(1, 98), ct = b.subarray(98, 1666);
  const kem = inDir((put, run, d) => { run("pkeyutl", "-decap", "-inkey", put("k.der", seedKey("608648016503040403", url(priv.kem))), "-keyform", "DER", "-in", put("ct", ct), "-secret", join(d, "ss")); return readFileSync(join(d, "ss")); });
  assert.deepEqual(kem, u(ml_kem1024.decapsulate(ct, me.kem)));
  const jwk = { kty: "EC", crv: "P-384", x: eph.subarray(1, 49).toString("base64url"), y: eph.subarray(49).toString("base64url") };
  const dh = nc.diffieHellman({ privateKey: nc.createPrivateKey({ key: url(priv.ecdh), format: "der", type: "pkcs8" }), publicKey: nc.createPublicKey({ key: jwk, format: "jwk" }) });
  const key = hkdf(frame(kem, dh), nc.createHash("sha512").update(frame(ct, eph, url(me.pub.kem), url(me.pub.ecdh))).digest(), "safe/v1/ibrido", 32);
  assert.deepEqual(open(key, "ctx", b.subarray(1666)), u(msg));
});

test("firme: OpenSSL accetta le due meta' di Safe, e Safe accetta una firma ML-DSA-87 di OpenSSL", { skip: noOpenssl }, async () => {
  const me = await c.newIdentity(), priv = JSON.parse(me.stored), msg = c.utf8("messaggio"), s = url(await c.sign(me, "ctx", msg)), m = frame(Buffer.from("safe/v1/firma|ctx"), msg);
  const pub = url(me.pub.ecdsa), ec = nc.createPublicKey({ key: { kty: "EC", crv: "P-384", x: pub.subarray(1, 49).toString("base64url"), y: pub.subarray(49).toString("base64url") }, format: "jwk" });
  assert.ok(nc.verify("sha384", m, { key: ec, dsaEncoding: "ieee-p1363" }, s.subarray(0, 96)));
  inDir((put, run, d) => {
    const k = put("k.der", seedKey("608648016503040313", url(priv.dsa))), f = put("m", m);
    run("pkey", "-in", k, "-inform", "DER", "-pubout", "-outform", "DER", "-out", join(d, "p.der")); assert.deepEqual(readFileSync(join(d, "p.der")).subarray(-2592), url(me.pub.dsa), "la chiave pubblica dal seme e' la stessa");
    assert.match(run("pkeyutl", "-verify", "-pubin", "-inkey", join(d, "p.der"), "-keyform", "DER", "-rawin", "-in", f, "-sigfile", put("s", s.subarray(96))).toString(), /Success/i);
    run("pkeyutl", "-sign", "-inkey", k, "-keyform", "DER", "-rawin", "-in", f, "-out", join(d, "s2")); assert.ok(ml_dsa87.verify(readFileSync(join(d, "s2")), m, url(me.pub.dsa)));
  });
});

test("chiavi pubbliche storte: punti fuori dalla curva e chiavi ML-KEM fuori misura si rifiutano", async () => {
  const me = await c.newIdentity(), other = await c.newIdentity(), bad = url(me.pub.ecdh); bad[96]! ^= 1;
  await assert.rejects(c.sealTo({ ...me.pub, ecdh: bad.toString("base64url") }, "x", c.random(32))); await assert.rejects(c.sealTo({ ...me.pub, kem: Buffer.alloc(1568, 0xff).toString("base64url") }, "x", c.random(32)));
  const box = url(await c.sealTo(me.pub, "x", c.random(32))); bad.copy(box, 1); await assert.rejects(c.openFrom(me, "x", box.toString("base64url")));
  // le due meta' della firma non si mescolano fra persone, contesti o messaggi
  const a = url(await c.sign(me, "x", c.utf8("m"))), b = url(await c.sign(other, "x", c.utf8("m"))); assert.equal(await c.verify(me.pub, "x", c.utf8("m"), Buffer.concat([a.subarray(0, 96), b.subarray(96)]).toString("base64url")), false); assert.equal(await c.verify(me.pub, "x", c.utf8("m"), Buffer.concat([b.subarray(0, 96), a.subarray(96)]).toString("base64url")), false);
});

test("impronta: 30 cifre distribuite in modo uniforme e legate a tutte e quattro le chiavi", async () => {
  const me = await c.newIdentity(), other = await c.newIdentity(), f = await c.fingerprint(me.pub), h = nc.createHash("sha512").update("safe/v1/impronta").update(frame(...(["ecdh", "kem", "ecdsa", "dsa"] as const).map((k) => url(me.pub[k])))).digest();
  assert.equal(f, Array.from({ length: 6 }, (_, i) => String(h.readBigUInt64BE(i * 8) % 100000n).padStart(5, "0")).join(" "));
  for (const k of ["ecdh", "kem", "ecdsa", "dsa"] as const) assert.notEqual(await c.fingerprint({ ...me.pub, [k]: other.pub[k] }), f, k);
});

test("un blocco scritto con la versione 1 si aprira' sempre: il formato non cambia sotto i dati di chi usa gia' Safe", async () => {
  const k = new Uint8Array(32).fill(7), box = "AVflvCJaAj0KQ5VdfbEpXc84bGKvELavEpBUfiFGy6DLgimCq0gb-cth82HkKRv552-QRqlkcDWApLxdHnRvaPDdPO_CvIs23JKpE-1DqBtuzr1dY9TcyIF-_SOZcAF_uXKygJN2JtRh3gpar6vmILBF9N9qcixVKGNSl9FLjqjeePXr9PdkBxUurz_CBKgqeWTFXdsfIEOKuEtFoVd2MOh36AV1ksvRh8tGa24oMGVgRtgtAWW4J4vCdEtk4WOqBnTOC2udk8vV00KANZwWgtCLmc58xQXCOGhiENgiRZSMsAU7Bc8rMZSglV3rbmDAC_yIVBHzi6K_geu7_rxO9ciUNb7F9Cch0mJLwrUgnn3_ckPQQGoorlSKo_U-ck5zsZNSY4UKK6xzSA5xNKWkdJf-oyWrqpPqJYqwXnv-55KlInynvuu5gXTWQN62r_GFog"; assert.equal(c.text(await c.open(k, "voce|fissa", c.unb64(box))), "Safe, formato 1");
});
