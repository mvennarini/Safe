// Messaggi fra le parti dell'estensione. Popup e pagine chiedono a "bg": su Chrome risponde il service worker, che gira la
// domanda al documento offscreen dove vive il motore ("host"); su Firefox e Safari il motore sta nella pagina di sfondo e risponde lui.
export const api: any = (globalThis as any).browser ?? (globalThis as any).chrome;

/** Chi scrive e' una parte dell'estensione (popup, finestre, sfondo) e non uno script dentro la pagina di un sito. Lo dice il browser,
 *  mai il messaggio: una pagina violata puo' scrivere quello che vuole nel messaggio, ma non cambiare il proprio indirizzo. Nel dubbio e' una pagina. */
export function interno(sender: any): boolean {
  // Safari scrive il codice dell'estensione a volte maiuscolo, a volte no
  const low = (x: unknown) => String(x ?? "").toLowerCase(), base = low(api.runtime.getURL("")).replace(/\/$/, "");
  return low(sender?.url).startsWith(`${base}/`) && (sender.origin === undefined || low(sender.origin) === base);
}

/** L'indirizzo della pagina o del riquadro che chiede. Un riquadro "sandbox" per il browser non e' piu' il sito (origine "null"):
 *  puo' contenere cose scritte da altri, quindi non ha un indirizzo che valga per le password. */
export const indirizzo = (sender: any): string | undefined => (sender?.origin === "null" ? undefined : sender?.url ?? sender?.tab?.url);

export async function ask<T = unknown>(op: string, data: Record<string, unknown> = {}): Promise<T> {
  const r = await api.runtime.sendMessage({ to: "bg", op, ...data });
  if (r && typeof r === "object" && "error" in r) throw new Error(String(r.error));
  return (r as { value: T } | undefined)?.value as T;
}

export interface Stato { server: string | null; phase: string; email: string | null; name: string | null; online: boolean }
export interface Riga { id: string; title: string; username: string; site: string; totp: boolean; match: boolean }
export interface Proposta { /** quale proposta: "salva" vale solo per questa */ n: string; kind: "salva" | "aggiorna" | "scegli"; /** "scegli": piu' voci possibili, decide la persona */ rows?: { id: string; title: string; username: string }[]; site: string; username: string; title?: string; /** Safe e' bloccata: prima si apre */ locked?: boolean }
/** Cosa deve fare la finestrella aperta da una pagina o dal popup. */
export interface Contesto { what: "sblocca" | "nuova"; site: string; url: string; nuova: boolean; tab?: number; frame?: number; subito: boolean; /** scelta dal menu: si chiede subito il dito, senza altri clic */ impronta: boolean }
