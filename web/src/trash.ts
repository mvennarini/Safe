// Il cestino si svuota da solo: qui solo i conti, senza stato ne' rete, per poterli provare.
import type { Item } from "./types.ts";

/** Giorni scelti per le voci solo proprie (0 = mai); `since` e `shared` dicono da quando si conta, cosi' accendere o cambiare la regola non cancella niente all'improvviso. */
export interface TrashRule { days: number; since: number; shared: number }
export const TRASH_DAYS = [7, 30, 90, 0], DEFAULT_DAYS = 30;
/** Nelle casseforti condivise il termine e' uguale per tutti: la scelta di uno non accorcia il tempo degli altri. */
export const SHARED_DAYS = 30;
const DAY = 864e5;

/** Quando una voce del cestino si elimina da sola; null = mai. Senza una regola salvata si conta da adesso. */
export function goesAt(d: Pick<Item, "trashedAt">, shared: boolean, rule: TrashRule | undefined, now = Date.now()): number | null {
  if (!d.trashedAt) return null;
  const days = shared ? SHARED_DAYS : (rule?.days ?? DEFAULT_DAYS); if (!(days > 0)) return null;
  return Math.max(d.trashedAt, (shared ? rule?.shared : rule?.since) ?? now) + days * DAY;
}
/** Giorni di calendario che mancano: 0 = oggi, 1 = domani. */
export function daysLeft(at: number, now = Date.now()): number {
  const day = (ms: number) => { const x = new Date(ms); return Date.UTC(x.getFullYear(), x.getMonth(), x.getDate()); };
  return Math.max(0, Math.round((day(at) - day(now)) / DAY));
}
/** Scaduta davvero: devono essere d'accordo l'orologio del dispositivo e quello del server. Se il server non lo dice, non si elimina. */
export const isDue = (at: number | null, now: number, server: number | null) => at !== null && server !== null && at <= Math.min(now, server);
