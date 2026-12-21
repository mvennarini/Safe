// Passkey con PRF: oltre a identificarti, il dispositivo ricava un segreto che apre l'account senza password.
// Funziona anche offline, perche' il segreto nasce nel chip e non dal server.
import { APP } from "./app.ts";
import { b64, random, unb64, utf8, type Bytes } from "../../core/crypto.ts";
const PRF = utf8("safe/v1/passkey-prf");
// nell'app per Mac le passkey del sito non funzionano (servirebbe un dominio associato): li' si apre con Touch ID
export const supported = () => typeof PublicKeyCredential !== "undefined" && !APP;
const ids = (l: any[] = []) => l.map((c) => ({ type: "public-key" as const, id: unb64(c.id), transports: c.transports }));
const prfOf = (c: PublicKeyCredential): Bytes | null => { const r = (c.getClientExtensionResults() as any).prf?.results?.first; return r ? new Uint8Array(r instanceof ArrayBuffer ? r : r.buffer.slice(r.byteOffset, r.byteOffset + r.byteLength)) : null; };
const ext = { prf: { eval: { first: PRF } } } as any;

export async function create(o: any): Promise<{ response: any; prf: Bytes | null }> {
  const c = (await navigator.credentials.create({ publicKey: { ...o, challenge: unb64(o.challenge), user: { ...o.user, id: unb64(o.user.id) }, excludeCredentials: ids(o.excludeCredentials), extensions: { ...o.extensions, ...ext } } })) as PublicKeyCredential;
  const r = c.response as AuthenticatorAttestationResponse;
  let prf = prfOf(c);
  // alcuni dispositivi danno il segreto solo a un accesso, non alla creazione: se ne chiede subito uno
  if (!prf && (c.getClientExtensionResults() as any).prf?.enabled) prf = (await local([{ id: c.id, transports: r.getTransports?.() }]).catch(() => null))?.prf ?? null;
  return { prf, response: { id: c.id, rawId: c.id, type: c.type, clientExtensionResults: {}, authenticatorAttachment: c.authenticatorAttachment, response: { clientDataJSON: b64(new Uint8Array(r.clientDataJSON)), attestationObject: b64(new Uint8Array(r.attestationObject)), transports: r.getTransports?.() ?? [] } } };
}
export async function request(o: any): Promise<{ id: string; response: any; prf: Bytes | null }> {
  const c = (await navigator.credentials.get({ publicKey: { ...o, challenge: unb64(o.challenge), allowCredentials: ids(o.allowCredentials), extensions: ext } })) as PublicKeyCredential;
  const r = c.response as AuthenticatorAssertionResponse;
  // il segreto PRF non va mai messo nella risposta al server
  return { id: c.id, prf: prfOf(c), response: { id: c.id, rawId: c.id, type: c.type, clientExtensionResults: {}, response: { clientDataJSON: b64(new Uint8Array(r.clientDataJSON)), authenticatorData: b64(new Uint8Array(r.authenticatorData)), signature: b64(new Uint8Array(r.signature)), userHandle: r.userHandle ? b64(new Uint8Array(r.userHandle)) : undefined } } };
}
/** Sblocco senza server: la sfida e' locale, conta solo il segreto che torna. */
export const local = (keys: { id: string; transports?: any }[]) => request({ challenge: b64(random(32)), rpId: location.hostname, userVerification: "required", allowCredentials: keys, timeout: 120000 });
