// Nelle app installate a mano: una volta al giorno si chiede se e' uscita una versione nuova (server/versioni.ts) e, se si',
// lo si dice. Non si scarica e non si installa niente da qui. Sull'iPhone no: li' le versioni arrivano dall'App Store.
import { useSyncExternalStore } from "react";
import { APP } from "./app.ts";
import { t } from "./i18n.ts";
import * as safe from "./engine.ts";
import { newer, pick } from "./versions.ts";

/** Sempre questa pagina, mai un indirizzo arrivato dalla rete. */
export const DOWNLOAD = "https://github.com/mvennarini/Safe/releases/latest";
export const UPDATES = !!APP && APP.platform !== "ios" && /^\d+\.\d+\.\d+$/.test(APP.version ?? "");
export const VERSION = APP?.version ?? "";
interface Saved { off?: boolean; at?: number; tried?: number; v?: string; security?: boolean; /** avviso rimandato: fino a quando, e per quale versione */ later?: { v: string; until: number } }
const KEY = "safe-aggiornamenti", DAY = 86400e3;
const read = (): Saved => { try { const x = JSON.parse(localStorage.getItem(KEY) ?? "{}"); return x && typeof x === "object" ? x : {}; } catch { return {}; } };
let now = read(); const subs = new Set<() => void>();
const save = (p: Partial<Saved>) => { now = { ...now, ...p }; try { localStorage.setItem(KEY, JSON.stringify(now)); } catch { /* senza spazio si richiede piu' tardi */ } for (const f of subs) f(); };

/** Chiede adesso. Torna true se c'e' una versione nuova. */
export async function checkNow(): Promise<boolean> {
  save({ tried: Date.now() });
  const r = await safe.call<{ releases: { v: string; security: boolean }[] }>("GET", "/aggiornamento").catch(() => { throw safe.fail(t("GitHub non risponde: forse manca la rete o qualcosa la blocca. Riprova più tardi.", "GitHub is not responding: the network may be missing or something is blocking it. Try again later.")); });
  const p = pick(r.releases, VERSION);
  save({ at: Date.now(), v: p?.v, security: p?.security }); return !!p;
}
/** Una volta al giorno; se la rete manca si riprova dopo tre ore. */
export function watchUpdates(): () => void {
  if (!UPDATES) return () => {};
  const due = () => { const at = Date.now(), old = (x: number | undefined, ms: number) => !x || x > at || at - x > ms; if (!now.off && old(now.at, DAY) && old(now.tried, DAY / 8)) void checkNow().catch(() => {}); };
  const first = setTimeout(due, 4000), i = setInterval(due, 3600e3); return () => { clearTimeout(first); clearInterval(i); };
}
export const setUpdates = (on: boolean) => save(on ? { off: false } : { off: true, v: undefined, security: undefined, at: undefined, tried: undefined, later: undefined });
/** "Piu' tardi": una settimana, un giorno se corregge problemi di sicurezza. Una versione ancora piu' nuova si mostra subito. */
export const later = () => { if (now.v) save({ later: { v: now.v, until: Date.now() + (now.security ? 1 : 7) * DAY } }); };
export function useUpdate() {
  const s = useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => now);
  // aggiornata l'app, quello che si sapeva prima non vale piu'
  const v = UPDATES && !s.off && s.v && newer(s.v, VERSION) ? s.v : null;
  return { on: !s.off, v, security: !!s.security, at: s.at, hidden: !!s.later && s.later.v === v && s.later.until > Date.now() };
}
