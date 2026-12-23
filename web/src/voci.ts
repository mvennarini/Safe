// Confrontare e rimettere in forma le voci: funzioni pure, provate in test/voci.test.ts.
import { host } from "./nomi.ts";
import type { Item, Seal } from "./types.ts";

/** La chiave di un file cifrato (cifra.ts) com'e' scritta in una voce, forse da un'altra persona: tutto a posto o niente. */
export function fitSeal(x: any): Seal | undefined {
  const s = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : ""), n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0);
  if (!x || typeof x !== "object" || typeof x.id !== "string" || !/^[0-9a-f]{64}$/.test(x.id) || typeof x.key !== "string" || !x.key || x.key.length > 200 || (x.kind !== "file" && x.kind !== "text")) return undefined;
  return { id: x.id, key: x.key, kind: x.kind, name: s(x.name, 255), file: s(x.file, 255), size: n(x.size), at: n(x.at) };
}
/** Tutto cio' che si perderebbe buttando una voce: date, cartella, etichette e icona no. */
const PARTS = ["notes", "totp", "fields", "extra", "card", "wifi", "passkeys", "files", "seal", "expires"] as const;
const full = (x: unknown): unknown => (Array.isArray(x) ? (x.length ? x.map(full) : undefined) : x && typeof x === "object" ? (() => { const l = Object.entries(x).map(([k, v]) => [k, full(v)]).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a! < b! ? -1 : 1)); return l.length ? l : undefined; })() : x === "" || x === null ? undefined : x);
const part = (d: Item, k: (typeof PARTS)[number]) => JSON.stringify(full(d[k]));
/** Due voci con la stessa firma sono copie: buttarne una non perde niente. */
export const twin = (d: Item) => JSON.stringify([d.type, d.title.trim().toLowerCase(), d.username ?? "", d.password ?? "", (d.urls ?? []).map(host).join(), ...PARTS.map((k) => part(d, k) ?? "")]);
/** `mine` ha gia' tutto quello che c'e' in `other`? Allora importare `other` non serve; altrimenti saltarla lo perderebbe. */
export const covers = (mine: Item, other: Item) => PARTS.every((k) => { const o = part(other, k); return o === undefined || o === part(mine, k); });
