// Il riempimento automatico del sistema (Android, iPhone e iPad, Mac): il telefono o il Mac propone le password di Safe nei
// campi di accesso di tutte le app e dei siti. Il servizio del sistema non puo' aprire il caveau: mentre Safe e' sbloccata,
// la pagina passa all'app l'elenco delle voci di accesso, e l'app lo chiude con una chiave del chip sicuro che si apre solo
// con l'impronta o il volto (la stessa protezione dello sblocco con l'impronta). L'app lo tiene solo se il riempimento e'
// acceso nelle impostazioni del sistema; spegnendolo, uscendo o cancellando il caveau l'elenco sparisce.
import * as safe from "./engine.ts";
import { b64 } from "../../core/crypto.ts";
import { APP, native } from "./app.ts";
import type { Item, Passkey } from "./types.ts";
import { emptyItem, host } from "./util.ts";
import { luogo } from "./siti.ts";

/** Una voce come la vede il servizio di riempimento: niente note, allegati o cronologia. */
export interface Cred { id: string; title: string; username: string; password: string; /** domini, o app Android (androidapp://com.esempio) */ sites: string[]; /** quelli che valgono anche su una pagina http */ http: string[]; totp?: string; passkeys?: Passkey[]; /** in una cassaforte di sola lettura: l'estensione non propone di aggiornarla */ ro?: boolean }
export interface AutofillState { supported: boolean; enabled: boolean; why?: string; /** l'elenco c'e' (iPhone, iPad e Mac) */ present?: boolean }

/** Le app che lo sanno fare lo dicono in safeApp.autofill. */
export const AUTOFILL = !!(APP as { autofill?: boolean } | null)?.autofill;

/** iPhone, iPad e Mac: l'estensione crea e usa passkey, e salva password nuove. Su Android il servizio di riempimento non le tratta. */
export const APPLE = AUTOFILL && (APP?.platform ?? "mac") !== "android";

export function creds(): Cred[] {
  const out: Cred[] = [], rw = new Set(safe.writable().map((v) => v.id));
  for (const e of safe.getState().items.values()) {
    const d = e.data;
    if (d.trashedAt || d.type !== "login" || !(d.password || d.username || (APPLE && d.passkeys?.length))) continue;
    const at = (d.urls ?? []).map((u) => (/^androidapp:\/\//i.test(u) ? { h: u.toLowerCase(), p: false } : luogo(u))).filter((x) => x !== null);
    const sites = [...new Set(at.map((x) => x.h))], http = [...new Set(at.filter((x) => x.p).map((x) => x.h))];
    out.push({ id: e.id, title: d.title, username: d.username ?? "", password: d.password ?? "", sites, http, ...(d.totp ? { totp: d.totp } : {}), ...(APPLE && d.passkeys?.length ? { passkeys: d.passkeys } : {}), ...(rw.has(e.vault) ? {} : { ro: true }) });
  }
  return out;
}

// ---------- cio' che nasce nell'estensione: passkey e password nuove ----------
interface Arrival { id: string; at: number; target?: string; title: string; username: string; password?: string; url: string; passkey?: Passkey }
let taking: Promise<void> | null = null;
/** Le prende, le salva come voci e solo dopo le toglie dall'app: se qualcosa si interrompe si riprende da capo senza doppioni. */
export function takeArrivals(): Promise<void> { return (taking ??= take().finally(() => { taking = null; })); }
async function take() {
  if (!APPLE || safe.getState().phase !== "open") return;
  const seed = b64(await safe.arrivalSeed()), list = JSON.parse(await native<string>("riempimento-arrivi", { seed })) as Arrival[];
  const made = new Map<string, string>(); // una voce nata li' puo' essere gia' il bersaglio di un arrivo dopo
  for (const a of list) {
    const s = safe.getState(); if (s.phase !== "open") return;
    const rw = new Set(safe.writable().map((v) => v.id)), all = [...s.items.values()].filter((e) => !e.data.trashedAt && e.data.type === "login"), k = a.passkey, site = host(a.url);
    // gia' salvato: l'app era stata chiusa prima di toglierlo
    const twin = k ? all.find((e) => e.data.passkeys?.some((p) => p.id === k.id)) : all.find((e) => e.data.password === a.password && (e.data.urls ?? []).some((u) => host(u) === site) && (!a.username || !e.data.username || e.data.username === a.username));
    const cur = twin ?? all.find((e) => e.id === (made.get(a.target ?? "") ?? a.target) && rw.has(e.vault));
    if (twin && (k || twin.data.username || !a.username || !rw.has(twin.vault))) made.set(a.id, twin.id);
    else if (cur) {
      const d = cur.data, urls = d.urls?.filter(Boolean) ?? [];
      await safe.save(cur.vault, cur.id, { ...d, username: d.username || a.username, ...(a.password ? { password: a.password } : {}), urls: urls.length || !a.url ? d.urls : [a.url],
        ...(k ? { passkeys: [...(d.passkeys ?? []).filter((p) => !(p.rpId === k.rpId && p.user === k.user)), k] } : {}) }, cur);
      made.set(a.id, cur.id);
    } else {
      const vault = s.vaults.find((v) => v.kind === "personal" && rw.has(v.id)) ?? safe.writable()[0]; if (!vault) return;
      const d: Item = { ...emptyItem("login"), title: a.title, username: a.username, password: a.password ?? "", urls: [a.url], ...(k ? { passkeys: [k] } : {}) };
      made.set(a.id, await safe.save(vault.id, null, d));
    }
    if (safe.getState().phase !== "open" && !safe.getState().items.has(made.get(a.id)!)) return;
    await native("riempimento-arrivati", { ids: [a.id] });
  }
}

let wired = false, timer = 0, last = "";
/** Una volta sola: a ogni cambiamento delle voci, con il caveau aperto, l'elenco dell'app si aggiorna (dopo un attimo di calma). */
export function wireAutofill() {
  if (wired || !AUTOFILL) return; wired = true;
  let items: unknown = null, tries = 0, again = 0;
  const push = (wait = 800) => {
    clearTimeout(timer);
    timer = window.setTimeout(async () => {
      // prima gli arrivi: l'elenco nuovo sostituisce quello dell'estensione, che una passkey appena nata ce l'ha gia'
      await takeArrivals().catch((e) => console.error(e));
      if (safe.getState().phase !== "open") return;
      const list = creds(), sig = JSON.stringify(list);
      if (sig === last) return;
      last = sig;
      // rifiutato (Safe non e' ancora il fornitore scelto, impronta non disponibile): la prossima volta si riprova. E anche da
      // sola per un po': appena aggiornata, l'app si apre prima che il sistema abbia ripreso la sua estensione
      const no = () => { last = ""; clearTimeout(again); if (tries < 6) again = window.setTimeout(() => push(0), 5000 * 2 ** tries++); };
      void send(list).then((ok) => { if (ok === false) no(); else tries = 0; }).catch(no);
    }, wait);
  };
  // l'elenco puo' mancare anche se nessuna voce e' cambiata: Safe scelta nelle impostazioni del sistema dopo lo sblocco, o tolto dall'estensione
  const mend = async () => { const n = await autofillState(); if (n.supported && n.enabled && (n.present === false || !last) && safe.getState().phase === "open") { last = ""; push(0); } };
  // tornando in Safe dopo aver creato una passkey altrove
  document.addEventListener("visibilitychange", () => { if (!document.hidden && safe.getState().phase === "open") void takeArrivals().then(mend).catch((e) => console.error(e)); });
  safe.subscribe(() => {
    const s = safe.getState();
    // allo sblocco si manda sempre, anche se nessuna voce e' cambiata, e subito: chi apre Safe solo per questo torna indietro dopo un attimo
    if (s.phase === "open" && s.items !== items) { const first = items === null; items = s.items; push(first ? 0 : 800); }
    if (s.phase !== "open") { items = null; last = ""; tries = 0; clearTimeout(again); }
  });
  if (safe.getState().phase === "open") { items = safe.getState().items; push(); }
}
const send = async (list: Cred[]) => native<boolean>("riempimento", { list, ...(APPLE ? { seed: b64(await safe.arrivalSeed()) } : {}) });
/** Ricalcola e manda subito (dopo averlo acceso nelle impostazioni del sistema). */
export const refreshAutofill = () => { last = ""; if (safe.getState().phase === "open") return send(creds()); return Promise.resolve(); };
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
