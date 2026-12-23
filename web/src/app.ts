// Dentro le app (Mac, iPhone, Windows, Android). Prima che la pagina parta l'app scrive window.safeApp (cosa sa fare e in che
// modo gira) e risponde ai messaggi: su Mac e iPhone con webkit.messageHandlers.safe, su Windows e Android con window.safeNative.
// In un browser qualsiasi tutto questo non c'e', e Safe resta la web app di sempre.
//   locale: il server gira dentro l'app, per una persona sola, con o senza cartella sincronizzata
//   server: l'app usa il suo codice firmato e parla con un server Safe di casa (origin e' il suo indirizzo)
import { t } from "./i18n.ts";
export interface Native { mode: "locale" | "server"; origin?: string; touchId?: boolean; version?: string; /** "ios", "android", "windows"; sul Mac manca */ platform?: string; /** "Face ID", "Touch ID", "l'impronta" */ bio?: string; /** "iPhone", "iPad", "PC", il nome del telefono Android; sul Mac manca */ device?: string; /** false se l'app non sa usare una cartella sincronizzata */ folders?: boolean; /** Android: il nome della cartella scelta ("Syncthing › Safe"), che non ha un percorso vero */ folderLabel?: string }
export const APP: Native | null = (globalThis as { safeApp?: Native }).safeApp ?? null;
export const LOCAL = APP?.mode === "locale";
/** Le app senza un menu loro (tutte tranne quella per Mac): modalita' ed eliminazione stanno nelle impostazioni. */
export const APP_CARD = !!APP?.platform;
/** Come si chiama il dispositivo nei testi: "questo Mac", "questo iPhone". */
export const DEVICE = APP?.device ?? "Mac";
// Android non ha un nome di marca come Touch ID: l'app manda "android" e qui diventa l'impronta, nella lingua scelta
const ANDROID_BIO = APP?.bio === "android";
export const BIO = ANDROID_BIO ? t("l'impronta", "fingerprint") : APP?.bio ?? "Touch ID";
/** Il nome come titolo di una riga delle impostazioni. */
export const BIO_TITLE = ANDROID_BIO ? t("Impronta", "Fingerprint") : BIO;
/** "con il volto" o "con l'impronta" */
export const BIO_WITH = BIO === "Face ID" ? ["con il volto", "with your face"] : ["con l'impronta", "with your fingerprint"];
/** L'indirizzo da mettere nei link che escono dall'app: quello del server, non quello interno dell'app. */
export const publicOrigin = () => APP?.origin ?? location.origin;

type Handler = { postMessage: (m: unknown) => Promise<unknown> };
type Bridge = (m: unknown) => Promise<unknown>;
/** Chiede qualcosa all'app. Risponde con una promessa; un errore dell'app arriva come errore. */
export async function native<T = unknown>(op: string, data?: Record<string, unknown>): Promise<T> {
  const g = globalThis as { webkit?: { messageHandlers?: { safe?: Handler } }; safeNative?: Bridge };
  const h = g.webkit?.messageHandlers?.safe;
  if (h) return (await h.postMessage({ op, ...data })) as T;
  if (g.safeNative) return (await g.safeNative({ op, ...data })) as T;
  throw new Error("Funzione disponibile solo nell'app.");
}
/** Il nome da mostrare per la cartella sincronizzata: il servizio e la cartella, senza il percorso intero. */
export const folderName = (p: string) => p.replace(/^\/@cartella/, APP?.folderLabel ?? "Cartella").replace(/^.*\/Mobile Documents\/com~apple~CloudDocs/, "iCloud Drive").replace(/^\/private\/var\/mobile\/Library\/.*?\/File Provider Storage\/?/, "").replace(/^\/Users\/[^/]+\/Library\/Mobile Documents\/com~apple~CloudDocs/, "iCloud Drive").replace(/^\/Users\/[^/]+\/Library\/CloudStorage\/([^/]+)/, (_, x: string) => x.replace(/-.*$/, "")).replace(/^\/Users\/[^/]+/, "~").replace(/^[A-Za-z]:\\Users\\[^\\]+\\/, "");
