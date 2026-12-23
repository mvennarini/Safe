import { b64, concat, frame, utf8 } from "../../core/crypto.ts";

// Strumenti senza stato e senza interfaccia: chiavi SSH, esportazioni di Google Authenticator, QR dalle immagini, icone.

// ---------- base64 standard (SSH e Google lo usano con + / e =) ----------
const std64 = (b: Uint8Array, pad = true) => { const s = b64(b).replace(/-/g, "+").replace(/_/g, "/"); return pad ? s + "=".repeat((4 - (s.length % 4)) % 4) : s; };
function unstd64(s: string): Uint8Array | null {
  s = s.replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, "");
  if (!/^[A-Za-z0-9+/]*$/.test(s) || s.length % 4 === 1) return null;
  const bin = atob(s + "=".repeat((4 - (s.length % 4)) % 4)), out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
const u32 = (n: number) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n); return b; };
const sha256 = async (b: Uint8Array) => new Uint8Array(await crypto.subtle.digest("SHA-256", b as Uint8Array<ArrayBuffer>));

// ---------- SSH ----------
/** Impronta come ssh-keygen -l: SHA256 del blob della chiave, base64 senza "=". */
const blobPrint = async (blob: Uint8Array) => `SHA256:${std64(await sha256(blob), false)}`;

/** Coppia ed25519: seme e pubblica da WebCrypto, o da @noble/curves sui browser che non hanno ancora Ed25519. */
async function ed25519(): Promise<{ seed: Uint8Array; pub: Uint8Array }> {
  try {
    const k = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"])) as CryptoKeyPair;
    const p8 = new Uint8Array(await crypto.subtle.exportKey("pkcs8", k.privateKey)), pub = new Uint8Array(await crypto.subtle.exportKey("raw", k.publicKey));
    // PKCS#8 di Ed25519: 16 byte di intestazione fissa, poi il seme da 32
    if (p8.length !== 48 || pub.length !== 32) throw new Error("pkcs8");
    return { seed: p8.slice(16), pub };
  } catch {
    let noble: typeof import("@noble/curves/ed25519.js");
    try { noble = await import("@noble/curves/ed25519.js"); } catch { throw new Error("Questo browser non sa generare chiavi Ed25519: aggiornalo per creare chiavi SSH."); }
    const seed = crypto.getRandomValues(new Uint8Array(32));
    return { seed, pub: noble.ed25519.getPublicKey(seed) };
  }
}

/** Nuova chiave SSH ed25519: privata in formato OpenSSH senza passphrase, riga authorized_keys e impronta. */
export async function sshKeygen(comment: string): Promise<{ privateKey: string; publicKey: string; fingerprint: string }> {
  const { seed, pub } = await ed25519(), type = utf8("ssh-ed25519"), blob = frame(type, pub);
  const check = crypto.getRandomValues(new Uint8Array(4));
  // sezione privata: due checkint uguali (servono a riconoscere una passphrase sbagliata), poi riempimento 1,2,3... fino a multipli di 8
  let priv = concat(check, check, frame(type, pub, concat(seed, pub), utf8(comment)));
  priv = concat(priv, Uint8Array.from({ length: (8 - (priv.length % 8)) % 8 }, (_, i) => i + 1));
  const body = concat(utf8("openssh-key-v1\0"), frame(utf8("none"), utf8("none"), new Uint8Array(0)), u32(1), frame(blob, priv));
  const privateKey = `-----BEGIN OPENSSH PRIVATE KEY-----\n${std64(body).match(/.{1,70}/g)!.join("\n")}\n-----END OPENSSH PRIVATE KEY-----\n`;
  return { privateKey, publicKey: `ssh-ed25519 ${std64(blob)}${comment ? ` ${comment}` : ""}`, fingerprint: await blobPrint(blob) };
}

/** Impronta SHA256 di una chiave pubblica: riga authorized_keys (anche con opzioni davanti), file .pub o formato RFC 4716. */
export async function sshFingerprint(publicKey: string): Promise<string | null> {
  const s = publicKey.trim();
  let blob: Uint8Array | null = null;
  if (/^---- BEGIN SSH2 PUBLIC KEY ----/.test(s)) {
    // RFC 4716: intestazioni "Chiave: valore" (anche spezzate con \ a fine riga), poi il base64
    const body = s.replace(/\r/g, "").split("\n").slice(1, -1).join("\n").replace(/^[^:\n]+:(?:[^\n]*\\\n)*[^\n]*\n/gm, "");
    blob = unstd64(body);
  } else {
    const w = s.split(/\s+/), i = w.findIndex((x, j) => /^(ssh-|ecdsa-|sk-)[\w@.-]+$/.test(x) && j + 1 < w.length);
    if (i >= 0) { blob = unstd64(w[i + 1]); if (blob && sshType(blob) !== w[i]) blob = null; }
  }
  return blob && sshType(blob) ? blobPrint(blob) : null;
}
/** Il tipo scritto dentro il blob: una chiave vera comincia sempre con il proprio nome. */
function sshType(b: Uint8Array): string | null {
  if (b.length < 4) return null;
  const n = new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(0);
  if (n < 3 || n > 64 || 4 + n >= b.length) return null;
  const t = new TextDecoder().decode(b.subarray(4, 4 + n));
  return /^[\w@.-]+$/.test(t) ? t : null;
}

// ---------- esportazione di Google Authenticator ----------
/** Legge un messaggio protobuf: per ogni campo il numero e il valore (numero per i varint, byte per i length-delimited). */
function proto(b: Uint8Array): [number, number | Uint8Array][] {
  const out: [number, number | Uint8Array][] = []; let i = 0;
  const varint = () => { let v = 0, m = 1; for (;;) { if (i >= b.length) throw new Error("protobuf"); const x = b[i++]; v += (x & 127) * m; m *= 128; if (x < 128) return v; if (m > 2 ** 63) throw new Error("protobuf"); } };
  while (i < b.length) {
    const key = varint(), f = Math.floor(key / 8), w = key & 7;
    if (w === 0) out.push([f, varint()]);
    else if (w === 2) { const n = varint(); if (i + n > b.length) throw new Error("protobuf"); out.push([f, b.subarray(i, (i += n))]); }
    else if (w === 1 || w === 5) i += w === 1 ? 8 : 4; // fissi: in MigrationPayload non ce ne sono, si saltano
    else throw new Error("protobuf");
  }
  return out;
}
function base32(b: Uint8Array) {
  const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"; let s = "", v = 0, n = 0;
  for (const x of b) { v = (v << 8) | x; n += 8; while (n >= 5) { s += A[(v >>> (n - 5)) & 31]; n -= 5; } v &= (1 << n) - 1; }
  return n ? s + A[(v << (5 - n)) & 31] : s;
}
/**
 * Da uno o piu' otpauth-migration://offline?data=... (un QR per lotto, anche incollati insieme) agli otpauth:// delle singole voci.
 * MigrationPayload: 1 = OtpParameters ripetuto (1 secret, 2 name, 3 issuer, 4 algorithm, 5 digits, 6 type, 7 counter).
 */
export function parseMigration(uri: string): string[] {
  const out: string[] = [], dec = new TextDecoder();
  for (const m of uri.matchAll(/otpauth-migration:\/\/offline\?\S*?data=([^&\s]+)/gi)) {
    // il "+" del base64 arriva a volte non codificato: decodeURIComponent lo lascia stare, URLSearchParams lo farebbe diventare spazio
    let raw: string; try { raw = decodeURIComponent(m[1]); } catch { continue; }
    const data = unstd64(raw); if (!data) continue;
    let fields; try { fields = proto(data); } catch { continue; }
    for (const [f, v] of fields) {
      if (f !== 1 || !(v instanceof Uint8Array)) continue;
      let p; try { p = proto(v); } catch { continue; }
      const get = (n: number) => p.find(([k]) => k === n)?.[1], str = (n: number) => { const x = get(n); return x instanceof Uint8Array ? dec.decode(x) : ""; };
      const secret = get(1); if (!(secret instanceof Uint8Array) || !secret.length) continue;
      const name = str(2), issuer = str(3), hotp = get(6) === 1;
      const algorithm = ({ 2: "SHA256", 3: "SHA512", 4: "MD5" } as Record<number, string>)[Number(get(4))] ?? "SHA1", digits = get(5) === 2 ? 8 : 6;
      // etichetta "Emittente:account" come da Key Uri Format; Google spesso la mette gia' tutta in name
      const label = issuer && !name.startsWith(`${issuer}:`) ? `${issuer}:${name}` : name;
      const q = new URLSearchParams({ secret: base32(secret), ...(issuer ? { issuer } : {}), algorithm, digits: String(digits), ...(hotp ? { counter: String(Number(get(7) ?? 0)) } : { period: "30" }) });
      out.push(`otpauth://${hotp ? "hotp" : "totp"}/${label.split(":").map(encodeURIComponent).join(":")}?${q.toString().replace(/\+/g, "%20")}`);
    }
  }
  return [...new Set(out)];
}

// ---------- QR dalle immagini ----------
/** jsQR su pixel RGBA: caricato solo quando serve, prova anche i colori invertiti (QR chiari su fondo scuro). */
export async function decodePixels(data: Uint8ClampedArray, w: number, h: number): Promise<string | null> {
  const jsQR = (await import("jsqr")).default;
  return jsQR(data, w, h, { inversionAttempts: "attemptBoth" })?.data ?? null;
}
type Canvas2D = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;
function canvas(w: number, h: number): { ctx: Canvas2D; blob: (type: string, q?: number) => Promise<Blob | null> } {
  if (typeof OffscreenCanvas !== "undefined") { const c = new OffscreenCanvas(w, h); return { ctx: c.getContext("2d")!, blob: (type, quality) => c.convertToBlob({ type, quality }).catch(() => null) }; }
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  return { ctx: c.getContext("2d")!, blob: (type, q) => new Promise((r) => c.toBlob(r, type, q)) };
}
/** Legge un QR da un'immagine (schermata incollata, file trascinato): BarcodeDetector se c'e', altrimenti jsQR a piu' scale. */
export async function decodeQr(image: Blob): Promise<string | null> {
  let bmp: ImageBitmap; try { bmp = await createImageBitmap(image); } catch { return null; }
  try {
    const BD = (globalThis as { BarcodeDetector?: new (o: { formats: string[] }) => { detect(i: ImageBitmap): Promise<{ rawValue: string }[]> } }).BarcodeDetector;
    if (BD) { try { const r = await new BD({ formats: ["qr_code"] }).detect(bmp); if (r[0]?.rawValue) return r[0].rawValue; } catch { /* formato non supportato: si passa a jsQR */ } }
    const W = bmp.width, H = bmp.height, big = Math.max(W, H);
    // prima a grandezza naturale (al massimo 2000 px), poi ridotta (le schermate retina hanno moduli enormi e rumore), poi ingrandita se minuscola
    const first = Math.min(1, 2000 / big), scales = [first, ...[1000 / big, 600 / big].filter((s) => s < first * 0.9), ...(big < 400 ? [3] : [])];
    for (const s of scales) {
      const w = Math.max(1, Math.round(W * s)), h = Math.max(1, Math.round(H * s)), { ctx } = canvas(w, h);
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h); // le trasparenze diventano bianco, non nero
      ctx.imageSmoothingEnabled = s < 1; ctx.drawImage(bmp, 0, 0, w, h);
      const hit = await decodePixels(ctx.getImageData(0, 0, w, h).data, w, h);
      if (hit) return hit;
    }
    return null;
  } finally { bmp.close(); }
}

// ---------- siti ----------
/** Pagina standard per cambiare la password (W3C "well-known change-password"); null se non e' un sito web. */
export function changePasswordUrl(url: string): string | null {
  const s = url.trim(); if (!s) return null;
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(s) && !/^[^:/]+:\d+(\/|$)/.test(s) ? s : `https://${s}`);
    if ((u.protocol !== "https:" && u.protocol !== "http:") || !u.hostname || !/^[\w.-]+$|^\[[\da-f:.]+\]$/i.test(u.hostname) || (!u.hostname.includes(".") && u.hostname !== "localhost" && !u.hostname.startsWith("["))) return null;
    return `https://${u.host}/.well-known/change-password`;
  } catch { return null; }
}

// ---------- icone ----------
const toDataUrl = (b: Blob) => new Promise<string>((ok, ko) => { const r = new FileReader(); r.onload = () => ok(r.result as string); r.onerror = () => ko(r.error); r.readAsDataURL(b); });
/** Com'e' fatta un'icona: vuota (un quadrato bianco o niente), scura o chiara su fondo trasparente, cioe' invisibile in uno dei due temi. */
function look(bmp: ImageBitmap): "" | "vuota" | "scura" | "chiara" {
  const N = 32, { ctx } = canvas(N, N), k = Math.min(N / bmp.width, N / bmp.height); ctx.drawImage(bmp, 0, 0, bmp.width * k, bmp.height * k);
  const w = Math.max(1, Math.floor(bmp.width * k)), h = Math.max(1, Math.floor(bmp.height * k)), d = ctx.getImageData(0, 0, w, h).data; let full = 0, clear = 0, dark = 0, light = 0, white = 0;
  for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 40) clear++; if (d[i + 3] < 128) continue; full++; const hi = Math.max(d[i], d[i + 1], d[i + 2]), lo = Math.min(d[i], d[i + 1], d[i + 2]); if (hi < 110) dark++; if (lo > 200) light++; if (lo > 245) white++; }
  const all = w * h; if (full < all * .01 || white > all * .995) return "vuota";
  return clear < all * .1 ? "" : dark > full * .65 ? "scura" : light > full * .9 ? "chiara" : "";
}
/** Icona quadrata (contenuta, centrata; fondo trasparente, o una targhetta a contrasto se altrimenti non si vedrebbe) come data URL webp, png se il browser non sa fare webp; al massimo ~12 KB. */
export async function resizeIcon(image: Blob, size = 64): Promise<string> {
  const bmp = await createImageBitmap(image), MAX = 12 * 1024;
  try {
    const kind = look(bmp); if (kind === "vuota") throw new Error("vuota"); // chi chiama la traduce
    let last: Blob | null = null;
    for (let px = size; px >= 16; px = Math.round(px * 0.75)) {
      const { ctx, blob } = canvas(px, px), k = Math.min(px / bmp.width, px / bmp.height) * (kind ? .76 : 1), w = bmp.width * k, h = bmp.height * k;
      if (kind) { ctx.fillStyle = kind === "scura" ? "#fff" : "#17181c"; ctx.beginPath(); ctx.roundRect(0, 0, px, px, px * .2); ctx.fill(); }
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high"; ctx.drawImage(bmp, (px - w) / 2, (px - h) / 2, w, h);
      for (const q of [0.92, 0.8, 0.65, 0.5, 0.35]) {
        const b = await blob("image/webp", q);
        if (!b || b.type !== "image/webp") break; // niente webp: si ripiega sul png, che non ha qualita'
        if ((last = b).size <= MAX) return toDataUrl(b);
      }
      const png = await blob("image/png");
      if (png && png.size <= MAX) return toDataUrl(png);
      last = png ?? last;
    }
    if (!last) throw new Error("icona");
    return toDataUrl(last);
  } finally { bmp.close(); }
}
