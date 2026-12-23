import { createPortal } from "react-dom";
// Pezzi comuni dell'interfaccia.
import { MARK, WORD, type Dot } from "./logo.ts";
import { DotSecret, DotText } from "./dotfield.tsx";
import { createContext, Fragment, memo, useContext, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type ButtonHTMLAttributes, type CSSProperties, type ReactNode } from "react";
import { encode } from "uqr";
import { cipher } from "./cipher.ts";
import * as engine from "./engine.ts";
import { t } from "./i18n.ts";
import { copy, guesses, level, levelName } from "./util.ts";
import type { Entry, Vault } from "./types.ts";

export const useSafe = () => useSyncExternalStore(engine.subscribe, engine.getState);
// i primi otto restano in quest'ordine: cartelle e casseforti salvano l'indice. Dal 21/12/2026 (Michele) molti di piu',
// in file da tono a tono, e in piu' un colore scritto a mano come codice HEX, salvato come stringa "#rrggbb".
export const COLORS = ["#c9cdd1", "#7fa7e0", "#d98a6a", "#e0c27f", "#8fc79a", "#e08fa8", "#a7b8e8", "#c7a98a",
  "#e06c6c", "#e8a05c", "#f0d264", "#b5d36a", "#5fbf8a", "#4fc1b8", "#5ab3e0", "#6f8fe8", "#9a7fe0", "#c97fd8", "#e07fc0", "#ee8f8f",
  "#a84848", "#b8743a", "#b89a3e", "#6e9a48", "#3e8a6a", "#2f8a86", "#3a7fb0", "#4a5fb8", "#6e52b0", "#9a4fa8", "#b04f86", "#8a8f96"];
const HEX = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;
/** Il colore da disegnare: un indice della tavolozza o un codice HEX. */
export const paint = (c?: number | string): string | undefined => c === undefined || c === null ? undefined : typeof c === "string" ? (HEX.test(c) ? c : undefined) : COLORS[c];
/** "#abc", "abc", "AABBCC" diventano "#aabbcc"; altrimenti null. */
export const toHex = (v: string): string | null => { const m = HEX.exec(v.trim()); if (!m) return null; const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join("") : m[1]; return `#${h.toLowerCase()}`; };
export const css = (v: Record<string, string | number>) => v as CSSProperties;

const I = {
  vault: <><rect x="3.5" y="4" width="17" height="15" rx="3" /><circle cx="12" cy="11.5" r="3.4" /><path d="M12 8.1V6.6M15.4 11.5h1.5M12 14.9v1.5M8.6 11.5H7.1M7 19v1.5M17 19v1.5" /></>,
  gen: <><path d="M12 3.5 13.8 9l5.7 2-5.7 2L12 18.500l-1.800-5.500L4.500 11l5.700-2z" /><path d="M19 3.500v3M20.500 5h-3M5 17.500v3M6.500 19h-3" /></>,
  health: <><path d="M12 3.500 19 6v5.500c0 4.300-2.900 7.500-7 9-4.100-1.500-7-4.700-7-9V6z" /><path d="M8.500 12h2l1.300-2.600 1.700 4.400 1-1.800h1.500" /></>,
  people: <><circle cx="9" cy="8.500" r="3" /><path d="M3.500 19c.6-3 2.800-4.800 5.500-4.800s4.900 1.800 5.500 4.800" /><path d="M15.500 6a3 3 0 0 1 0 5.600M17.500 14.600c1.600.6 2.700 2.100 3 4.400" /></>,
  settings: <><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" /></>,
  admin: <><path d="M4 20V9l8-5 8 5v11" /><path d="M9 20v-5h6v5M9 10.500h.01M15 10.500h.01" /></>,
  lock: <><rect x="5" y="10.500" width="14" height="9.500" rx="2.500" /><path d="M8 10.500V8a4 4 0 0 1 8 0v2.500M12 14.500v2" /></>,
  copy: <><rect x="8.500" y="8.500" width="11" height="11" rx="2.500" /><path d="M15.500 8.500V7A2.500 2.500 0 0 0 13 4.500H7A2.500 2.500 0 0 0 4.500 7v6A2.500 2.500 0 0 0 7 15.500h1.500" /></>,
  check: <path d="m5 12.500 4.500 4.500L19 7.500" />, plus: <path d="M12 5v14M5 12h14" />, minus: <path d="M5 12h14" />, x: <path d="m6 6 12 12M18 6 6 18" />, back: <path d="m14 6-6 6 6 6" />, right: <path d="m10 6 6 6-6 6" />,
  eye: <><path d="M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12z" /><circle cx="12" cy="12" r="2.800" /></>,
  eyeoff: <><path d="M4 4l16 16M9.800 5.800A9 9 0 0 1 12 5.500c6 0 9.500 6.500 9.500 6.500a16 16 0 0 1-2.900 3.600M6.300 7.600A15.500 15.500 0 0 0 2.500 12S6 18.500 12 18.500a9 9 0 0 0 4-.9" /></>,
  search: <><circle cx="11" cy="11" r="6.500" /><path d="m16 16 4.500 4.500" /></>, star: <path d="m12 4 2.400 5 5.500.700-4 3.800 1 5.500-4.900-2.700L7.100 19l1-5.500-4-3.800L9.600 9z" />,
  trash: <path d="M5 7h14M10 7V4.500h4V7M7 7l.8 12.500h8.400L17 7M10.200 10.500v5.500M13.800 10.500v5.500" />, edit: <><path d="M5 19l.8-3.800L16 5l3 3L8.800 18.200z" /><path d="m14 7 3 3" /></>,
  share: <><circle cx="18" cy="5.500" r="2.500" /><circle cx="6" cy="12" r="2.500" /><circle cx="18" cy="18.500" r="2.500" /><path d="m8.200 10.800 7.600-4M8.200 13.200l7.600 4" /></>,
  refresh: <><path d="M19.500 12a7.500 7.500 0 1 1-2.200-5.300L19.500 9" /><path d="M19.500 4.500V9H15" /></>,
  login: <><circle cx="8" cy="14" r="4" /><path d="m11 11 8.500-8.500M16 6l3 3" /></>, card: <><rect x="3" y="5.500" width="18" height="13" rx="2.500" /><path d="M3 10h18M7 15h3" /></>, note: <><path d="M6 4h8l4 4v12H6z" /><path d="M9 11h6M9 14.500h6" /></>, wifi: <><path d="M3.500 9.500a12.500 12.500 0 0 1 17 0M6.500 13a8 8 0 0 1 11 0M9.500 16.200a3.800 3.800 0 0 1 5 0" /><path d="M12 19.200h.01" /></>,
  finger: <><path d="M7 18.500c.8-2 1-4 1-6.300a4 4 0 0 1 8 0c0 2.800-.3 5-1.200 7.300" /><path d="M12 12.200c0 3.300-.4 5.800-1.500 8.300M4.800 15.500c.4-1.200.5-2.200.5-3.400a6.700 6.700 0 0 1 11-5.100M18.700 11c.2 2.600 0 4.800-.5 7" /></>,
  folder: <path d="M3.5 7.5A2 2 0 0 1 5.5 5.5h4l2 2.2h7a2 2 0 0 1 2 2v7.8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" />, folderplus: <><path d="M3.5 7.5A2 2 0 0 1 5.5 5.5h4l2 2.2h7a2 2 0 0 1 2 2v7.8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" /><path d="M12 11v5M9.5 13.5h5" /></>,
  identity: <><rect x="3" y="5" width="18" height="14" rx="2.5" /><circle cx="9" cy="11" r="2.2" /><path d="M5.8 16.2c.5-1.6 1.7-2.5 3.2-2.5s2.7.9 3.2 2.5M14.5 10h3.5M14.5 13.5h3.5" /></>,
  document: <><path d="M7 3.5h7l4 4v13H7a1.5 1.5 0 0 1-1.5-1.5V5A1.5 1.5 0 0 1 7 3.5z" /><path d="M14 3.5v4h4" /><circle cx="11.5" cy="12.5" r="2" /><path d="M8.8 17.5c.5-1.2 1.5-1.8 2.7-1.8s2.2.6 2.7 1.8" /></>,
  bank: <><path d="M3.5 9.5 12 4.5l8.5 5M5 9.5v8M9.5 9.5v8M14.5 9.5v8M19 9.5v8M3.5 19.5h17" /></>,
  server: <><rect x="4" y="4" width="16" height="6.5" rx="1.8" /><rect x="4" y="13.5" width="16" height="6.5" rx="1.8" /><path d="M7.5 7.2h.01M7.5 16.8h.01M11 7.2h5.5M11 16.8h5.5" /></>,
  database: <><ellipse cx="12" cy="6" rx="7" ry="2.5" /><path d="M5 6v12c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5V6M5 12c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5" /></>,
  ssh: <><rect x="3" y="4.5" width="18" height="15" rx="2.5" /><path d="m7 10 3 2.5L7 15M12.5 15.5h4.5" /></>,
  api: <path d="m8.5 7-5 5 5 5M15.5 7l5 5-5 5M13.5 5l-3 14" />,
  license: <><circle cx="12" cy="9.5" r="5.5" /><path d="m9 14.2-1.5 6.3L12 18l4.5 2.5-1.5-6.3M12 7.2v4.6M9.7 9.5h4.6" /></>,
  globe: <><circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17M12 3.5c2.3 2.4 3.4 5.2 3.4 8.5s-1.1 6.1-3.4 8.5c-2.3-2.4-3.4-5.2-3.4-8.5S9.7 5.9 12 3.5z" /></>,
  mail: <><rect x="3" y="5.5" width="18" height="13" rx="2.5" /><path d="m3.8 7 8.2 6 8.2-6" /></>,
  dial: <><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="3.2" /><path d="M12 3.5v2.2M20.5 12h-2.2M12 20.5v-2.2M3.5 12h2.2" /></>,
  home: <><path d="M4 11 12 4.5l8 6.5" /><path d="M6 9.5v10h12v-10M10 19.5v-5h4v5" /></>,
  work: <><rect x="3" y="7.5" width="18" height="12" rx="2.5" /><path d="M8.5 7.5V5.5a1.5 1.5 0 0 1 1.5-1.5h4a1.5 1.5 0 0 1 1.5 1.5v2M3 12.5h18" /></>,
  cart: <><path d="M3.5 4.5h2.2l2 10.5h10.5l2-7.5H6.6" /><circle cx="9" cy="19" r="1.3" /><circle cx="17" cy="19" r="1.3" /></>,
  game: <><path d="M7 8h10a4 4 0 0 1 4 4.4l-.5 3.6a2.5 2.5 0 0 1-4.3 1.3L14.5 15h-5l-1.7 2.3A2.5 2.5 0 0 1 3.5 16L3 12.4A4 4 0 0 1 7 8z" /><path d="M8 10.5v3M6.5 12h3M15.5 11.5h.01M17.5 13h.01" /></>,
  music: <><path d="M9 18V5.5l11-2V16" /><circle cx="6.5" cy="18" r="2.5" /><circle cx="17.5" cy="16" r="2.5" /></>,
  film: <><rect x="3.5" y="4.5" width="17" height="15" rx="2" /><path d="M7.5 4.5v15M16.5 4.5v15M3.5 9h4M3.5 15h4M16.5 9h4M16.5 15h4" /></>,
  cloud: <path d="M7 18.5a4.5 4.5 0 0 1-.6-9A6 6 0 0 1 18 9.5a4.5 4.5 0 0 1-.5 9z" />,
  phone: <><rect x="6.5" y="2.5" width="11" height="19" rx="2.5" /><path d="M11 18.5h2" /></>,
  shield: <path d="M12 3.5 19 6v5.5c0 4.3-2.9 7.5-7 9-4.1-1.5-7-4.7-7-9V6z" />,
  car: <><path d="M4.5 16.5v-4l2-5h11l2 5v4z" /><path d="M4.5 12.5h15M4.5 16.5v2h2.5v-2M17 16.5v2h2.5v-2" /><circle cx="8" cy="14.5" r=".6" /><circle cx="16" cy="14.5" r=".6" /></>,
  plane: <path d="M10.5 13.5 4 11l1-1.5 7 .5 4.5-5a1.8 1.8 0 0 1 2.5 2.5l-5 4.5.5 7L13 20l-2.5-6.5L7 16.5l.5 2L6 19.5 4.5 16 1 14.5 2 13l2 .5z" />,
  heart: <path d="M12 19.5S4 15 4 9.5A4 4 0 0 1 12 7a4 4 0 0 1 8 2.5c0 5.5-8 10-8 10z" />,
  school: <><path d="m2.5 9 9.5-4.5L21.5 9 12 13.5z" /><path d="M6.5 11v5c1.5 1.5 3.5 2.2 5.5 2.2s4-.7 5.5-2.2v-5M21.5 9v5" /></>,
  health2: <><rect x="4" y="4" width="16" height="16" rx="3" /><path d="M12 8v8M8 12h8" /></>,
  seal: <><path d="M13.500 3.500H7a1.500 1.500 0 0 0-1.500 1.500v14A1.500 1.500 0 0 0 7 20.500h10a1.500 1.500 0 0 0 1.500-1.500V8.500z" /><path d="M13.500 3.500v5h5" /><circle cx="12" cy="13" r="1.600" /><path d="M12 14.600v2.600" /></>,
  attach: <path d="m19 11.5-7 7a4.6 4.6 0 0 1-6.5-6.5l7.5-7.5a3 3 0 0 1 4.3 4.3l-7.4 7.4a1.5 1.5 0 0 1-2.1-2.1l6.7-6.7" />,
  link: <><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" /><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" /></>,
  clock: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>,
  filter: <path d="M4 6h16l-6.2 7.2v5.3l-3.6 1.8v-7.1z" />,
  sort: <path d="M7 4.5v15M3.5 16 7 19.5 10.5 16M17 19.5v-15M13.5 8 17 4.5 20.5 8" />,
  more: <><circle cx="5.5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="18.5" cy="12" r="1" /></>,
  tag: <><path d="M3.5 11.5V4.5h7l9 9-7 7z" /><circle cx="7.8" cy="8.8" r="1.3" /></>,
  travel: <><rect x="4" y="7.5" width="16" height="12" rx="2.5" /><path d="M9 7.5V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2.5M9 11v5M15 11v5" /></>,
  qr: <><rect x="4" y="4" width="6" height="6" rx="1" /><rect x="14" y="4" width="6" height="6" rx="1" /><rect x="4" y="14" width="6" height="6" rx="1" /><path d="M14 14h2v2M20 14v.01M14 20h.01M17 17h3v3h-3z" /></>,
  move: <><path d="M3.5 7.5A2 2 0 0 1 5.5 5.5h4l2 2.2h7a2 2 0 0 1 2 2v7.8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" /><path d="M9 13.5h6M12.5 11l2.5 2.5-2.5 2.5" /></>,
  select: <><rect x="3.5" y="3.5" width="17" height="17" rx="4" /><path d="m8 12 3 3 5-6" /></>,
  image: <><rect x="3.5" y="4.5" width="17" height="15" rx="2.5" /><circle cx="9" cy="10" r="1.8" /><path d="m4 17.5 5-4.5 3.5 3 3-2.5 4.5 4" /></>,
  upload: <path d="M12 16V5M7.5 9 12 4.5 16.5 9M5 19.5h14" />,
  calendar: <><rect x="3.5" y="5" width="17" height="15" rx="2.5" /><path d="M3.5 10h17M8 3v4M16 3v4" /></>,
  recent: <><path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3L4.5 9" /><path d="M4.5 4.5V9H9M12 8v4l2.5 2" /></>,
  chev: <path d="m9 6 6 6-6 6" />, menu: <path d="M4 7h16M4 12h16M4 17h10" />,
  out: <><path d="M14 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4" /><path d="m10 8-4 4 4 4M6 12h10" /></>, open: <path d="M10 5H5v14h14v-5M13.500 4.500h6v6M19 5l-8.500 8.500" />, down: <path d="M12 4v11M7.500 11 12 15.500 16.500 11M5 19.500h14" />, up: <path d="M12 16V5M7.500 9 12 4.500 16.500 9M5 19.500h14" />, device: <><rect x="4" y="5" width="16" height="10.500" rx="2" /><path d="M2.500 19h19" /></>, key: <><circle cx="8" cy="12" r="4" /><path d="M12 12h9M18 12v3M15 12v2" /></>, warn: <><path d="M12 4 21 19.500H3z" /><path d="M12 10v4.500M12 17h.01" /></>,
};
export type IconName = keyof typeof I;
export const Icon = ({ name, size = 20 }: { name: IconName; size?: number }) => <svg className="ico" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{I[name]}</svg>;
/** Il segno di Safe: la nuvola di particelle attorno alla serratura (mark--live: respira piano). Disegno in logo.ts. */
const LogoDots = memo(({ d }: { d: Dot[] }) => <g fill="currentColor">{d.map(([x, y, r, o], i) => <circle key={i} cx={x} cy={y} r={r} opacity={o < 1 ? o : undefined} />)}</g>);
export const Mark = ({ size = 30, live = false }: { size?: number; live?: boolean }) => <svg className={`mark${live ? " mark--live" : ""}`} width={size} height={size} viewBox={MARK.viewBox} aria-hidden="true"><LogoDots d={MARK.dots} /></svg>;
/** La scritta intera: nuvola e "Safe" a puntini. `size` e' l'altezza in rem. */
export const Wordmark = ({ size = 2 }: { size?: number }) => <svg className="mark mark--word" style={css({ height: `${size}rem`, width: "auto" })} viewBox={WORD.viewBox} role="img" aria-label="Safe"><LogoDots d={WORD.dots} /></svg>;
export const Ambient = () => <div className="amb" aria-hidden="true"><div className="amb__blob amb__blob--a" /><div className="amb__blob amb__blob--b" /><div className="amb__blob amb__blob--c" /><div className="amb__grid" /><div className="amb__spot" /><div className="amb__grain" /></div>;
export function Title({ children, as: Tag = "h1" }: { children: string; as?: "h1" | "h2" }) {
  const w = children.split(/\s+/).filter(Boolean);
  return <Tag className="rise" aria-label={children}>{w.map((x, i) => <Fragment key={i}><span className="rise__w" aria-hidden="true"><span style={css({ "--i": i })}>{x}</span></span>{i < w.length - 1 ? " " : null}</Fragment>)}</Tag>;
}
export function View({ title, lead, actions, children, className = "", back }: { title: string; lead?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; back?: { label: string; go: () => void } }) {
  return <div className={`view ${className}`}><header className="view__head"><div className="view__titles">{back ? <button type="button" className="textbtn view__back" onClick={back.go}><Icon name="back" size={16} />{back.label}</button> : null}<Title>{title}</Title>{lead ? <p className="view__lead">{lead}</p> : null}</div>{actions ? <div className="view__actions">{actions}</div> : null}</header>{children}</div>;
}
export function Btn({ kind = "ghost", icon, busy, sm, children, className = "", ...p }: { kind?: "primary" | "ghost" | "danger"; icon?: IconName; busy?: boolean; sm?: boolean } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" {...p} disabled={p.disabled || busy} aria-busy={busy} className={`btn btn--${kind}${sm ? " btn--sm" : ""} ${className}`}>{busy ? <span className="spin" aria-hidden="true" /> : icon ? <Icon name={icon} size={18} /> : null}{children}</button>;
}
/** Il pulsante principale in cima a ogni pagina, sempre nello stesso posto (.pagehead): si cambia qui e cambia ovunque. */
export const PageAction = (p: ButtonHTMLAttributes<HTMLButtonElement>) => <Btn sm kind="primary" icon="plus" {...p} />;
export const IconBtn = ({ icon, label, className = "", ...p }: { icon: IconName; label: string } & ButtonHTMLAttributes<HTMLButtonElement>) => <button type="button" aria-label={label} data-tip={label} {...p} className={`icobtn ${className}`}><Icon name={icon} size={18} /></button>;
/** Dentro le schermate d'accesso anche email e testo sono scritti a puntini (dotfield.tsx). */
export const DotCtx = createContext(false);
export function Field({ label, hint, error, children, ...p }: { label: string; hint?: ReactNode; error?: string; children?: ReactNode } & React.InputHTMLAttributes<HTMLInputElement>) {
  const id = useId(), [show, setShow] = useState(false), [sel, setSel] = useState<[number, number]>([0, 0]), [focus, setFocus] = useState(false), gate = useContext(DotCtx);
  const secret = p.type === "password", dots = !children && (secret || (gate && (!p.type || p.type === "text" || p.type === "email"))), value = String(p.value ?? "");
  const track = (e: React.SyntheticEvent<HTMLInputElement>) => { const el = e.currentTarget; setSel([el.selectionStart ?? el.value.length, el.selectionEnd ?? el.value.length]); };
  // un type="email" non dice dov'e' il cursore: a puntini diventa un campo di testo con la tastiera dell'email
  const type = secret ? (show ? "text" : "password") : dots && p.type === "email" ? "text" : p.type;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className={`field__box${dots ? " df" : ""}${dots && value ? " has-v" : ""}`}>{children ?? <input id={id} aria-invalid={!!error} aria-describedby={hint || error ? `${id}h` : undefined} autoCapitalize="none" autoCorrect="off" spellCheck={false} {...p} type={type} inputMode={dots && p.type === "email" ? "email" : p.inputMode}
          className={`${p.className ?? ""}${secret ? " has-eye" : ""}${dots ? " df__in" : ""}`}
          onSelect={(e) => { track(e); p.onSelect?.(e); }} onKeyUp={(e) => { track(e); p.onKeyUp?.(e); }} onFocus={(e) => { setFocus(true); track(e); p.onFocus?.(e); }} onBlur={(e) => { setFocus(false); p.onBlur?.(e); }} onChange={(e) => { track(e); p.onChange?.(e); }} />}
        {dots ? (secret ? <DotSecret value={value} show={show} sel={sel} focus={focus} /> : <DotText value={value} sel={sel} focus={focus} />) : null}
        {secret ? <IconBtn className={`field__eye${show ? " is-on" : ""}`} icon={show ? "eyeoff" : "eye"} label={show ? t("Nascondi", "Hide") : t("Mostra", "Show")} onMouseDown={(e: React.MouseEvent) => e.preventDefault()} onClick={() => setShow(!show)} /> : null}</div>
      {error ? <p className="field__err" id={`${id}h`} role="alert">{error}</p> : hint ? <p className="field__hint" id={`${id}h`}>{hint}</p> : null}
    </div>
  );
}
export const Notice = ({ kind = "err", children }: { kind?: "err" | "ok" | "info"; children: ReactNode }) => <div className={`notice notice--${kind}`} role={kind === "err" ? "alert" : "status"}><Icon name={kind === "ok" ? "check" : "warn"} size={18} /><div>{children}</div></div>;
export function Toggle({ on, set, label, hint }: { on: boolean; set: (v: boolean) => void; label: string; hint?: string }) {
  return <label className="toggle"><span><b>{label}</b>{hint ? <small>{hint}</small> : null}</span><input type="checkbox" role="switch" checked={on} onChange={(e) => set(e.target.checked)} /><i aria-hidden="true" /></label>;
}
/** Scelta fra poche voci: la piastrella attiva scivola da una all'altra. */
export function Seg<T extends string | number>({ value, set, options, label }: { value: T; set: (v: T) => void; options: { v: T; l: ReactNode }[]; label: string }) {
  const at = Math.max(0, options.findIndex((o) => o.v === value));
  return <div className="seg" role="radiogroup" aria-label={label} style={css({ "--n": options.length, "--at": at })}><span className="seg__on" aria-hidden="true" />{options.map((o) => <button key={String(o.v)} type="button" role="radio" aria-checked={o.v === value} onClick={() => set(o.v)}>{o.l}</button>)}</div>;
}
export function CopyBtn({ value, secret, label, small }: { value: string | (() => Promise<string> | string); secret?: boolean; label?: string; small?: boolean }) {
  const [ok, setOk] = useState(false), tm = useRef(0); useEffect(() => () => clearTimeout(tm.current), []);
  const go = async (e: React.MouseEvent) => { e.stopPropagation(); try { await copy(typeof value === "string" ? value : await value(), secret); setOk(true); clearTimeout(tm.current); tm.current = window.setTimeout(() => setOk(false), 1600); } catch { toast(t("Copia non riuscita. Seleziona il testo e copialo a mano.", "Copy failed. Select the text and copy it yourself."), "err"); } };
  return <button type="button" className={`copy${small ? " copy--sm" : ""}${ok ? " is-ok" : ""}`} onClick={go} aria-label={label ?? t("Copia", "Copy")} data-tip={label ?? t("Copia", "Copy")}><Icon name="copy" size={18} /><svg className="copy__ok" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path pathLength="1" d="m5 12.500 4.500 4.500L19 7.500" /></svg><span className="sr" role="status">{ok ? t("Copiato", "Copied") : ""}</span></button>;
}
/** Testo che si decifra: i caratteri girano a caso e si fermano uno dopo l'altro. */
export function Decode({ text, on = true, className = "" }: { text: string; on?: boolean; className?: string }) {
  const [v, setV] = useState(on ? "" : "••••••••••••"), prev = useRef(on);
  useEffect(() => {
    const goal = on ? text : "••••••••••••", from = performance.now(), A = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789#%&*+=?"; let raf = 0;
    if (!on && !prev.current) { setV(goal); return; } prev.current = on;
    const step = (now: number) => { const k = Math.min(1, (now - from) / Math.min(700, 260 + goal.length * 14)), n = Math.floor(k * goal.length); setV(goal.slice(0, n) + (on ? Array.from(goal.slice(n), (c) => (c === " " || c === "-" ? c : A[(Math.random() * A.length) | 0])).join("") : goal.slice(n))); if (k < 1) raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step); return () => cancelAnimationFrame(raf);
  }, [text, on]);
  return <span className={`decode ${className}`} aria-label={on ? text : t("Nascosta", "Hidden")}>{[...v].map((ch, i) => <span key={i} aria-hidden="true" className={!on ? "dot" : /\d/.test(ch) ? "num" : /[^\p{L}\d\s]/u.test(ch) ? "sym" : ""}>{ch}</span>)}</span>;
}
export function Strength({ value, hints }: { value: string; hints?: string[] }) {
  const [g, setG] = useState(0), key = (hints ?? []).join("|");
  useEffect(() => { let ok = true; const h = setTimeout(() => void guesses(value, key ? key.split("|") : []).then((x) => { if (ok) setG(x); }), 90); return () => { ok = false; clearTimeout(h); }; }, [value, key]);
  const l = level(g); return <div className={`strength l${value ? l : "x"}`} aria-live="polite"><div className="strength__bars" aria-hidden="true">{[0, 1, 2, 3, 4].map((i) => <i key={i} className={value && i <= l ? "on" : ""} style={css({ "--i": i })} />)}</div><span>{value ? levelName(l) : " "}</span></div>;
}
export function Qr({ text, label }: { text: string; label: string }) {
  const { data, size } = encode(text, { ecc: "M", border: 2 }), c = size / 2;
  return <svg className="qr" viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} shapeRendering="crispEdges">{data.flatMap((r, y) => r.map((on, x) => (on ? <rect key={`${x}-${y}`} x={x} y={y} width="1.020" height="1.020" style={css({ "--d": `${Math.round(Math.hypot(x - c, y - c) * 14)}ms` })} /> : null)))}</svg>;
}

// Cifre a puntini 5x7 (da Hippo)
const GLYPH: Record<string, string> = { "0": "01110100011001110101110011000101110", "1": "00100011000010000100001000010001110", "2": "01110100010000100010001000100011111", "3": "11110000010000101110000010000111110", "4": "00010001100101010010111110001000010", "5": "11111100001111000001000011000101110", "6": "00110010001000011110100011000101110", "7": "11111000010001000100010000100001000", "8": "01110100011000101110100011000101110", "9": "01110100011000101111000010001001100" };
const ORDER = Array.from({ length: 35 }, (_, k) => (k * 23) % 35);
export const Dots = ({ v }: { v: string }) => <svg className="otp__dots" viewBox="0 0 25 35" aria-hidden="true">{ORDER.map((k, n) => <circle key={k} cx={2.5 + (k % 5) * 5} cy={2.5 + Math.floor(k / 5) * 5} r={1.55} className={GLYPH[v]?.[k] === "1" ? "on" : undefined} style={css({ "--d": `${n * 9}ms` })} />)}</svg>;
export function OtpInput({ onDone, autoFocus = true, reset = 0, disabled }: { onDone: (code: string) => void; autoFocus?: boolean; reset?: number; disabled?: boolean }) {
  const [d, setD] = useState<string[]>(() => Array(6).fill("")), box = useRef<(HTMLInputElement | null)[]>([]);
  const focus = (i: number) => { const el = box.current[Math.max(0, Math.min(5, i))]; el?.focus(); el?.select(); };
  useEffect(() => { if (reset) { setD(Array(6).fill("")); setTimeout(() => focus(0), 60); } }, [reset]);
  const put = (at: number, s: string) => { const n = [...d]; for (const c of s) if (at < 6) n[at++] = c; setD(n); if (n.every(Boolean)) { box.current[5]?.blur(); setTimeout(() => onDone(n.join("")), 350); } else focus(Math.min(at, n.findIndex((x) => !x))); };
  return <div className={`otp${d.every(Boolean) ? " is-done" : ""}`} role="group" aria-label={t("Codice a 6 cifre", "6-digit code")} onPaste={(e) => { const x = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6); if (x) { e.preventDefault(); put(x.length === 6 ? 0 : Math.max(0, box.current.indexOf(document.activeElement as HTMLInputElement)), x); } }}>
    {d.map((v, i) => <div key={i} className="otp__cell" style={css({ "--i": i })}><input ref={(el) => { box.current[i] = el; }} type="text" inputMode="numeric" autoComplete={i ? "off" : "one-time-code"} aria-label={t(`Cifra ${i + 1} di 6`, `Digit ${i + 1} of 6`)} autoFocus={autoFocus && !i} value={v} disabled={disabled} onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => { const s = e.currentTarget.value.replace(/\D/g, ""); if (!s) { setD(d.map((x, k) => (k === i ? "" : x))); return; } put(i, s.length > 1 && v && s.startsWith(v) ? s.slice(1) : s); }}
      onKeyDown={(e) => { if (e.key === "Backspace" && !v && i) { e.preventDefault(); setD(d.map((x, k) => (k === i - 1 ? "" : x))); focus(i - 1); } else if (e.key === "ArrowLeft") { e.preventDefault(); focus(i - 1); } else if (e.key === "ArrowRight") { e.preventDefault(); focus(i + 1); } }} /><Dots v={v} /></div>)}
  </div>;
}

/** Finestra sopra la pagina, con il dialog del browser: fuoco, Esc e sfondo bloccato li gestisce lui. */
export function Dialog({ title, children, close, wide }: { title: string; children: ReactNode; close: () => void; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null), id = useId(), out = useRef(false);
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); return () => d.close(); }, []);
  const leave = () => { if (out.current) return; out.current = true; ref.current!.classList.add("is-leaving"); setTimeout(close, 190); };
  return <dialog ref={ref} className={`dlg${wide ? " dlg--wide" : ""}`} aria-labelledby={id} onCancel={(e) => { e.preventDefault(); leave(); }} onMouseDown={(e) => { if (e.target === e.currentTarget) leave(); }}><div className="dlg__card"><header><h2 id={id}>{title}</h2><IconBtn icon="x" label={t("Chiudi", "Close")} onClick={leave} className="dlg__x" /></header>{children}</div></dialog>;
}
let toasts: { id: number; msg: string; kind: "ok" | "err"; undo?: () => void }[] = [], tid = 0; const tsubs = new Set<() => void>(), tping = () => tsubs.forEach((f) => f());
export function toast(msg: string, kind: "ok" | "err" = "ok", undo?: () => void) { const id = ++tid; toasts = [...toasts.slice(-2), { id, msg, kind, undo }]; tping(); setTimeout(() => { toasts = toasts.filter((x) => x.id !== id); tping(); }, undo ? 6000 : 3600); }
export function Toasts() {
  const l = useSyncExternalStore((f) => { tsubs.add(f); return () => { tsubs.delete(f); }; }, () => toasts);
  return <div className="toasts" role="status" popover="manual" ref={(el) => { if (el && l.length) { try { el.hidePopover(); el.showPopover(); } catch { /* gia' aperto */ } } }}>{l.map((x) => <div key={x.id} className={`toast toast--${x.kind}`}><Icon name={x.kind === "ok" ? "check" : "warn"} size={18} /><span>{x.msg}</span>{x.undo ? <button type="button" className="textbtn" onClick={() => { x.undo!(); toasts = toasts.filter((y) => y.id !== x.id); tping(); }}>{t("Annulla", "Undo")}</button> : null}</div>)}</div>;
}
/** Esegue un'azione mostrando attesa ed errore. */
export function useAction() {
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), alive = useRef(true); useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const run = async (f: () => Promise<unknown>): Promise<boolean> => { setBusy(true); setError(""); try { await f(); return true; } catch (e) { if (alive.current) setError(engine.message(e)); return false; } finally { if (alive.current) setBusy(false); } };
  return { busy, error, setError, run };
}
const tint = (s: string) => COLORS[[...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % 8];
/** Solo immagini raster in data URL: niente svg, niente indirizzi esterni (la CSP li bloccherebbe comunque). */
export const iconImage = (v?: string) => (v && /^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(v) && v.length < 40000 ? v : null);
export const iconName = (v?: string): IconName | null => (v?.startsWith("i:") && v.slice(2) in I ? (v.slice(2) as IconName) : null);
export const Glyph = ({ icon, fallback, size }: { icon?: string; fallback: ReactNode; size: number }) => { const img = iconImage(icon), n = iconName(icon); return img ? <img src={img} alt="" draggable={false} /> : n ? <Icon name={n} size={size} /> : <>{fallback}</>; };
/** Il colore scelto per la cartella di una voce; se non ne ha uno, quello della cartella che la contiene. */
export function folderColor(vault: string | undefined, folder: string | undefined): string | undefined {
  const st = vault ? engine.getState().profile?.folderStyle?.[vault] : undefined; if (!st) return undefined;
  for (let p = folder ?? ""; p; p = p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "") { const c = paint(st[p]?.color); if (c) return c; }
  return undefined;
}
export const Tile = ({ e, big }: { e: Entry; big?: boolean }) => { const d = e.data, img = !!iconImage(d.icon); return <span className={`tile${big ? " tile--big" : ""}${img ? " tile--img" : ""}`} style={css({ "--c": folderColor(e.vault, d.folder) ?? tint(d.title || "?") })} aria-hidden="true"><Glyph icon={d.icon} size={big ? 26 : 19} fallback={d.type === "login" ? ([...d.title.trim()][0] ?? "?").toUpperCase() : <Icon name={d.type} size={big ? 26 : 19} />} /></span>; };
export const VaultDot = ({ v }: { v?: Vault }) => <i className="dot" style={css({ "--c": COLORS[v?.color ?? 0] ?? COLORS[0] })} />;

/** Il nome dei pulsanti a icona, con lo stesso effetto della barra laterale (22/12/2026, Michele: "identico in tutta l'app"):
 *  compare sotto l'icona e si decifra; sopra se sotto non c'e' posto. Uno solo per tutta l'app, sopra anche alle finestre. */
export function TipHost() {
  const [tip, setTip] = useState<{ text: string; x: number; y: number; above: boolean; n: number; out?: boolean } | null>(null), cur = useRef<Element | null>(null), tm = useRef(0), box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const hide = () => { clearTimeout(tm.current); cur.current = null; setTip((p) => p && { ...p, out: true }); tm.current = window.setTimeout(() => setTip(null), 170); };
    const over = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const el = (e.target as Element).closest?.("[data-tip]") ?? null; if (el === cur.current) return;
      if (cur.current) hide(); if (!el || el.closest(".rail__item")) return; clearTimeout(tm.current); cur.current = el;
      tm.current = window.setTimeout(() => { if (cur.current !== el || !el.isConnected) { setTip(null); return; } const r = el.getBoundingClientRect(), above = r.bottom + 48 > innerHeight; setTip((p) => ({ text: el.getAttribute("data-tip") ?? "", x: r.left + r.width / 2, y: above ? r.top - 8 : r.bottom + 8, above, n: (p?.n ?? 0) + 1 })); }, 60);
    };
    const gone = () => { if (cur.current) hide(); };
    addEventListener("pointerover", over, true); addEventListener("pointerdown", gone, true); addEventListener("scroll", gone, true); addEventListener("keydown", gone, true);
    return () => { clearTimeout(tm.current); removeEventListener("pointerover", over, true); removeEventListener("pointerdown", gone, true); removeEventListener("scroll", gone, true); removeEventListener("keydown", gone, true); };
  }, []);
  // vicino ai bordi l'etichetta si sposta, la punta resta sull'icona
  useLayoutEffect(() => {
    const el = box.current; if (!el || !tip) return;
    try { el.showPopover(); } catch { /* gia' aperto, o browser che non lo conosce */ }
    const w = el.offsetWidth, left = Math.max(8, Math.min(innerWidth - w - 8, tip.x - w / 2)); el.style.left = `${left}px`; el.style.setProperty("--ax", `${tip.x - left}px`);
    return cipher(el, { dur: 360 });
  }, [tip?.n]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!tip?.text) return null;
  return createPortal(<div key={tip.n} ref={box} popover="manual" className={`tip${tip.above ? " is-above" : ""}${tip.out ? " is-out" : ""}`} role="tooltip" style={{ top: tip.y }}><span>{tip.text}</span></div>, document.body);
}
