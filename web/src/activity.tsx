// Attivita' dell'account e registro: le ultime poche righe dove servono, tutte in una pagina loro divise per giorno.
import { useState } from "react";
import { dateTime, lang, t } from "./i18n.ts";
import { WARN } from "./notice-text.ts";
import { Btn, Icon } from "./ui.tsx";
import type { Notice } from "./engine.ts";

export type Event = { id: number; at: number; action: string; ip?: string | null; detail?: string | null; device?: string | null; actor?: string | null; target?: string | null; fresh?: boolean };
export const ACTIONS_BAD = /fallito|errato|negato/;

/** Un elenco solo dalle due fonti del server. Gli avvisi hanno posti riservati (tanti tentativi falliti non nascondono un accesso riuscito)
 *  e si vedono anche offline; il registro ha anche quello fatto da questo dispositivo. Il numero e' lo stesso nelle due liste. */
export function merge(audit: Event[], notices: Notice[], seen: number): Event[] {
  const all = new Map<number, Event>();
  for (const n of notices) all.set(Number(n.id), { id: Number(n.id), at: n.at, action: n.kind, ip: n.ip, detail: n.detail ?? null, device: n.device ?? null, fresh: n.id > seen });
  for (const a of audit) { const n = all.get(Number(a.id)); all.set(Number(a.id), { ...a, device: a.device ?? n?.device ?? null, fresh: n?.fresh }); }
  return [...all.values()].sort((a, b) => b.id - a.id);
}
/** Righe uguali una dopo l'altra diventano una sola con il conto: si vede l'ultima. */
export function squeeze(rows: Event[]): (Event & { n: number })[] {
  const out: (Event & { n: number })[] = [];
  for (const r of rows) { const p = out.at(-1); if (p && p.action === r.action && p.detail === r.detail && p.device === r.device && p.ip === r.ip && p.actor === r.actor && p.target === r.target) { p.n++; p.fresh ||= r.fresh; } else out.push({ ...r, n: 1 }); }
  return out;
}
const HIDE = new Set(["owner", "editor", "reader", "admin", "user"]);
const time = (at: number) => new Date(at).toLocaleTimeString(lang, { hour: "2-digit", minute: "2-digit" });
const day = (at: number) => { const d = new Date(at), now = new Date(), y = new Date(now); y.setDate(now.getDate() - 1); const s = (x: Date) => x.toDateString(); return s(d) === s(now) ? t("Oggi", "Today") : s(d) === s(y) ? t("Ieri", "Yesterday") : d.toLocaleDateString(lang, { weekday: "long", day: "numeric", month: "long", ...(d.getFullYear() === now.getFullYear() ? {} : { year: "numeric" as const }) }); };

function Line({ e, n = 1, names, who, short }: { e: Event; n?: number; names: Record<string, string>; who?: boolean; short?: boolean }) {
  const how = e.detail === "passkey" ? t(" con passkey", " with a passkey") : e.detail === "password" ? t(" con password", " with a password") : e.detail && !HIDE.has(e.detail) ? `: ${e.detail}` : "";
  return <li className={WARN.has(e.action) || ACTIONS_BAD.test(e.action) ? "is-bad" : ""}>
    <span>{names[e.action] ?? e.action}{how}{e.target ? ` · ${e.target}` : ""}{n > 1 ? <em className="ev__n" aria-label={t(`${n} volte`, `${n} times`)}>{n}</em> : null}{e.fresh ? <i className="dot" role="img" aria-label={t("Nuovo", "New")} /> : null}</span>
    <small>{[who ? e.actor : null, e.device, e.ip].filter(Boolean).join(" · ")}</small>
    <time dateTime={new Date(e.at).toISOString()}>{short ? time(e.at) : dateTime(e.at)}</time></li>;
}
/** Le ultime righe e, se ce ne sono altre, il pulsante per la pagina intera. */
export function Latest({ rows, names, who, max = 5, all }: { rows: Event[]; names: Record<string, string>; who?: boolean; max?: number; all: () => void }) {
  const few = squeeze(rows).slice(0, max), shown = few.reduce((a, x) => a + x.n, 0);
  return <><ul className="ev">{few.map((e) => <Line key={e.id} e={e} n={e.n} names={names} who={who} />)}</ul>{rows.length > shown || few.some((x) => x.n > 1) ? <More n={rows.length} go={all} /> : null}</>;
}
export const More = ({ n, go }: { n: number; go: () => void }) => <button type="button" className="more" onClick={go}><span>{t("Vedi tutto", "See all")}</span><span className="n">{n}</span><Icon name="right" size={16} /></button>;
/** Tutte, divise per giorno; di un registro lungo si disegna un pezzo per volta. */
export function AllEvents({ rows, names, who }: { rows: Event[]; names: Record<string, string>; who?: boolean }) {
  const [max, setMax] = useState(60), days: { d: string; l: Event[] }[] = [];
  for (const e of rows.slice(0, max)) { const d = day(e.at); if (days.at(-1)?.d === d) days.at(-1)!.l.push(e); else days.push({ d, l: [e] }); }
  return <section className="card">{days.map((g) => <div className="ev__day" key={g.d}><h3>{g.d}</h3><ul className="ev">{g.l.map((e) => <Line key={e.id} e={e} names={names} who={who} short />)}</ul></div>)}
    {rows.length > max ? <Btn sm className="ev__more" onClick={() => setMax(max + 60)}>{t("Mostrane altre", "Show more")}</Btn> : null}</section>;
}
