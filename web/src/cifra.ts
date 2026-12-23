// Cifrare un file o un testo con il formato aperto age (https://age-encryption.org/v1), libreria "age-encryption" dell'autore di age.
// La chiave e' una passphrase casuale di 160 bit: niente chiavi pubbliche, quindi niente che un computer quantistico possa ricavare.
// Qui non c'e' interfaccia ne' rete: gira nel worker (cifra.worker.ts) e nelle prove con Node. Prove: test/cifra.test.ts.
import { armor, Decrypter, Encrypter } from "age-encryption";

/** 32 segni, senza l, o, 0 e 1 che si confondono: ognuno vale 5 bit esatti. */
const ABC = "abcdefghijkmnpqrstuvwxyz23456789";
const pick = (n: number) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => ABC[b & 31]).join("");
/** Otto gruppi da quattro: 160 bit. I trattini fanno parte della chiave. */
export const newKey = () => Array.from({ length: 8 }, () => pick(4)).join("-");
/** Il nome del file cifrato non dice niente di quello che c'e' dentro. */
export const newName = () => `safe-${pick(8)}.age`;

/** La chiave e' gia' casuale: scrypt serve al formato, non a rinforzarla. 2^16 occupa 64 MB e va bene anche sul telefono. */
const WORK = 16, WORK_MAX = 18;
const MAGIC = "age-encryption.org/v1\n", BEGIN = "-----BEGIN AGE ENCRYPTED FILE-----", HEAD_MAX = 64 * 1024, ARMOR_MAX = 32 * 1048576;
export type Why = "chiave" | "rovinato" | "formato" | "pesante" | "pubblica" | "lettura";
export class SealError extends Error { why: Why; constructor(why: Why) { super(why); this.why = why; } }

export const isArmored = (s: string) => s.trimStart().startsWith(BEGIN);
/** Il file o il testo e' gia' cifrato con age? */
export async function isSealed(b: Blob) { const s = await b.slice(0, 256).text(); return s.startsWith(MAGIC) || isArmored(s); }

/** Dall'armatura ai byte; un file che e' gia' in byte resta com'e'. */
async function raw(b: Blob): Promise<Blob> {
  if (!isArmored(await b.slice(0, 256).text())) return b;
  if (b.size > ARMOR_MAX) throw new SealError("pesante");
  try { return new Blob([armor.decode(await b.text()) as Uint8Array<ArrayBuffer>]); } catch { throw new SealError("rovinato"); }
}
/** L'impronta dell'intestazione, che ha dentro un sale casuale: riconosce il file anche se cambia nome, e non dice niente della chiave. */
async function header(b: Blob): Promise<{ id: string }> {
  const s = new TextDecoder("latin1").decode(await b.slice(0, HEAD_MAX).arrayBuffer());
  if (!s.startsWith(MAGIC)) throw new SealError("formato");
  const at = s.indexOf("\n--- "), end = at < 0 ? -1 : s.indexOf("\n", at + 1); if (end < 0) throw new SealError("rovinato");
  const work = /^age-encryption\.org\/v1\n-> scrypt \S+ (\d{1,3})\n/.exec(s); if (!work) throw new SealError("pubblica");
  // un file preparato apposta potrebbe chiedere gigabyte di memoria solo per provare la chiave
  if (Number(work[1]) > WORK_MAX) throw new SealError("pesante");
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", await b.slice(0, end + 1).arrayBuffer()));
  return { id: [...h].map((x) => x.toString(16).padStart(2, "0")).join("") };
}
export const sealId = async (b: Blob) => (await header(await raw(b))).id;

const count = (f?: (n: number) => void) => { let n = 0; return new TransformStream<Uint8Array, Uint8Array>({ transform(c, to) { n += c.length; f?.(n); to.enqueue(c); } }); };
/** Un errore a meta' fa fallire tutto: chi chiama riceve il risultato intero o niente. */
const whole = (s: ReadableStream<Uint8Array>) => new Response(s as ReadableStream<Uint8Array<ArrayBuffer>>).blob();

export interface Sealed { blob: Blob; id: string; text?: string }
/** Cifra, poi riapre il risultato e lo confronta byte per byte con l'originale: chi cancella l'originale deve poterci contare. */
export async function seal(b: Blob, key: string, asText = false, step?: (part: number) => void): Promise<Sealed> {
  const e = new Encrypter(), total = Math.max(1, b.size * 2); e.setPassphrase(key); e.setScryptWorkFactor(WORK);
  let blob: Blob;
  try { blob = await whole(await e.encrypt(b.stream().pipeThrough(count((n) => step?.(n / total))))); } catch { throw new SealError("lettura"); }
  const d = new Decrypter(); d.addPassphrase(key);
  const back = (await d.decrypt(blob.stream())).pipeThrough(count((n) => step?.((b.size + n) / total)));
  if (!(await equal(back, b.stream()))) throw new SealError("lettura"); // l'originale e' cambiato mentre lo si leggeva
  return { blob, id: (await header(blob)).id, ...(asText ? { text: armor.encode(new Uint8Array(await blob.arrayBuffer())) } : {}) };
}
async function equal(a: ReadableStream<Uint8Array>, b: ReadableStream<Uint8Array>) {
  const x = a.getReader(), y = b.getReader(); let p: Uint8Array = new Uint8Array(), q: Uint8Array = new Uint8Array(), endP = false, endQ = false;
  for (;;) {
    while (!p.length && !endP) { const r = await x.read(); if (r.done) endP = true; else p = r.value; }
    while (!q.length && !endQ) { const r = await y.read(); if (r.done) endQ = true; else q = r.value; }
    if (!p.length || !q.length) return !p.length && !q.length;
    const n = Math.min(p.length, q.length); for (let i = 0; i < n; i++) if (p[i] !== q[i]) return false;
    p = p.subarray(n); q = q.subarray(n);
  }
}
/** Prova le chiavi una per una (in una cassaforte condivisa un'altra voce puo' dire di aprire lo stesso file). */
export async function unseal(b: Blob, keys: string[], step?: (part: number) => void): Promise<{ blob: Blob; used: number }> {
  const r = await raw(b); await header(r);
  for (let i = 0; i < keys.length; i++) {
    const d = new Decrypter(); d.addPassphrase(keys[i]!);
    let out: ReadableStream<Uint8Array>;
    try { out = await d.decrypt(r.stream()); } catch (e) { if (/no identity matched/.test(String(e))) continue; throw new SealError("rovinato"); }
    try { return { blob: await whole(out.pipeThrough(count((n) => step?.(n / Math.max(1, r.size))))), used: i }; } catch { throw new SealError("rovinato"); }
  }
  throw new SealError("chiave");
}
