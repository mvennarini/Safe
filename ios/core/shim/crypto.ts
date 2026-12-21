// node:crypto per JavaScriptCore: solo quello che usa il server, fatto da CryptoKit e SecRandom in Swift.
import { Buffer } from "buffer";
declare const N: any;
type Data = string | Uint8Array;
const b64 = (d: Data) => (typeof d === "string" ? Buffer.from(d, "utf8") : Buffer.from(d)).toString("base64");
const out = (b: Buffer, enc?: string) => (enc ? b.toString(enc as BufferEncoding) : b);
const from = (s: string) => Buffer.from(s, "base64");
class Digest {
  private parts: Buffer[] = [];
  constructor(private alg: string, private key?: Buffer) { if (!["sha1", "sha256", "sha512"].includes(alg)) throw new Error("hash non supportato: " + alg); }
  update(d: Data, enc?: string) { this.parts.push(typeof d === "string" ? Buffer.from(d, (enc as BufferEncoding) ?? "utf8") : Buffer.from(d)); return this; }
  digest(enc?: string) { const data = Buffer.concat(this.parts).toString("base64"); return out(from(this.key ? N.hmac(this.alg, this.key.toString("base64"), data) : N.digest(this.alg, data)), enc); }
}
class Gcm {
  private aad = Buffer.alloc(0); private parts: Buffer[] = []; private tag = Buffer.alloc(0);
  constructor(private seal: boolean, private key: Buffer, private iv: Buffer) { if (key.length !== 32 || iv.length !== 12) throw new Error("aes-256-gcm: chiave o iv non validi"); }
  setAAD(a: Uint8Array) { this.aad = Buffer.from(a); return this; }
  setAuthTag(t: Uint8Array) { this.tag = Buffer.from(t); return this; }
  getAuthTag() { return this.tag; }
  update(d: Data, enc?: string) { this.parts.push(typeof d === "string" ? Buffer.from(d, (enc as BufferEncoding) ?? "utf8") : Buffer.from(d)); return Buffer.alloc(0); }
  final() {
    const data = Buffer.concat(this.parts);
    if (this.seal) { const r = from(N.gcmSeal(this.key.toString("base64"), this.iv.toString("base64"), this.aad.toString("base64"), data.toString("base64"))); this.tag = r.subarray(r.length - 16); return r.subarray(0, r.length - 16); }
    const r = N.gcmOpen(this.key.toString("base64"), this.iv.toString("base64"), this.aad.toString("base64"), Buffer.concat([data, this.tag]).toString("base64"));
    if (r === null || r === undefined) throw new Error("Unsupported state or unable to authenticate data");
    return from(r);
  }
}
export const randomBytes = (n: number) => from(N.random(n));
export const randomUUID = (): string => N.uuid();
export const createHash = (alg: string) => new Digest(alg);
export const createHmac = (alg: string, key: Data) => new Digest(alg, typeof key === "string" ? Buffer.from(key, "utf8") : Buffer.from(key));
export const createCipheriv = (_alg: string, key: Uint8Array, iv: Uint8Array) => new Gcm(true, Buffer.from(key), Buffer.from(iv));
export const createDecipheriv = (_alg: string, key: Uint8Array, iv: Uint8Array) => new Gcm(false, Buffer.from(key), Buffer.from(iv));
export function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) throw new RangeError("Input buffers must have the same byte length");
  let d = 0; for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i]; return d === 0;
}
export default { randomBytes, randomUUID, createHash, createHmac, createCipheriv, createDecipheriv, timingSafeEqual };
