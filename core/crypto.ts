// Nucleo crittografico di Safe. Gira nel browser (e in Node per i test): il server non lo usa mai per decifrare.
//
// Livello scelto: CNSA 2.0 (AES-256, SHA-512, ML-KEM-1024, ML-DSA-87), sempre in coppia con P-384.
// Chi attacca deve rompere sia la matematica classica sia quella post-quantistica. Il formato e' descritto in
// docs/crittografia.md: ogni modifica qui cambia VERSIONE, mai il significato di una versione esistente.
import { ml_kem1024 } from "@noble/post-quantum/ml-kem.js";
import { ml_dsa87 } from "@noble/post-quantum/ml-dsa.js";

export type Bytes = Uint8Array<ArrayBuffer>;
const VERSIONE = 1;
const subtle = globalThis.crypto.subtle;
const enc = new TextEncoder();
const dec = new TextDecoder("utf-8", { fatal: true });

export class CryptoError extends Error {}

// ---------- utilita' ----------
export const random = (n: number): Bytes => crypto.getRandomValues(new Uint8Array(n));
export const utf8 = (s: string): Bytes => new Uint8Array(enc.encode(s));
export const text = (b: Uint8Array): string => dec.decode(b);

export function concat(...parts: Uint8Array[]): Bytes {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
/** Concatena con la lunghezza davanti a ogni pezzo: due elenchi diversi non danno mai gli stessi byte. */
export function frame(...parts: Uint8Array[]): Bytes {
  return concat(...parts.flatMap((p) => { const n = new Uint8Array(4); new DataView(n.buffer).setUint32(0, p.length); return [n, p]; }));
}
export function b64(b: Uint8Array): string {
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export function unb64(s: string): Bytes {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) throw new CryptoError("base64url");
  if (s.length % 4 === 1) throw new CryptoError("base64url"); // lunghezza impossibile: atob darebbe un errore suo
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
export function equal(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}
export const sha512 = async (b: Bytes): Promise<Bytes> => new Uint8Array(await subtle.digest("SHA-512", b));

async function hkdf(ikm: Bytes, salt: Bytes, info: string, length: number): Promise<Bytes> {
  const k = await subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await subtle.deriveBits({ name: "HKDF", hash: "SHA-512", salt, info: utf8(info) }, k, length * 8));
}

// ---------- cifratura simmetrica ----------
// Ogni messaggio ha una chiave AES-256 sua, ricavata da un sale casuale di 32 byte: cosi' un nonce non si ripete mai
// con la stessa chiave. "commit" lega il messaggio a una sola chiave (AES-GCM da solo non lo garantisce).
// Il contesto (tipo, cassaforte, voce) e' autenticato: il server non puo' scambiare due blocchi fra loro.
// Formato: versione(1) | sale(32) | commit(32) | testo cifrato e tag.
async function messageKey(key: Bytes, salt: Bytes, context: string) {
  if (key.length !== 32) throw new CryptoError("chiave");
  const k = await hkdf(key, salt, `safe/v1/aead|${context}`, 76);
  return { aes: k.slice(0, 32), iv: k.slice(32, 44), commit: k.slice(44, 76) };
}
export async function seal(key: Bytes, context: string, plain: Bytes): Promise<Bytes> {
  const salt = random(32);
  const m = await messageKey(key, salt, context);
  const aes = await subtle.importKey("raw", m.aes, "AES-GCM", false, ["encrypt"]);
  const ct = new Uint8Array(await subtle.encrypt({ name: "AES-GCM", iv: m.iv, additionalData: utf8(context) }, aes, pad(plain)));
  return concat(new Uint8Array([VERSIONE]), salt, m.commit, ct);
}
export async function open(key: Bytes, context: string, box: Bytes): Promise<Bytes> {
  if (box.length < 81 || box[0] !== VERSIONE) throw new CryptoError("formato");
  const m = await messageKey(key, box.slice(1, 33), context);
  if (!equal(m.commit, box.slice(33, 65))) throw new CryptoError("chiave sbagliata");
  const aes = await subtle.importKey("raw", m.aes, "AES-GCM", false, ["decrypt"]);
  try {
    return unpad(new Uint8Array(await subtle.decrypt({ name: "AES-GCM", iv: m.iv, additionalData: utf8(context) }, aes, box.slice(65))));
  } catch { throw new CryptoError("dati alterati"); }
}
/** Riempimento a blocchi da 256 byte: dalla dimensione non si capisce quanto e' lunga una password. */
function pad(p: Bytes): Bytes {
  const out = new Uint8Array(Math.ceil((p.length + 4) / 256) * 256);
  new DataView(out.buffer).setUint32(0, p.length);
  out.set(p, 4);
  return out;
}
function unpad(p: Bytes): Bytes {
  const n = new DataView(p.buffer, p.byteOffset).getUint32(0);
  if (n > p.length - 4) throw new CryptoError("riempimento");
  return p.slice(4, 4 + n);
}
export const sealJson = async (key: Bytes, ctx: string, v: unknown) => b64(await seal(key, ctx, utf8(JSON.stringify(v))));
export const openJson = async <T>(key: Bytes, ctx: string, s: string): Promise<T> => JSON.parse(text(await open(key, ctx, unb64(s)))) as T;

// ---------- password principale e chiave segreta ----------
export interface Kdf { m: number; t: number; p: number }
/** 128 MiB, 4 passate. Il minimo accettato impedisce a un server manomesso di chiedere parametri deboli. */
export const KDF: Kdf = { m: 131072, t: 4, p: 1 };
const KDF_MIN: Kdf = { m: 65536, t: 3, p: 1 };
export type Argon = (password: Bytes, salt: Bytes, kdf: Kdf) => Promise<Bytes>;

export async function passwordKeys(argon: Argon, password: string, secretKey: Bytes, salt: Bytes, kdf: Kdf) {
  if (!(kdf.m >= KDF_MIN.m && kdf.t >= KDF_MIN.t && kdf.p >= KDF_MIN.p) || kdf.m > 1048576 || kdf.t > 20 || kdf.p > 4 || salt.length !== 32) throw new CryptoError("parametri deboli");
  if (secretKey.length !== 32) throw new CryptoError("chiave segreta");
  const stretched = await argon(utf8(password.normalize("NFKC")), salt, kdf);
  const root = await hkdf(concat(stretched, secretKey), salt, "safe/v1/root", 64);
  return { auth: await hkdf(root, salt, "safe/v1/auth", 32), wrap: await hkdf(root, salt, "safe/v1/wrap", 32) };
}
/** Chiavi da un segreto gia' casuale (kit di recupero, uscita PRF di una passkey): niente Argon2, non serve. */
export async function secretKeys(secret: Bytes, purpose: "kit" | "passkey") {
  if (secret.length < 32) throw new CryptoError("segreto corto");
  const salt = utf8(`safe/v1/${purpose}`);
  return { auth: await hkdf(secret, salt, "auth", 32), wrap: await hkdf(secret, salt, "wrap", 32) };
}

/** Il seme X25519 per cui l'estensione di riempimento (iPhone, iPad, Mac) chiude cio' che nasce li' e non puo' ancora entrare nel caveau. */
export const mailSeed = (account: Bytes) => hkdf(account, utf8("safe/v1/arrivi"), "seme", 32);

// Chiave segreta e kit in lettere e cifre che non si confondono (Crockford), a gruppi, con controllo finale.
const ALFA = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export async function toCode(b: Bytes): Promise<string> {
  const all = concat(b, (await sha512(b)).slice(0, 3)); // 35 byte = 56 caratteri
  let bits = 0, v = 0, s = "";
  for (const x of all) { v = (v << 8) | x; bits += 8; while (bits >= 5) { s += ALFA[(v >>> (bits - 5)) & 31]; bits -= 5; } v &= (1 << bits) - 1; }
  return s.match(/.{1,7}/g)!.join("-");
}
export async function fromCode(code: string): Promise<Bytes> {
  const s = code.toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  if (s.length !== 56) throw new CryptoError("codice incompleto");
  const out: number[] = [];
  let bits = 0, v = 0;
  for (const c of s) {
    const i = ALFA.indexOf(c);
    if (i < 0) throw new CryptoError("codice");
    v = (v << 5) | i; bits += 5;
    if (bits >= 8) { out.push((v >>> (bits - 8)) & 255); bits -= 8; }
    v &= (1 << bits) - 1;
  }
  const b = new Uint8Array(out.slice(0, 32));
  if (!equal((await sha512(b)).slice(0, 3), new Uint8Array(out.slice(32)))) throw new CryptoError("codice sbagliato");
  return b;
}

// ---------- identita': cifratura e firma ibride ----------
/** Parte pubblica: ECDH P-384, ML-KEM-1024, ECDSA P-384, ML-DSA-87 (base64url). */
export interface PublicId { ecdh: string; kem: string; ecdsa: string; dsa: string }
interface PrivateId { ecdh: string; kem: string; ecdsa: string; dsa: string; pub: PublicId }
export interface Identity { pub: PublicId; ecdh: CryptoKey; kem: Uint8Array; ecdsa: CryptoKey; dsa: Uint8Array; stored: string }

const P384 = { name: "ECDH", namedCurve: "P-384" } as const;
const S384 = { name: "ECDSA", namedCurve: "P-384" } as const;
const HASH = { name: "ECDSA", hash: "SHA-384" } as const;

export async function newIdentity(): Promise<Identity> {
  const dh = await subtle.generateKey(P384, true, ["deriveBits"]);
  const sg = await subtle.generateKey(S384, true, ["sign", "verify"]);
  const kem = random(64), dsa = random(32);
  const raw = async (k: CryptoKey) => b64(new Uint8Array(await subtle.exportKey("raw", k)));
  const p8 = async (k: CryptoKey) => b64(new Uint8Array(await subtle.exportKey("pkcs8", k)));
  const pub = { ecdh: await raw(dh.publicKey), kem: b64(ml_kem1024.keygen(kem).publicKey), ecdsa: await raw(sg.publicKey), dsa: b64(ml_dsa87.keygen(dsa).publicKey) };
  return loadIdentity(JSON.stringify({ ecdh: await p8(dh.privateKey), kem: b64(kem), ecdsa: await p8(sg.privateKey), dsa: b64(dsa), pub } satisfies PrivateId));
}
/** Ricostruisce l'identita' dal suo testo privato (sempre conservato cifrato). */
export async function loadIdentity(stored: string): Promise<Identity> {
  const p = JSON.parse(stored) as PrivateId;
  const kem = ml_kem1024.keygen(unb64(p.kem)), dsa = ml_dsa87.keygen(unb64(p.dsa));
  if (b64(kem.publicKey) !== p.pub.kem || b64(dsa.publicKey) !== p.pub.dsa) throw new CryptoError("identita'");
  return {
    pub: p.pub, stored, kem: kem.secretKey, dsa: dsa.secretKey,
    ecdh: await subtle.importKey("pkcs8", unb64(p.ecdh), P384, false, ["deriveBits"]),
    ecdsa: await subtle.importKey("pkcs8", unb64(p.ecdsa), S384, false, ["sign"]),
  };
}
const idBytes = (p: PublicId) => frame(unb64(p.ecdh), unb64(p.kem), unb64(p.ecdsa), unb64(p.dsa));
/** Impronta di un'identita': 30 cifre da confrontare a voce o nell'invito. */
export async function fingerprint(p: PublicId): Promise<string> {
  const h = await sha512(concat(utf8("safe/v1/impronta"), idBytes(p)));
  const v = new DataView(h.buffer);
  return Array.from({ length: 6 }, (_, i) => String(Number(v.getBigUint64(i * 8) % 100000n)).padStart(5, "0")).join(" ");
}
/** Impronta intera (512 bit), per i controlli automatici. */
export const idHash = async (p: PublicId) => b64(await sha512(concat(utf8("safe/v1/id"), idBytes(p))));

async function hybridKey(ssKem: Uint8Array, ssDh: Uint8Array, kemCt: Uint8Array, eph: Uint8Array, to: PublicId) {
  // dentro la derivazione entra tutto lo scambio: cambiare un pezzo cambia la chiave
  const transcript = await sha512(frame(kemCt, eph, unb64(to.kem), unb64(to.ecdh)));
  return hkdf(frame(ssKem, ssDh), transcript, "safe/v1/ibrido", 32);
}
/** Chiude dei byte per una persona. Formato: versione | punto effimero P-384 (97) | ML-KEM (1568) | blocco AES. */
export async function sealTo(to: PublicId, context: string, plain: Bytes): Promise<string> {
  const eph = await subtle.generateKey(P384, false, ["deriveBits"]);
  const ephPub = new Uint8Array(await subtle.exportKey("raw", eph.publicKey));
  const theirs = await subtle.importKey("raw", unb64(to.ecdh), P384, false, []);
  const ssDh = new Uint8Array(await subtle.deriveBits({ name: "ECDH", public: theirs }, eph.privateKey, 384));
  const k = ml_kem1024.encapsulate(unb64(to.kem));
  const key = await hybridKey(k.sharedSecret, ssDh, k.cipherText, ephPub, to);
  return b64(concat(new Uint8Array([VERSIONE]), ephPub, k.cipherText, await seal(key, context, plain)));
}
export async function openFrom(me: Identity, context: string, box: string): Promise<Bytes> {
  const b = unb64(box);
  if (b.length < 1 + 97 + 1568 + 81 || b[0] !== VERSIONE) throw new CryptoError("formato");
  const ephPub = b.slice(1, 98), ct = b.slice(98, 1666);
  const theirs = await subtle.importKey("raw", ephPub, P384, false, []);
  const ssDh = new Uint8Array(await subtle.deriveBits({ name: "ECDH", public: theirs }, me.ecdh, 384));
  return open(await hybridKey(ml_kem1024.decapsulate(ct, me.kem), ssDh, ct, ephPub, me.pub), context, b.slice(1666));
}
/** Firma doppia: ECDSA P-384 (96 byte) e ML-DSA-87. Devono valere entrambe. */
export async function sign(me: Identity, context: string, msg: Bytes): Promise<string> {
  const m = frame(utf8(`safe/v1/firma|${context}`), msg);
  return b64(concat(new Uint8Array(await subtle.sign(HASH, me.ecdsa, m)), ml_dsa87.sign(m, me.dsa)));
}
export async function verify(who: PublicId, context: string, msg: Bytes, sig: string): Promise<boolean> {
  try {
    const s = unb64(sig), m = frame(utf8(`safe/v1/firma|${context}`), msg);
    const pub = await subtle.importKey("raw", unb64(who.ecdsa), S384, false, ["verify"]);
    const classic = await subtle.verify(HASH, pub, s.slice(0, 96), m);
    const quantum = ml_dsa87.verify(s.slice(96), m, unb64(who.dsa));
    return classic && quantum;
  } catch { return false; }
}

// ---------- chiavi delle casseforti ----------
// La chiave viaggia chiusa per ogni membro. Che sia quella giusta lo dice il registro firmato (core/roster.ts), che ne
// porta l'impronta: il server non puo' metterne una sua, ne' rimettere in giro una vecchia.
const grantCtx = (vault: string, version: number, to: string) => `cassaforte|${vault}|${version}|${to}`;
export const grantKey = (vault: string, version: number, toId: string, to: PublicId, key: Bytes): Promise<string> => sealTo(to, grantCtx(vault, version, toId), key);
export const keyTag = async (vault: string, key: Bytes) => b64(await sha512(frame(utf8("safe/v1/chiave"), utf8(vault), key)));
export async function openGrant(me: Identity, vault: string, version: number, myId: string, box: string, tag: string): Promise<Bytes> {
  const key = await openFrom(me, grantCtx(vault, version, myId), box);
  if (key.length !== 32 || (await keyTag(vault, key)) !== tag) throw new CryptoError("chiave non registrata");
  return key;
}

// ---------- link per chi non ha Safe ----------
// K (256 bit casuali) sta solo nel frammento dell'indirizzo. Con una password P = Argon2id(password, sale) entra anche lei.
// Dallo stesso materiale escono due chiavi indipendenti: quella del contenuto e il "cancello", la prova che il server
// controlla prima di consegnare o contare un'apertura. Il cancello dipende anche da K: il server, che K non l'ha mai vista,
// non puo' provare password a ripetizione per conto suo, ne' ricavare il contenuto.
export async function linkKeys(argon: Argon | null, link: Bytes, password: string | null, salt?: Bytes, kdf?: Kdf) {
  if (link.length !== 32) throw new CryptoError("chiave del link");
  let ikm = link;
  if (password !== null) {
    if (!argon || !salt || !kdf || salt.length !== 32 || !(kdf.m >= KDF_MIN.m && kdf.t >= KDF_MIN.t && kdf.p >= KDF_MIN.p) || kdf.m > 1048576 || kdf.t > 20 || kdf.p > 4) throw new CryptoError("parametri deboli");
    ikm = concat(link, await argon(utf8(password.normalize("NFKC")), salt, kdf));
  }
  const s = utf8(`safe/v1/link|${password === null ? "aperto" : "password"}`);
  return { gate: await hkdf(ikm, s, "cancello", 32), content: await hkdf(ikm, s, "contenuto", 32) };
}
