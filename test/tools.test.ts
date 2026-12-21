import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { encode } from "uqr";
import { ed25519 } from "@noble/curves/ed25519.js";
import { sshKeygen, sshFingerprint, parseMigration, changePasswordUrl, decodePixels } from "../web/src/tools.ts";

const hasKeygen = (() => { try { execFileSync("ssh-keygen", ["-?"], { stdio: "ignore" }); return true; } catch (e) { return (e as { code?: string }).code !== "ENOENT"; } })();
function withTmp<T>(fn: (dir: string) => T): T { const d = mkdtempSync(join(tmpdir(), "safe-ssh-")); try { return fn(d); } finally { rmSync(d, { recursive: true, force: true }); } }
const b64 = (s: string) => Uint8Array.from(Buffer.from(s, "base64"));

test("sshKeygen: struttura openssh-key-v1 corretta e seme coerente con la pubblica", async () => {
  const k = await sshKeygen("michele@safe");
  assert.match(k.privateKey, /^-----BEGIN OPENSSH PRIVATE KEY-----\n([A-Za-z0-9+/=]{1,70}\n)+-----END OPENSSH PRIVATE KEY-----\n$/);
  assert.ok(k.privateKey.split("\n").slice(1, -3).every((l) => l.length === 70), "righe intere da 70");
  assert.match(k.publicKey, /^ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAI[A-Za-z0-9+/]+=* michele@safe$/);
  assert.match(k.fingerprint, /^SHA256:[A-Za-z0-9+/]{43}$/);
  const body = b64(k.privateKey.split("\n").slice(1, -2).join("")), dv = new DataView(body.buffer);
  assert.equal(Buffer.from(body.subarray(0, 15)).toString("latin1"), "openssh-key-v1\0");
  let at = 15; const str = () => { const n = dv.getUint32(at); at += 4 + n; return body.subarray(at - n, at); };
  assert.equal(Buffer.from(str()).toString(), "none"); assert.equal(Buffer.from(str()).toString(), "none"); assert.equal(str().length, 0);
  assert.equal(dv.getUint32(at), 1); at += 4;
  const blob = str(), priv = str(); assert.equal(at, body.length);
  assert.deepEqual(blob, b64(k.publicKey.split(" ")[1]));
  assert.equal(priv.length % 8, 0);
  const pv = new DataView(priv.buffer, priv.byteOffset); assert.equal(pv.getUint32(0), pv.getUint32(4), "checkint uguali");
  const pub = blob.subarray(19), seedPub = priv.subarray(8 + 4 + 11 + 4 + 32 + 4, 8 + 4 + 11 + 4 + 32 + 4 + 64);
  assert.deepEqual(seedPub.subarray(32), pub);
  assert.deepEqual(ed25519.getPublicKey(seedPub.subarray(0, 32)), pub, "il seme estratto dal PKCS#8 genera la stessa pubblica");
  const pad = priv.subarray(8 + 4 + 11 + 4 + 32 + 4 + 64 + 4 + 12); assert.deepEqual([...pad], pad.length ? [...pad].map((_, i) => i + 1) : []);
  assert.equal(await sshFingerprint(k.publicKey), k.fingerprint);
  assert.notEqual((await sshKeygen("x")).fingerprint, k.fingerprint);
});

test("sshKeygen: ssh-keygen legge la privata e da' la stessa pubblica e impronta", { skip: !hasKeygen && "ssh-keygen assente" }, async () => {
  for (const comment of ["michele@safe", "", "con spazi e àè"]) {
    const k = await sshKeygen(comment);
    withTmp((d) => {
      const f = join(d, "id_ed25519"); writeFileSync(f, k.privateKey, { mode: 0o600 });
      assert.equal(execFileSync("ssh-keygen", ["-y", "-f", f], { encoding: "utf8" }).trim().split(" ").slice(0, 2).join(" "), k.publicKey.split(" ").slice(0, 2).join(" "));
      assert.equal(execFileSync("ssh-keygen", ["-lf", f], { encoding: "utf8" }).split(" ")[1], k.fingerprint);
      writeFileSync(f + ".pub", k.publicKey + "\n");
      assert.equal(execFileSync("ssh-keygen", ["-lf", f + ".pub"], { encoding: "utf8" }).split(" ")[1], k.fingerprint);
    });
  }
});

test("sshFingerprint: rsa, ecdsa, ed25519 come ssh-keygen -l, anche con opzioni e in RFC 4716", { skip: !hasKeygen && "ssh-keygen assente" }, async () => {
  for (const [t, b] of [["rsa", "2048"], ["ecdsa", "256"], ["ecdsa", "521"], ["ed25519", ""]]) {
    const { pub, print, rfc } = withTmp((d) => {
      const f = join(d, "k");
      execFileSync("ssh-keygen", ["-q", "-t", t, ...(b ? ["-b", b] : []), "-N", "", "-C", "prova", "-f", f]);
      return { pub: readFileSync(f + ".pub", "utf8"), print: execFileSync("ssh-keygen", ["-lf", f + ".pub"], { encoding: "utf8" }).split(" ")[1], rfc: execFileSync("ssh-keygen", ["-e", "-f", f + ".pub"], { encoding: "utf8" }) };
    });
    assert.equal(await sshFingerprint(pub), print, t + b);
    assert.equal(await sshFingerprint(`from="10.0.0.0/8",no-pty ${pub}`), print, `${t} con opzioni`);
    assert.equal(await sshFingerprint(rfc), print, `${t} RFC 4716`);
  }
});

test("sshFingerprint: rifiuta cio' che non e' una chiave", async () => {
  for (const s of ["", "ciao", "ssh-ed25519", "ssh-ed25519 !!!", "ssh-rsa AAAAC3NzaC1lZDI1NTE5AAAAIOaq", "ssh-ed25519 AAAAB3NzaC1yc2EAAAADAQABAAABAQ== x"]) assert.equal(await sshFingerprint(s), null, s);
});

// ---------- Google Authenticator ----------
const varint = (n: number) => { const o: number[] = []; while (n >= 128) { o.push((n % 128) | 128); n = Math.floor(n / 128); } o.push(n); return o; };
const field = (f: number, v: number | Uint8Array | string): number[] => typeof v === "number" ? [...varint(f * 8), ...varint(v)] : ((b) => [...varint(f * 8 + 2), ...varint(b.length), ...b])(typeof v === "string" ? new TextEncoder().encode(v) : v);
const otp = (o: { secret: Uint8Array; name: string; issuer?: string; alg?: number; digits?: number; type?: number; counter?: number }) =>
  Uint8Array.from([...field(1, o.secret), ...field(2, o.name), ...(o.issuer ? field(3, o.issuer) : []), ...field(4, o.alg ?? 1), ...field(5, o.digits ?? 1), ...field(6, o.type ?? 2), ...(o.counter !== undefined ? field(7, o.counter) : [])]);
const payload = (entries: Uint8Array[], index = 0, size = 1) => Buffer.from([...entries.flatMap((e) => field(1, e)), ...field(2, 1), ...field(3, size), ...field(4, index), ...field(5, 12345)]).toString("base64");

test("parseMigration: payload costruito a mano, con hotp, sha256, 8 cifre e lotti", () => {
  const a = payload([otp({ secret: new Uint8Array([0x48, 0x65, 0x6c, 0x6c, 0x6f, 0x21, 0xde, 0xad, 0xbe, 0xef]), name: "mario@example.com", issuer: "GitHub" }), otp({ secret: new Uint8Array(20).fill(255), name: "Banca: conto", issuer: "Banca", alg: 2, digits: 2, type: 1, counter: 2 ** 40 + 7 })], 0, 2);
  const b = payload([otp({ secret: new Uint8Array([1, 2, 3, 4, 5]), name: "solo-nome", alg: 3 })], 1, 2);
  const got = parseMigration(`otpauth-migration://offline?data=${a}\n otpauth-migration://offline?data=${encodeURIComponent(b)}`);
  assert.deepEqual(got, [
    "otpauth://totp/GitHub:mario%40example.com?secret=JBSWY3DPEHPK3PXP&issuer=GitHub&algorithm=SHA1&digits=6&period=30",
    "otpauth://hotp/Banca:%20conto?secret=77777777777777777777777777777777&issuer=Banca&algorithm=SHA256&digits=8&counter=1099511627783",
    "otpauth://totp/solo-nome?secret=AEBAGBAF&algorithm=SHA512&digits=6&period=30",
  ]);
  assert.equal(new URL(got[0]).searchParams.get("secret"), "JBSWY3DPEHPK3PXP");
  assert.deepEqual(parseMigration(`otpauth-migration://offline?data=${a} otpauth-migration://offline?data=${a}`).length, 2, "i doppioni si scartano");
  // "+" e "/" del base64 lasciati nudi nell'URL (alcuni lettori di QR non li codificano)
  const plus = payload([otp({ secret: new Uint8Array([0xfb, 0xff, 0xbf]), name: "x" })]);
  assert.match(plus, /[+/]/);
  assert.deepEqual(parseMigration(`otpauth-migration://offline?data=${plus}`), parseMigration(`otpauth-migration://offline?data=${encodeURIComponent(plus)}`));
  assert.equal(parseMigration(`otpauth-migration://offline?data=${plus}`).length, 1);
});

test("parseMigration: esportazione vera di esempio e input non validi", () => {
  // esempio pubblico di Google Authenticator: segreto "Hello!" + deadbeef, Example:alice@google.com
  const real = "otpauth-migration://offline?data=CjEKCkhlbGxvId6tvu8SGEV4YW1wbGU6YWxpY2VAZ29vZ2xlLmNvbRoHRXhhbXBsZSABKAEwAhABGAEgAA%3D%3D";
  assert.deepEqual(parseMigration(real), ["otpauth://totp/Example:alice%40google.com?secret=JBSWY3DPEHPK3PXP&issuer=Example&algorithm=SHA1&digits=6&period=30"]);
  for (const s of ["", "otpauth://totp/x?secret=AAAA", "otpauth-migration://offline?data=", "otpauth-migration://offline?data=%%%", "otpauth-migration://offline?data=////"]) assert.deepEqual(parseMigration(s), [], s);
});

// ---------- siti ----------
test("changePasswordUrl", () => {
  const ok: [string, string][] = [["https://accounts.google.com/signin?x=1", "https://accounts.google.com/.well-known/change-password"], ["github.com", "https://github.com/.well-known/change-password"], ["http://www.example.it/login", "https://www.example.it/.well-known/change-password"], [" nas.local:5001/ ", "https://nas.local:5001/.well-known/change-password"], ["localhost:8080", "https://localhost:8080/.well-known/change-password"], ["HTTPS://Example.COM", "https://example.com/.well-known/change-password"]];
  for (const [i, o] of ok) assert.equal(changePasswordUrl(i), o, i);
  for (const s of ["", "   ", "javascript:alert(1)", "ftp://example.com", "mailto:a@b.c", "file:///etc/passwd", "solo parole", "nomesenzapunto", "https://"]) assert.equal(changePasswordUrl(s), null, s);
});

// ---------- QR ----------
function raster(text: string, scale = 4, border = 4) {
  const q = encode(text, { border: 0 }), n = q.size, w = (n + border * 2) * scale, px = new Uint8ClampedArray(w * w * 4).fill(255);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.data[y][x]) for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) { const i = (((y + border) * scale + dy) * w + (x + border) * scale + dx) * 4; px[i] = px[i + 1] = px[i + 2] = 0; }
  return { px, w };
}
test("decodePixels legge un QR generato, anche invertito; null su un'immagine vuota", async () => {
  const text = "otpauth-migration://offline?data=CjEKCkhlbGxvId6tvu8SGEV4YW1wbGU6YWxpY2VAZ29vZ2xlLmNvbRoHRXhhbXBsZSABKAEwAhABGAEgAA%3D%3D";
  const { px, w } = raster(text);
  assert.equal(await decodePixels(px, w, w), text);
  const inv = px.map((v, i) => (i % 4 === 3 ? v : 255 - v));
  assert.equal(await decodePixels(inv, w, w), text);
  assert.equal(await decodePixels(new Uint8ClampedArray(100 * 100 * 4).fill(255), 100, 100), null);
});

test("decodeQr e resizeIcon richiedono createImageBitmap e canvas", { skip: typeof createImageBitmap === "undefined" && "solo nel browser" }, () => {});
