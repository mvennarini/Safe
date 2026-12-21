// Quello che JavaScriptCore non ha e il server di Safe usa: URL, Buffer, timer, process. I timer li tiene Swift.
import "core-js/actual/url";
import "core-js/actual/url-search-params";
import { Buffer } from "buffer";
declare const N: any;
const g = globalThis as any;
g.Buffer = Buffer;
// il Buffer per browser non conosce base64url, che il server usa per tutto
{
  const B: any = Buffer, toStr = B.prototype.toString, from = B.from, len = B.byteLength, isEnc = B.isEncoding;
  const fix = (v: unknown, enc: unknown): [unknown, unknown] => (enc === "base64url" && typeof v === "string" ? [v.replace(/-/g, "+").replace(/_/g, "/"), "base64"] : [v, enc]);
  B.prototype.toString = function (enc?: string, s?: number, e?: number) { return enc === "base64url" ? toStr.call(this, "base64", s, e).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") : toStr.call(this, enc, s, e); };
  B.from = function (v: unknown, enc?: unknown, n?: unknown) { const [a, b] = fix(v, enc); return from.call(B, a, b, n); };
  B.byteLength = function (v: unknown, enc?: unknown) { const [a, b] = fix(v, enc); return len.call(B, a, b); };
  B.isEncoding = (e: string) => e === "base64url" || isEnc(e);
}
// SAFE_ENV lo mette l'app prima del nucleo (per ora solo SAFE_LANG); senza, l'ambiente resta vuoto
g.process = { env: { ...(g.SAFE_ENV ?? {}) }, platform: "ios", versions: {}, nextTick: (f: () => void) => Promise.resolve().then(f) };
const timers = new Map<number, () => void>(); let next = 1;
const make = (f: () => void, ms: number, repeat: boolean) => {
  const id = next++; timers.set(id, f); N.timer(id, Math.max(0, Number(ms) || 0), repeat);
  return { id, unref() { return this; }, ref() { return this; }, hasRef: () => false, [Symbol.toPrimitive]: () => id };
};
g.setTimeout = (f: () => void, ms?: number, ...a: unknown[]) => make(() => { timers.delete(t.id); f(...(a as [])); }, ms ?? 0, false) as any;
const t = { id: 0 }; // solo per il tipo qui sopra
g.setInterval = (f: () => void, ms?: number) => make(f, ms ?? 0, true);
const clear = (x: any) => { const id = typeof x === "object" && x ? x.id : x; if (timers.delete(id)) N.timerStop(id); };
g.clearTimeout = clear; g.clearInterval = clear;
g.setImmediate = (f: () => void) => g.setTimeout(f, 0);
g.queueMicrotask ??= (f: () => void) => Promise.resolve().then(f);
g.__fire = (id: number) => { const f = timers.get(id); if (f) try { f(); } catch (e) { console.error("Timer:", e instanceof Error ? e.stack : e); } };
g.TextEncoder ??= class { encode(s: string) { return new Uint8Array(Buffer.from(s, "utf8")); } };
g.TextDecoder ??= class { decode(b?: Uint8Array) { return b ? Buffer.from(b).toString("utf8") : ""; } };
