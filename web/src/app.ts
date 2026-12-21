// Dentro l'app per Mac. Prima che la pagina parta l'app scrive window.safeApp (cosa sa fare e in che modo gira) e risponde
// ai messaggi su webkit.messageHandlers.safe. In un browser qualsiasi tutto questo non c'e', e Safe resta la web app di sempre.
//   locale: il server gira dentro l'app, per una persona sola, con o senza cartella sincronizzata
//   server: l'app usa il suo codice firmato e parla con un server Safe di casa (origin e' il suo indirizzo)
export interface Native { mode: "locale" | "server"; origin?: string; touchId?: boolean; version?: string; /** "ios" nell'app per iPhone e iPad */ platform?: string; /** "Face ID" o "Touch ID" */ bio?: string; /** "iPhone", "iPad"; sul Mac manca */ device?: string }
export const APP: Native | null = (globalThis as { safeApp?: Native }).safeApp ?? null;
export const LOCAL = APP?.mode === "locale";
export const IOS = APP?.platform === "ios";
/** Come si chiama il dispositivo nei testi: "questo Mac", "questo iPhone". */
export const DEVICE = APP?.device ?? "Mac";
export const BIO = APP?.bio ?? "Touch ID";
/** "con il volto" o "con l'impronta" */
export const BIO_WITH = BIO === "Face ID" ? ["con il volto", "with your face"] : ["con l'impronta", "with your fingerprint"];
/** L'indirizzo da mettere nei link che escono dall'app: quello del server, non quello interno dell'app. */
export const publicOrigin = () => APP?.origin ?? location.origin;

type Handler = { postMessage: (m: unknown) => Promise<unknown> };
/** Chiede qualcosa all'app. Risponde con una promessa; un errore dell'app arriva come errore. */
export async function native<T = unknown>(op: string, data?: Record<string, unknown>): Promise<T> {
  const h = (globalThis as { webkit?: { messageHandlers?: { safe?: Handler } } }).webkit?.messageHandlers?.safe;
  if (!h) throw new Error("Funzione disponibile solo nell'app per Mac.");
  return (await h.postMessage({ op, ...data })) as T;
}
