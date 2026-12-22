// Segreti lato server: impronte, TOTP, limiti ai tentativi.
import crypto from "node:crypto";
import type { Store } from "./db.ts";

export const token = () => crypto.randomBytes(32).toString("base64url");
export const sha = (s: string) => crypto.createHash("sha512").update(s).digest("base64url");
/** Impronta con la chiave del server. Le chiavi di accesso hanno gia' 256 bit casuali dentro: non serve un hash lento. */
export const keyed = (key: Buffer, purpose: string, s: string) => crypto.createHmac("sha512", key).update(`${purpose}|${s}`).digest("base64url");
export function same(a: string, b: string): boolean {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
export function encrypt(key: Buffer, ctx: string, s: string): string {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv("aes-256-gcm", key, iv).setAAD(Buffer.from(ctx));
  return Buffer.concat([iv, c.update(s, "utf8"), c.final(), c.getAuthTag()]).toString("base64url");
}
export function decrypt(key: Buffer, ctx: string, s: string): string {
  const b = Buffer.from(s, "base64url");
  const d = crypto.createDecipheriv("aes-256-gcm", key, b.subarray(0, 12), { authTagLength: 16 }).setAAD(Buffer.from(ctx)).setAuthTag(b.subarray(-16));
  return Buffer.concat([d.update(b.subarray(12, -16)), d.final()]).toString("utf8");
}

// ---------- TOTP (RFC 6238: SHA-1, 6 cifre, 30 s, quello che leggono tutte le app) ----------
const ALFA = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export function newTotp(): string {
  let s = "", v = 0, bits = 0;
  for (const b of crypto.randomBytes(20)) { v = (v << 8) | b; bits += 8; while (bits >= 5) { s += ALFA[(v >>> (bits - 5)) & 31]; bits -= 5; } v &= (1 << bits) - 1; }
  return s;
}
export function hotp(secret: string, counter: number): string {
  const out: number[] = [];
  let v = 0, bits = 0;
  for (const c of secret) { v = (v << 5) | ALFA.indexOf(c); bits += 5; if (bits >= 8) { out.push((v >>> (bits - 8)) & 255); bits -= 8; } v &= (1 << bits) - 1; }
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac("sha1", Buffer.from(out)).update(msg).digest(), o = h[19] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, "0");
}
/** Il passo usato (da salvare: ogni codice vale una volta sola), oppure null. */
export function checkTotp(secret: string, code: string, last: number, now = Date.now()): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const t = Math.floor(now / 30000);
  for (const s of [t - 1, t, t + 1]) if (s > last && same(hotp(secret, s), code)) return s;
  return null;
}

// ---------- limiti ----------
/** Dopo `free` errori si aspetta: 15 s, poi il doppio a ogni errore, fino a un'ora. Vale anche dopo un riavvio. */
export class Limits {
  store: Store; max: number; private next = 0;
  constructor(store: Store, max = 20000) { this.store = store; this.max = max; }
  /** Una volta al minuto, non a ogni errore: con tanti indirizzi diversi rileggere l'elenco ogni volta rallenterebbe tutti.
   *  Oltre `max` cadono i piu' vecchi fra quelli della rete, mai quelli di una persona (secondo fattore, conferma). */
  private sweep(now: number) {
    if (now < this.next) return; this.next = now + 60e3;
    this.store.run("DELETE FROM limits WHERE at < ?", now - 24 * 3600e3);
    this.store.run("DELETE FROM limits WHERE key IN (SELECT key FROM limits WHERE key NOT LIKE '2fa|%' AND key NOT LIKE 'conferma|%' ORDER BY at DESC LIMIT -1 OFFSET ?)", this.max);
  }
  wait(...keys: string[]): number {
    let w = 0;
    for (const k of keys) w = Math.max(w, Number(this.store.get("SELECT until FROM limits WHERE key = ?", k)?.until ?? 0) - Date.now());
    return Math.ceil(Math.max(0, w) / 1000);
  }
  fail(key: string, free = 5) {
    const now = Date.now();
    this.sweep(now);
    const n = Number(this.store.get("SELECT fails FROM limits WHERE key = ?", key)?.fails ?? 0) + 1;
    const until = n >= free ? now + Math.min(3600e3, 15e3 * 2 ** (n - free)) : 0;
    this.store.run("INSERT INTO limits VALUES (?, ?, ?, ?) ON CONFLICT (key) DO UPDATE SET fails = excluded.fails, until = excluded.until, at = excluded.at", key, n, until, now);
  }
  clear(...keys: string[]) { for (const k of keys) this.store.run("DELETE FROM limits WHERE key = ?", k); }
}
