// L'elenco diviso per cartelle (22/12/2026, Michele: "se clicco su una cartella che ha delle sottocartelle non ci sta modo di distinguerle").
// Aprendo una cassaforte o una cartella con sottocartelle, ogni cartella ha la sua sezione; quelle piu' dentro hanno una testata piu' piccola.
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { t } from "./i18n.ts";
import { folders, inPath, leaf, lookOf, Menu, moveTo, setFilter, useDrop, type Filter } from "./library.tsx";
import { css, Glyph, Icon, IconBtn, paint, useSafe } from "./ui.tsx";
import type { Entry } from "./types.ts";

/** Una sezione: `path` vuoto sono le voci messe direttamente nel posto aperto. `n` conta anche le sottocartelle. */
export interface Group { vault: string; path: string; depth: number; n: number; shut: boolean }
export interface Groups { list: Group[]; at: (e: Entry) => number; key: string }

/** Le cartelle partono chiuse, le voci fuori dalle cartelle no (22/12/2026, Michele): si ricordano solo quelle cambiate. */
const FLIP = "sezioni", OFF = "sezioni-no";
const read = (): Set<string> => { try { return new Set(JSON.parse(localStorage.getItem(FLIP) ?? "[]")); } catch { return new Set(); } };
const id = (vault: string, path: string) => `${vault}/${path}`;

/** Le sezioni del posto aperto, o niente se non ha sottocartelle (o se si sta cercando, o se si preferisce l'elenco unico). */
export function useGroups(f: Filter, live: Entry[], searching: boolean) {
  const s = useSafe(), [flip, setFlip] = useState(read), [off, setOffS] = useState(() => localStorage.getItem(OFF) === "1");
  const vault = f.k === "vault" || f.k === "folder" ? f.vault : "", base = f.k === "folder" ? f.path : "";
  const all = useMemo<Group[]>(() => {
    if (!vault) return [];
    const here = live.filter((e) => e.vault === vault), inside = folders(vault, here, s.profile?.folders?.[vault]).filter((p) => (base ? p !== base && inPath(p, base) : true));
    if (!inside.length) return [];
    // prima una cartella, poi le sue sottocartelle: l'ordine per nome del percorso intero le mescolerebbe con chi ha un nome simile
    const tree = (up: string): string[] => inside.filter((p) => p.slice(0, Math.max(0, p.lastIndexOf("/"))) === up).flatMap((p) => [p, ...tree(p)]);
    const own = here.filter((e) => (e.data.folder ?? "") === base).length, d0 = base ? base.split("/").length + 1 : 1;
    return [...(own ? [{ vault, path: "", depth: 0, n: own, shut: false }] : []), ...tree(base).map((p) => ({ vault, path: p, depth: p.split("/").length - d0, n: here.filter((e) => inPath(e.data.folder, p)).length, shut: false }))];
  }, [vault, base, live, s.profile]);
  const groups = useMemo<Groups | null>(() => {
    if (!all.length || off || searching) return null;
    const list = all.map((g) => ({ ...g, shut: flip.has(id(g.vault, g.path || `.${base}`)) !== !!g.path })), where = new Map(list.map((g, i) => [g.path || base, i]));
    return { list, at: (e) => where.get(e.data.folder ?? "") ?? 0, key: list.map((g) => Number(g.shut)).join("") };
  }, [all, off, searching, flip, base]);
  const save = (n: Set<string>) => { setFlip(n); localStorage.setItem(FLIP, JSON.stringify([...n])); }, keyOf = (g: Group) => id(g.vault, g.path || `.${base}`);
  return {
    groups, base, can: all.length > 0 && !searching, off, setOff: (v: boolean) => { setOffS(v); if (v) localStorage.setItem(OFF, "1"); else localStorage.removeItem(OFF); },
    toggle: (g: Group, open?: boolean) => { const n = new Set(flip), k = keyOf(g), now = n.has(k) !== !!g.path; if (open !== undefined && open === !now) return; if (!n.delete(k)) n.add(k); save(n); },
    allShut: !!groups && groups.list.filter((g) => g.path && !g.depth).every((g) => g.shut),
    setAll: (close: boolean) => { const n = new Set(flip); for (const g of all) if (close === !!g.path) n.delete(keyOf(g)); else n.add(keyOf(g)); save(n); },
  };
}
/** La sezione sta dentro una sezione chiusa? */
export const hidden = (gs: Groups, i: number) => { const g = gs.list[i]; return gs.list.some((x) => x.shut && x.path && x !== g && inPath(g.path, x.path)); };

/** Testata di una sezione: un clic la chiude o la riapre, la freccia apre solo quella cartella, e ci si possono lasciare sopra le voci. */
export function GroupHead({ g, base, toggle, select }: { g: Group; base: string; toggle: () => void; select: () => void }) {
  const s = useSafe(), rw = s.vaults.find((v) => v.id === g.vault)?.role !== "reader", st = g.path ? lookOf(g.vault, g.path) : {}, [ctx, setCtx] = useState<{ x: number; y: number } | null>(null);
  const drop = useDrop(async (ids) => { await moveTo(ids, g.vault, g.path || base); }, () => rw, { vault: g.vault, into: g.path || base });
  const name = g.path ? leaf(g.path) : base ? t(`Direttamente in ${leaf(base)}`, `Directly in ${leaf(base)}`) : t("Fuori dalle cartelle", "Not in a folder"), go = () => setFilter({ k: "folder", vault: g.vault, path: g.path });
  const up = g.depth ? g.path.slice(base ? base.length + 1 : 0).split("/").slice(0, -1).join(" / ") : ""; // sotto a una sezione lunga "Alba" da solo non direbbe di chi e'
  return <li className={`items__group${g.depth ? " is-sub" : ""}${g.shut ? " is-shut" : ""}${g.n ? "" : " is-empty"}${drop.over ? " is-over" : ""}`} data-group={g.path || "."} style={css({ "--c": paint(st.color) ?? "var(--ink-2)", "--d": Math.min(g.depth, 3) })} {...drop.props} onContextMenu={(e) => { e.preventDefault(); setCtx({ x: e.clientX, y: e.clientY }); }}>
    <button type="button" className="items__gname" aria-expanded={!g.shut} onClick={toggle}><span className="items__gico">{g.path ? <Glyph icon={st.icon} size={g.depth ? 15 : 18} fallback={<Icon name="folder" size={g.depth ? 15 : 18} />} /> : <Icon name="vault" size={18} />}</span>{up ? <small>{up} /</small> : null}<b>{name}</b><span className="n">{g.n || t("vuota", "empty")}</span><Icon name="chev" size={14} /></button>
    {g.path ? <IconBtn icon="right" label={t("Apri solo questa cartella", "Open only this folder")} onClick={go} /> : null}
    {ctx ? <Menu at={ctx} close={() => setCtx(null)} items={[...(g.path ? [{ icon: "folder" as const, l: t("Apri solo questa cartella", "Open only this folder"), f: go }] : []), { icon: "chev", l: g.shut ? t("Apri la sezione", "Expand section") : t("Chiudi la sezione", "Collapse section"), f: toggle }, ...(g.n ? [{ icon: "select" as const, l: t("Seleziona le sue voci", "Select its items"), f: select }] : [])]} /> : null}
  </li>;
}

/** Le cartelle a destra, al posto delle lettere: un clic scorre alla sezione (e la apre se era chiusa). */
export function GroupRail({ list, groups, base, open }: { list: React.RefObject<HTMLUListElement | null>; groups: Groups; base: string; open: (g: Group) => void }) {
  const [top, setTop] = useState(0), anim = useRef(0), tops = groups.list.filter((g) => !g.depth);
  useLayoutEffect(() => { const u = list.current; if (!u) return; const m = () => setTop(u.offsetTop); m(); const o = new ResizeObserver(m); o.observe(u.parentElement!); return () => { o.disconnect(); cancelAnimationFrame(anim.current); }; }, [list]);
  const jump = (g: Group) => {
    if (g.shut) open(g);
    cancelAnimationFrame(anim.current); anim.current = requestAnimationFrame(() => {
      const h = list.current?.querySelector<HTMLElement>(`[data-group="${CSS.escape(g.path || ".")}"]`); if (!h) return;
      let u: HTMLElement = list.current!; while (u.parentElement && !(u.scrollHeight > u.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(u).overflowY))) u = u.parentElement;
      const from = u.scrollTop, pad = u === list.current ? 4 : 84, goal = Math.max(0, Math.min(u.scrollHeight - u.clientHeight, from + h.getBoundingClientRect().top - Math.max(0, u.getBoundingClientRect().top) - pad)), d = goal - from, ms = Math.min(720, 320 + Math.abs(d) * .12); let t0 = 0;
      const step = (now: number) => { t0 ||= now; const k = Math.min(1, (now - t0) / ms); u.scrollTop = from + d * (1 - (1 - k) ** 4); if (k < 1) { anim.current = requestAnimationFrame(step); return; } h.classList.add("is-hit"); setTimeout(() => h.classList.remove("is-hit"), 1000); };
      anim.current = requestAnimationFrame(step);
    });
  };
  return <nav className="alpha alpha--groups" style={css({ "--at": `${top}px` })} aria-label={t("Vai alla cartella", "Jump to folder")}>{tops.map((g) => { const st = g.path ? lookOf(g.vault, g.path) : {}; return <button key={g.path} type="button" style={css({ "--c": paint(st.color) ?? "var(--ink-2)" })} title={g.path ? leaf(g.path) : base ? leaf(base) : t("Fuori dalle cartelle", "Not in a folder")} aria-label={g.path ? leaf(g.path) : t("Fuori dalle cartelle", "Not in a folder")} onClick={() => jump(g)}>{g.path ? <Glyph icon={st.icon} size={15} fallback={<Icon name="folder" size={15} />} /> : <Icon name="vault" size={15} />}</button>; })}</nav>;
}
