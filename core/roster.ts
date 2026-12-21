// Registro firmato dei membri di una cassaforte. Dice chi ne fa parte, con quale chiave pubblica e ruolo, e qual e'
// l'impronta della chiave della cassaforte. Ogni pagina e' firmata da chi era proprietario nella pagina prima e ne
// contiene l'impronta: il server le conserva, ma non puo' aggiungere persone, cambiare ruoli ne' sostituire chiavi.
import { b64, concat, CryptoError, idHash, sha512, sign, utf8, verify, type Identity, type PublicId } from "./crypto.ts";

export type Role = "owner" | "editor" | "reader";
export interface Member { id: string; hash: string; role: Role }
export interface Roster { v: 1; vault: string; seq: number; prev: string; version: number; key: string; by: string; members: Member[] }
export interface Link { body: string; sig: string; pub: PublicId }

const ctx = (vault: string) => `registro|${vault}`;
const digest = async (body: string) => b64(await sha512(concat(utf8("safe/v1/registro"), utf8(body))));
const bad = (why: string): never => { throw new CryptoError(`registro: ${why}`); };

export function readRoster(body: string): Roster {
  const r = JSON.parse(body) as Roster, n = (x: unknown) => Number.isSafeInteger(x) && (x as number) > 0, s = (x: unknown) => typeof x === "string";
  if (r?.v !== 1 || !s(r.vault) || !n(r.seq) || !s(r.prev) || !n(r.version) || !s(r.key) || !s(r.by) || !Array.isArray(r.members)) return bad("forma");
  if (!r.members.every((m) => s(m?.id) && s(m.hash) && ["owner", "editor", "reader"].includes(m.role)) || new Set(r.members.map((m) => m.id)).size !== r.members.length) return bad("membri");
  if (!r.members.some((m) => m.role === "owner")) return bad("nessun proprietario");
  return r;
}
export async function writeRoster(me: Identity, myId: string, prev: string | null, next: Pick<Roster, "vault" | "version" | "key" | "members">): Promise<{ body: string; sig: string }> {
  const body = JSON.stringify({ v: 1, vault: next.vault, seq: prev ? readRoster(prev).seq + 1 : 1, prev: prev ? await digest(prev) : "", version: next.version, key: next.key, by: myId, members: next.members } satisfies Roster);
  return { body, sig: await sign(me, ctx(next.vault), utf8(body)) };
}
/** Segue il registro dalla pagina gia' approvata (o dalla prima) e torna l'ultima. Un solo passo non valido ferma tutto. */
export async function follow(vault: string, known: string | null, links: Link[]): Promise<string> {
  let body = known, cur = known ? readRoster(known) : null;
  for (const l of links) {
    const r = readRoster(l.body), hash = await idHash(l.pub);
    if (r.vault !== vault || r.seq !== (cur?.seq ?? 0) + 1 || r.prev !== (body ? await digest(body) : "")) bad("catena");
    if (!(cur ?? r).members.some((m) => m.id === r.by && m.role === "owner" && m.hash === hash)) bad("chi firma non e' proprietario");
    if (!(await verify(l.pub, ctx(vault), utf8(l.body), l.sig))) bad("firma");
    if (!cur) { if (r.version !== 1) bad("versione"); }
    else if (r.version === cur.version) { // stessa chiave: si possono aggiungere persone o cambiare ruoli, non togliere
      if (r.key !== cur.key || cur.members.some((m) => !r.members.some((x) => x.id === m.id && x.hash === m.hash))) bad("serve una chiave nuova");
    } else if (r.version !== cur.version + 1 || r.key === cur.key) bad("versione");
    body = l.body; cur = r;
  }
  return body ?? bad("vuoto");
}
