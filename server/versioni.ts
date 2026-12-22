// È uscita una versione nuova? Lo chiedono solo le app: chi le ha installate a mano altrimenti non lo saprebbe mai. Una
// richiesta senza dati all'elenco pubblico delle release su GitHub, e di quella risposta si tengono solo i numeri di versione:
// titoli, testi e indirizzi non entrano nell'app, che apre sempre la stessa pagina. Safe non scarica e non installa niente.
import { Err, type Handler, type Route } from "./http.ts";

export const RELEASES = "https://api.github.com/repos/mvennarini/Safe/releases?per_page=20";
/** Nelle note di una release che corregge problemi di sicurezza: l'avviso diventa piu' evidente. */
export const MARK = "<!-- safe:sicurezza -->";
export interface Release { v: string; security: boolean }
export const MAX = 2_000_000;

export function parseReleases(text: string): Release[] {
  let list: unknown; try { list = JSON.parse(text); } catch { throw new Err(502, "servizio_esterno"); }
  if (!Array.isArray(list)) throw new Err(502, "servizio_esterno");
  return list.flatMap((r) => {
    if (!r || typeof r !== "object" || r.draft || r.prerelease) return [];
    const m = /^v(\d{1,5}\.\d{1,5}\.\d{1,5})$/.exec(String(r.tag_name));
    return m ? [{ v: m[1]!, security: typeof r.body === "string" && r.body.includes(MARK) }] : [];
  }).slice(0, 20);
}
/** La risposta vale dieci minuti: premere piu' volte "Controlla" non fa altre richieste. */
export function updates(ask: () => Promise<string>): () => Promise<{ releases: Release[] }> {
  let last: { at: number; releases: Release[] } | null = null, going: Promise<{ releases: Release[] }> | null = null;
  return () => {
    if (last && Date.now() - last.at < 600e3) return Promise.resolve({ releases: last.releases });
    return (going ??= ask().then((x) => { last = { at: Date.now(), releases: parseReleases(x) }; return { releases: last.releases }; }).finally(() => { going = null; }));
  };
}
export const updateRoute = (ask: () => Promise<string>): Route => { const f = updates(ask), h: Handler = () => f(); return ["GET", "/aggiornamento", h]; };
