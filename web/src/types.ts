import type { Kdf, PublicId } from "../../core/crypto.ts";
import type { Role } from "../../core/roster.ts";
export type { Role };
export type Kind = "login" | "card" | "note" | "wifi" | "identity" | "document" | "bank" | "server" | "database" | "ssh" | "api" | "license";
/** Un allegato: il file sta sul server cifrato con `key`, che vive solo qui dentro (quindi cifrata con la voce). */
export interface Attachment { id: string; name: string; size: number; type: string; key: string }
/** Una passkey (WebAuthn, P-256): byte in base64url. `key` e' la chiave privata, `user` l'identificativo che il sito da' all'account. */
export interface Passkey { id: string; rpId: string; user: string; name: string; key: string; createdAt: number }
/** La chiave di un file o di un testo cifrato con age (cifra.ts). `id` e' l'impronta dell'intestazione: riconosce il file anche se cambia nome. */
export interface Seal { id: string; key: string; kind: "file" | "text"; name: string; size: number; file: string; at: number }
export interface Field { label: string; value: string; hidden: boolean }
/** Il contenuto di una voce. Viaggia e si conserva solo cifrato, tutto insieme: anche titolo e siti. */
export interface Item {
  type: Kind; title: string; username?: string; password?: string; urls?: string[]; totp?: string; notes?: string; fields?: Field[];
  card?: { holder: string; number: string; expiry: string; cvv: string; pin: string }; wifi?: { ssid: string; security: "WPA" | "WEP" | "nopass" };
  /** Dati dei tipi nuovi (identita', documento, server...): chiave del campo -> valore. I nomi dei campi stanno in util.ts. */
  extra?: Record<string, string>;
  /** Cartella dentro la cassaforte, annidata con "/": "Lavoro/Clienti". */ folder?: string;
  /** Ogni quanti giorni cambiare la password; scadenza di documenti e licenze (AAAA-MM-GG). */ rotate?: number; expires?: string;
  files?: Attachment[]; passkeys?: Passkey[]; seal?: Seal;
  /** Icona scelta: "i:nome" (una di quelle di Safe) oppure un'immagine piccola in data:image/webp;base64. */ icon?: string;
  fav?: boolean; tags?: string[]; createdAt: number; updatedAt: number; passwordAt?: number; trashedAt?: number; history?: { password: string; at: number }[];
  /** Cresce a ogni modifica: smaschera un server che rimanda una versione vecchia. */ n?: number;
}
export interface Entry { id: string; vault: string; rev: number; data: Item; pending: boolean }
export interface RawPasskey { id: string; name: string; transports: AuthenticatorTransport[]; accountBox: string | null; createdAt: number; usedAt: number | null }
export interface RawMe {
  id: string; email: string; name: string; role: "admin" | "user"; salt: string; kdf: Kdf; accountBox: string; secretBox: string; publicId: PublicId; privateBox: string; profileBox: string; profileRev: number;
  /** modalita' viaggio: le casseforti con hide non arrivano piu' qui (assente nelle copie locali di prima) */ travel: boolean;
  kit: boolean; codes: number; resetAt: number | null; resetBy: string | null; passkeys: RawPasskey[]; recoveryPub: PublicId; recoveryShare: string | null;
}
export interface RawVault { id: string; kind: "personal" | "shared"; meta: string; keyVersion: number; seq: number; role: Role; box: string; accepted: boolean; stale: boolean; /** da nascondere in modalita' viaggio */ hide?: boolean; /** impronta dell'ultima pagina del registro */ tip: string; /** solo in locale: il server ne manda una versione non valida, si tiene questa */ frozen?: boolean; /** solo in locale: la pagina del registro con cui questa copia e' stata verificata */ body?: string; members: { id: string; role: Role }[] }
export interface RawItem { id: string; vault: string; blob: string | null; keyVersion: number; rev: number; deleted: boolean; at: number; /** solo nella copia locale: contatore e data della modifica */ n?: number; u?: number }
export interface RawPerson { id: string; name: string; email: string; role: "admin" | "user"; active: boolean; publicId: PublicId }
export interface Person extends RawPerson { /** la chiave e' diversa da quella gia' conosciuta */ changed: boolean; fingerprint: string }
export interface Vault { id: string; kind: "personal" | "shared"; name: string; color: number; role: Role; members: { id: string; role: Role }[]; keyVersion: number; stale: boolean; frozen: boolean; /** sparisce dai dispositivi in modalita' viaggio */ hide: boolean }
export interface Prefs { autoLock: number; clearClipboard: number }
/** Una cassaforte che qualcuno vuole condividere con me: finche' non accetto non la uso. */
/** suspicious: chiave o registro non tornano, si puo' solo rifiutare. twin: un'altra persona ha lo stesso nome. */
export interface Offer { id: string; name: string; from: string; suspicious: boolean; twin: boolean }
/** vaults: per ogni cassaforte l'ultima pagina del registro che ho verificato. n cresce a ogni salvataggio. */
export interface Profile { /** cartelle vuote, per cassaforte: quelle con dentro qualcosa si ricavano dalle voci */ folders?: Record<string, string[]>; /** colore e icona delle cartelle, per cassaforte e percorso */ folderStyle?: Record<string, Record<string, { color?: number | string; icon?: string }>>; n: number; vaults: Record<string, string>; pins: Record<string, string>; recovery: string; prefs: Prefs; /** il cestino che si svuota da solo */ trash?: import("./trash.ts").TrashRule; seenReset?: number; /** il seme degli arrivi, se la chiave dell'account e' cambiata: quelli in attesa si aprono ancora (vedi arrivalSeed) */ mail?: string }
