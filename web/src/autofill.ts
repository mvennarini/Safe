// Il riempimento automatico del sistema (Android, iPhone e iPad, Mac): il telefono o il Mac propone le password di Safe nei
// campi di accesso di tutte le app e dei siti. Il servizio del sistema non puo' aprire il caveau: mentre Safe e' sbloccata,
// la pagina passa all'app l'elenco delle voci di accesso, e l'app lo chiude con una chiave del chip sicuro che si apre solo
// con l'impronta o il volto (la stessa protezione dello sblocco con l'impronta). L'app lo tiene solo se il riempimento e'
// acceso nelle impostazioni del sistema; spegnendolo, uscendo o cancellando il caveau l'elenco sparisce.
import * as safe from "./engine.ts";
import { APP, native } from "./app.ts";
import { luogo } from "./siti.ts";

/** Una voce come la vede il servizio di riempimento: niente note, allegati o cronologia. */
export interface Cred { id: string; title: string; username: string; password: string; /** domini, o app Android (androidapp://com.esempio) */ sites: string[]; /** quelli che valgono anche su una pagina http */ http: string[]; totp?: string }
export interface AutofillState { supported: boolean; enabled: boolean; why?: string }

/** Le app che lo sanno fare lo dicono in safeApp.autofill. */
export const AUTOFILL = !!(APP as { autofill?: boolean } | null)?.autofill;

export function creds(): Cred[] {
  const out: Cred[] = [];
  for (const e of safe.getState().items.values()) {
    const d = e.data;
    if (d.trashedAt || d.type !== "login" || !(d.password || d.username)) continue;
    const at = (d.urls ?? []).map((u) => (/^androidapp:\/\//i.test(u) ? { h: u.toLowerCase(), p: false } : luogo(u))).filter((x) => x !== null);
    const sites = [...new Set(at.map((x) => x.h))], http = [...new Set(at.filter((x) => x.p).map((x) => x.h))];
    out.push({ id: e.id, title: d.title, username: d.username ?? "", password: d.password ?? "", sites, http, ...(d.totp ? { totp: d.totp } : {}) });
  }
  return out;
}

let wired = false, timer = 0, last = "";
/** Una volta sola: a ogni cambiamento delle voci, con il caveau aperto, l'elenco dell'app si aggiorna (dopo un attimo di calma). */
export function wireAutofill() {
  if (wired || !AUTOFILL) return; wired = true;
  let items = safe.getState().items;
  const push = () => {
    clearTimeout(timer);
    timer = window.setTimeout(() => {
      if (safe.getState().phase !== "open") return;
      const list = creds(), sig = JSON.stringify(list);
      if (sig === last) return;
      last = sig;
      void native("riempimento", { list }).catch(() => { last = ""; });
    }, 800);
  };
  safe.subscribe(() => {
    const s = safe.getState();
    if (s.phase === "open" && s.items !== items) { items = s.items; push(); }
    if (s.phase !== "open") items = s.items;
  });
  if (safe.getState().phase === "open") push();
}
/** Ricalcola e manda subito (dopo averlo acceso nelle impostazioni del sistema). */
export const refreshAutofill = () => { last = ""; if (safe.getState().phase === "open") return native("riempimento", { list: creds() }); return Promise.resolve(); };
export const autofillState = () => native<AutofillState>("riempimento-stato");
export const openAutofillSettings = () => native("riempimento-attiva");

// ---------- una password da salvare, proposta dal sistema dopo un accesso in un'altra app ----------
/** site: il dominio della pagina; app: il nome dell'app; pkg: il suo pacchetto Android (com.esempio.app) */
export interface Offer { username?: string; password?: string; site?: string; app?: string; pkg?: string }
let offer: Offer | null = null;
const offerSubs = new Set<() => void>();
/** L'app la consegna con l'evento safe-salva-password; la pagina la apre appena il caveau e' sbloccato. */
addEventListener("safe-salva-password", (e) => { offer = (e as CustomEvent<Offer>).detail ?? null; for (const f of offerSubs) f(); });
export const takeOffer = () => { const o = offer; offer = null; return o; };
export const onOffer = (f: () => void) => { offerSubs.add(f); return () => { offerSubs.delete(f); }; };
