// Impronta (Touch ID, Windows Hello) per riaprire l'estensione. E' una passkey dell'estensione, non del server: appartiene
// all'identificativo dell'estensione, quindi nessun sito e nessun'altra estensione la puo' chiedere. Conta solo il segreto (PRF)
// che il chip da' dopo aver riconosciuto la persona: da li' nasce la chiave che apre la copia della chiave dell'account tenuta
// qui. Niente segreto, niente apertura: una risposta falsa non serve a niente. Funziona anche senza rete.
import { b64, random, unb64, utf8 } from "../../core/crypto.ts";

const SALT = utf8("safe/v1/estensione-prf"), FLOW = { timeout: 120000 };
const ext = { prf: { eval: { first: SALT } } } as any;
const secret = (c: PublicKeyCredential): string | null => { const r = (c.getClientExtensionResults() as any).prf?.results?.first; return r ? b64(new Uint8Array(r instanceof ArrayBuffer ? r : r.buffer.slice(r.byteOffset, r.byteOffset + r.byteLength))) : null; };
/** Solo nei browser Chromium: altrove un'estensione non puo' avere passkey sue. */
export const possibile = async () => location.protocol === "chrome-extension:" && typeof PublicKeyCredential !== "undefined" && (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().catch(() => false));

export async function leggi(id: string): Promise<string | null> {
  const c = (await navigator.credentials.get({ publicKey: { ...FLOW, challenge: random(32), rpId: location.hostname, userVerification: "required", allowCredentials: [{ type: "public-key", id: unb64(id), transports: ["internal"] }], extensions: ext } })) as PublicKeyCredential | null;
  return c && c.id === id ? secret(c) : null;
}
export async function crea(nome: string): Promise<{ id: string; prf: string | null }> {
  const c = (await navigator.credentials.create({ publicKey: { ...FLOW, challenge: random(32), rp: { id: location.hostname, name: "Safe" }, user: { id: random(32), name: nome, displayName: nome }, pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
    authenticatorSelection: { authenticatorAttachment: "platform", residentKey: "discouraged", userVerification: "required" }, attestation: "none", extensions: ext } })) as PublicKeyCredential;
  // alcuni dispositivi danno il segreto solo a una lettura, non alla creazione
  return { id: c.id, prf: secret(c) ?? (await leggi(c.id)) };
}
