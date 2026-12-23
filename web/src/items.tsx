// La cassaforte: elenco animato, scheda di una voce, modifica e condivisione.
import { touch } from "./ritmo.ts";
import { flushSync } from "react-dom";
import { useDeferredValue, useEffect, useLayoutEffect, memo, useMemo, useRef, useState, type ReactNode } from "react";
import { openSealed } from "./cifra.tsx";
import * as safe from "./engine.ts";
import { ago, date, dateTime, t } from "./i18n.ts";
import { cipher } from "./cipher.ts";
import { applyFilter, canReceive, CHOICES, dragEnd, dragStart, FolderPick, inPath, Library, lookOf, Menu, moveTo, nearest, placeFolder, setFilter, TagsToFolders, touchRecent, useFilter, Where, type Filter } from "./library.tsx";
import { changePasswordUrl, decodeQr, resizeIcon, sshFingerprint, sshKeygen } from "./tools.ts";
import { Btn, COLORS, CopyBtn, css, paint, Dialog, Field, folderColor, Glyph, Icon, IconBtn, Notice, Qr, Seg, Strength, Tile, toast, useAction, useSafe, VaultDot, type IconName, PageAction } from "./ui.tsx";
import { LOCAL } from "./app.ts";
import { cleanPath, copy, emptyItem, expiryOf, generate, genPrefs, saveGenPrefs, type GenOptions, host, KIND_ORDER, matches, otpCode, parseOtp, rotateDue, safeLink, saveBlob, sshCommand, subtitle, TYPES, wifiQr } from "./util.ts";
import { DotRead } from "./dotfield.tsx";
import { GroupHead, GroupRail, hidden, useGroups, type Group, type Groups } from "./gruppi.tsx";
import { iconSites, SitesDialog } from "./icone.tsx";
import { daysLeft } from "./trash.ts";
import { GenControls, Presets } from "./generator.tsx";
import type { Attachment, Entry, Item, Kind, Person, Vault } from "./types.ts";

/** Voce da aprire arrivando da un'altra pagina. */
let wanted: string | null = null;
let opener: ((id: string) => void) | null = null;
export const openItem = (id: string) => { if (opener) opener(id); else wanted = id; };
/** Una voce nuova da aprire nell'editor appena si arriva su Password (dal generatore). */
let draft: Partial<Item> | null = null, drafted: (() => void) | null = null;
/** Apre l'editor di una voce nuova gia' compilata; se l'elenco e' gia' aperto, subito. */
export const newWith = (p: Partial<Item>) => { draft = p; drafted?.(); };
/** Il pulsante + della home: aprendo le voci si sceglie subito che cosa salvare. */
let pickFirst = false;
export const newPick = () => { pickFirst = true; };
type Sort = "name" | "edited" | "created";
const SORTS: { v: Sort; l: string }[] = [{ v: "name", l: t("Nome", "Name") }, { v: "edited", l: t("Ultime modificate", "Recently edited") }, { v: "created", l: t("Ultime create", "Recently created") }];
/** I filtri dell'elenco: i tipi scelti si sommano (carte o conti), le caratteristiche si restringono (passkey e allegati). */
type Only = "passkey" | "totp" | "files" | "seal" | "notes" | "free" | Kind;
const TRAITS: { v: Only; l: string; icon: IconName; has: (d: Item) => boolean }[] = [
  { v: "passkey", l: t("Con passkey", "With a passkey"), icon: "key", has: (d) => !!d.passkeys?.length },
  { v: "totp", l: t("Con codice 2FA", "With a 2FA code"), icon: "clock", has: (d) => !!d.totp },
  { v: "files", l: t("Con allegati", "With attachments"), icon: "attach", has: (d) => !!d.files?.length },
  { v: "seal", l: t("Aprono un file cifrato", "Open an encrypted file"), icon: "seal", has: (d) => !!d.seal },
  { v: "notes", l: t("Con annotazioni", "With notes inside"), icon: "edit", has: (d) => d.type !== "note" && !!d.notes?.trim() },
  { v: "free", l: t("Senza cartella", "Not in a folder"), icon: "folder", has: (d) => !d.folder },
];
const passes = (d: Item, only: Only[]) => { const kinds = only.filter((o) => o in TYPES); return (!kinds.length || kinds.includes(d.type)) && TRAITS.every((x) => !only.includes(x.v) || x.has(d)); };
const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
const size = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1048576).toFixed(1)} MB`);

function heading(f: Filter, s: ReturnType<typeof useSafe>): { title: string; sub?: string } {
  const v = (id: string) => s.vaults.find((x) => x.id === id)?.name ?? "";
  switch (f.k) {
    case "fav": return { title: t("Preferite", "Favourites") };
    case "recent": return { title: t("Recenti", "Recent") };
    case "trash": return { title: t("Cestino", "Trash") };
    case "due": return { title: t("Scadenze", "Due") };
    case "type": return { title: TYPES[f.type].l };
    case "vault": return { title: v(f.vault), sub: t("Cassaforte", "Vault") };
    case "folder": { const p = f.path.split("/"); return { title: p[p.length - 1], sub: [v(f.vault), ...p.slice(0, -1)].join(" / ") }; }
    case "tag": return { title: f.tag, sub: t("Etichetta", "Tag") };
    default: return { title: t("Password", "Passwords") };
  }
}

export function Items() {
  const s = useSafe(), f = useFilter(), [q, setQ] = useState(""), dq = useDeferredValue(q), [sel, setSel] = useState<string | null>(() => wanted), [edit, setEdit] = useState<{ id: string | null; data: Item; vault: string; base?: Entry } | null>(null), [picked, setPicked] = useState<Set<string>>(new Set()), anchor = useRef<string | null>(null), [ctx, setCtx] = useState<{ id: string; e: Entry; x: number; y: number } | null>(null);
  const [sort, setSortS] = useState<Sort>(() => (localStorage.getItem("ordine") as Sort) || "name"), [menu, setMenu] = useState(false), [lib, setLib] = useState(false), [kind, setKind] = useState(false), [only, setOnly] = useState<Only[]>([]), [sift, setSift] = useState(false);
  const search = useRef<HTMLInputElement>(null), list = useRef<HTMLUListElement>(null);
  useEffect(() => { wanted = null; opener = (id) => { setEdit(null); setSel(id); }; return () => { opener = null; }; }, []);
  useEffect(() => { setPicked(new Set()); }, [f, only]);
  useEffect(() => { setOnly([]); }, [f]);
  const setSort = (v: Sort) => { setSortS(v); localStorage.setItem("ordine", v); };
  const all = useMemo(() => [...s.items.values()], [s.items]);
  const alive = useMemo(() => all.filter((e) => !e.data.trashedAt), [all]), gr = useGroups(f, alive, !!dq.trim() || only.length > 0), groups = gr.groups;
  // solo cio' che qui esiste davvero, con quante voci
  const sifts = useMemo(() => {
    const l = applyFilter(all, f), n = (has: (d: Item) => boolean) => l.reduce((a, e) => a + Number(has(e.data)), 0);
    return [...(f.k === "type" ? [] : KIND_ORDER.map((k) => ({ v: k as Only, l: TYPES[k].l, icon: k as IconName, n: n((d) => d.type === k) }))), ...TRAITS.filter((x) => x.v !== "free" || f.k !== "folder").map((x) => ({ v: x.v, l: x.l, icon: x.icon, n: n(x.has) }))].filter((x) => (x.n > 0 && x.n < l.length) || only.includes(x.v));
  }, [all, f, only]);
  const toggle = (v: Only) => setOnly(only.includes(v) ? only.filter((x) => x !== v) : [...only, v]);
  const shown = useMemo(() => {
    const l = applyFilter(all, f).filter((e) => passes(e.data, only)).filter((e) => !dq.trim() || matches(e.data, dq.trim()));
    if (f.k === "recent") return l;
    const last = (e: Entry) => { const at = safe.trashGoes(e); return (s.vaults.find((v) => v.id === e.vault)?.kind === "shared" ? 1e6 : 0) + (at === null ? 1e5 : daysLeft(at)); };
    const by = sort === "edited" ? (a: Entry, b: Entry) => b.data.updatedAt - a.data.updatedAt : sort === "created" ? (a: Entry, b: Entry) => b.data.createdAt - a.data.createdAt : (a: Entry, b: Entry) => a.data.title.localeCompare(b.data.title, undefined, { sensitivity: "base", numeric: true });
    const abc = sort === "name" && !dq.trim();
    if (f.k === "trash") return l.sort((a, b) => last(a) - last(b) || by(a, b)); // prima le proprie, poi le condivise; in cima quelle che vanno via prima
    return l.sort((a, b) => (groups ? groups.at(a) - groups.at(b) : 0) || (abc ? 0 : Number(!!b.data.fav) - Number(!!a.data.fav)) || by(a, b));
  }, [all, f, dq, sort, only, s.vaults, s.profile, groups]); // eslint-disable-line react-hooks/exhaustive-deps
  const abc = sort === "name" && f.k !== "recent" && f.k !== "trash" && !dq.trim() && !groups;
  const cur = sel ? s.items.get(sel) : undefined, live = alive, head = heading(f, s);
  const here = f.k === "vault" || f.k === "folder" ? safe.writable().find((v) => v.id === f.vault) : undefined, vault = here ?? safe.writable()[0];
  useEffect(() => { if (pickFirst) { pickFirst = false; if (vault) setKind(true); } }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const take = () => { if (draft && vault) { const d = draft; draft = null; setSel(null); setEdit({ id: null, data: { ...emptyItem("login"), ...d }, vault: vault.id }); } }; take(); drafted = take; return () => { drafted = null; }; }, [vault?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const create = (k: Kind) => { if (!vault) return; setPicked(new Set()); morph(() => { setSel(null); setEdit({ id: null, data: { ...emptyItem(k), folder: f.k === "folder" && here ? f.path : undefined }, vault: vault.id }); }); };
  const open = (e: Entry, ev?: React.MouseEvent) => {
    if (ev && (ev.metaKey || ev.ctrlKey || ev.shiftKey)) {
      ev.preventDefault(); const n = new Set(picked); if (!n.size && sel) n.add(sel);
      if (ev.shiftKey && anchor.current) { const a = shown.findIndex((x) => x.id === anchor.current), b = shown.findIndex((x) => x.id === e.id); if (a >= 0 && b >= 0) for (const x of shown.slice(Math.min(a, b), Math.max(a, b) + 1)) n.add(x.id); } else if (!n.delete(e.id)) n.add(e.id);
      anchor.current = e.id; setPicked(n); return;
    }
    if (picked.size) { const n = new Set(picked); if (!n.delete(e.id)) n.add(e.id); setPicked(n); anchor.current = e.id; return; }
    anchor.current = e.id; touchRecent(e.id); show(() => { setEdit(null); setSel(e.id); });
  };
  const show = (go: () => void) => { if (sel || edit) go(); else morph(go); };
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (document.querySelector("dialog[open]")) return; const typing = (e.target as HTMLElement).matches?.("input, textarea, select");
      if (e.key === "/" && !typing) { e.preventDefault(); search.current?.focus(); search.current?.select(); }
      else if (e.key === "a" && (e.metaKey || e.ctrlKey) && !typing) { e.preventDefault(); setPicked(new Set(shown.map((x) => x.id))); }
      else if (e.key === "Escape" && !edit) { if (picked.size) setPicked(new Set()); else if (sel) morph(() => setSel(null)); else setQ(""); }
      else if (!typing && cur && !edit && (e.metaKey || e.ctrlKey) && e.key === "c" && !getSelection()?.toString()) { const v = e.shiftKey ? cur.data.username : cur.data.password; if (v) { e.preventDefault(); void copy(v, !e.shiftKey).then(() => toast(e.shiftKey ? t("Nome utente copiato", "Username copied") : t("Password copiata", "Password copied"))); } }
    };
    addEventListener("keydown", k); return () => removeEventListener("keydown", k);
  }, [sel, edit, picked, shown, cur]);
  const arrow = (e: React.KeyboardEvent) => { if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return; const b = [...list.current!.querySelectorAll<HTMLButtonElement>(".item:not(.is-out) .item__open")], i = b.indexOf(document.activeElement as HTMLButtonElement) + (e.key === "ArrowDown" ? 1 : -1); e.preventDefault(); if (i < 0) search.current?.focus(); else b[Math.min(i, b.length - 1)]?.focus(); };
  const isOpen = !!cur || !!edit;
  return (
    <div className={`vault${isOpen ? " is-open" : ""}${abc || groups ? " is-abc" : ""}${groups ? " is-grouped" : ""}`}>
      <section className="vault__list" onKeyDown={arrow}>
        <header className="vault__top">
          <IconBtn icon="menu" className="vault__lib" label={t("Cartelle e filtri", "Folders and filters")} onClick={() => setLib(true)} />
          <div className="vault__h">{head.sub ? <small>{head.sub}</small> : null}<h1 key={JSON.stringify(f)}>{head.title} <span className="n">{only.length ? shown.length : f.k === "all" ? live.length : applyFilter(all, f).length}</span></h1></div>
          <span className="vault__menu"><IconBtn icon="sort" label={t("Ordina", "Sort")} aria-expanded={menu} onClick={() => setMenu(!menu)} />{menu ? <Menu close={() => setMenu(false)} items={[...SORTS.map((o) => ({ icon: (o.v === sort ? "check" : "sort") as "check", l: o.l, f: () => setSort(o.v) })), ...(gr.can ? [{ icon: (gr.off ? "folder" : "check") as "check", l: t("Dividi per cartella", "Group by folder"), f: () => gr.setOff(!gr.off) }] : []), ...(groups ? [{ icon: "chev" as const, l: gr.allShut ? t("Apri tutte le sezioni", "Expand all sections") : t("Chiudi tutte le sezioni", "Collapse all sections"), f: () => gr.setAll(!gr.allShut) }] : []), { icon: "select", l: t("Seleziona più voci", "Select several"), f: () => setPicked(new Set(shown.slice(0, 1).map((x) => x.id))) }]} /> : null}</span>
          {sifts.length ? <span className="vault__menu"><IconBtn icon="filter" className={only.length ? "is-on" : ""} label={t("Filtra", "Filter")} aria-expanded={sift} onClick={() => setSift(!sift)} />{sift ? <Menu close={() => setSift(false)} items={sifts.map((x) => ({ icon: only.includes(x.v) ? "check" as const : x.icon, l: x.l, n: x.n, f: () => toggle(x.v) }))} /> : null}</span> : null}
          <PageAction onClick={() => setKind(true)} disabled={!vault}>{t("Nuova", "New")}</PageAction>
        </header>
        <div className="search"><Icon name="search" size={18} /><input ref={search} type="search" aria-label={t("Cerca", "Search")} placeholder={f.k === "all" ? t("Cerca in tutte", "Search everything") : t(`Cerca in ${head.title}`, `Search in ${head.title}`)} value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" spellCheck={false} />{q ? <IconBtn icon="x" label={t("Pulisci", "Clear")} onClick={() => { setQ(""); search.current?.focus(); }} /> : <kbd>/</kbd>}</div>
        {only.length ? <div className="chips vault__filters" role="group" aria-label={t("Filtri attivi", "Active filters")}>{sifts.filter((x) => only.includes(x.v)).map((x) => <button key={x.v} type="button" className="chip" aria-pressed="true" aria-label={t(`Togli il filtro ${x.l}`, `Remove the ${x.l} filter`)} onClick={() => toggle(x.v)}><Icon name={x.icon} size={15} />{x.l}<Icon name="x" size={14} /></button>)}</div> : null}
        <TagsToFolders />
        {shown.length || groups ? <><Rows groups={groups} head={(g) => <GroupHead key={`G-${g.path}`} g={g} base={gr.base} toggle={() => gr.toggle(g)} select={() => setPicked(new Set(shown.filter((e) => (g.path ? inPath(e.data.folder, g.path) : (e.data.folder ?? "") === gr.base)).map((e) => e.id)))} />} abc={abc} trash={f.k === "trash"} list={list} shown={shown} q={dq.trim()} sel={sel} picked={picked} open={open} scope={JSON.stringify([f, only])} ctx={ctx?.id ?? null} menu={(e, x, y) => setCtx({ id: e.id, e, x, y })} />{abc ? <Alpha list={list} shown={shown} /> : groups ? <GroupRail list={list} groups={groups} base={gr.base} open={(g) => gr.toggle(g, true)} /> : null}</>
          : <div className="empty"><EmptyMark />{live.length || f.k !== "all" ? <p>{only.length ? t("Nessuna voce con questi filtri.", "No items match these filters.") : dq ? t(`Niente che somigli a "${dq}".`, `Nothing matches "${dq}".`) : f.k === "folder" ? t("Cartella vuota. Trascina qui delle voci, oppure creane una nuova.", "Empty folder. Drag items here, or create a new one.") : t("Qui non c'è ancora niente.", "Nothing here yet.")}</p> : <><p>{t("Aggiungi la prima password, oppure portale da Bitwarden, Chrome o iPhone in Impostazioni.", "Add your first password, or bring them from Bitwarden, Chrome or iPhone in Settings.")}</p><Btn icon="plus" onClick={() => setKind(true)}>{t("Aggiungi la prima", "Add the first one")}</Btn></>}</div>}
        {picked.size ? <Bulk ids={[...picked]} trash={f.k === "trash"} clear={() => setPicked(new Set())} all={() => setPicked(new Set(shown.map((x) => x.id)))} at={ctx && picked.has(ctx.id) ? ctx : null} closeMenu={() => setCtx(null)} /> : null}
        {ctx && !picked.has(ctx.id) ? <ItemMenu key={`${ctx.id}${ctx.x},${ctx.y}`} e={s.items.get(ctx.id) ?? ctx.e} at={ctx} close={() => setCtx(null)} open={() => { setPicked(new Set()); touchRecent(ctx.id); show(() => { setEdit(null); setSel(ctx.id); }); }} edit={() => { const e = s.items.get(ctx.id); if (!e) return; setPicked(new Set()); show(() => { setSel(e.id); setEdit({ id: e.id, data: e.data, vault: e.vault, base: e }); }); }} select={() => { anchor.current = ctx.id; setPicked(new Set([...picked, ctx.id])); }} moved={(n) => { if (sel === ctx.id) setSel(n); }} gone={() => { if (sel === ctx.id) morph(() => setSel(null)); }} /> : null}
      </section>
      <section className="vault__detail" aria-live="off">
        {edit ? <Editor key={edit.id ?? "new"} start={edit} close={(id) => { if (id) { setEdit(null); setSel(id); } else morph(() => setEdit(null)); }} /> : cur ? <Detail key={cur.id} e={cur} close={() => morph(() => setSel(null))} edit={() => setEdit({ id: cur.id, data: cur.data, vault: cur.vault, base: cur })} moved={setSel} /> : <Idle n={live.length} />}
      </section>
      {kind ? <KindPick close={() => setKind(false)} pick={(k) => { setKind(false); create(k); }} /> : null}
      {lib ? <Dialog title={t("Cartelle e filtri", "Folders and filters")} close={() => setLib(false)}><Library pick={() => setLib(false)} /></Dialog> : null}
    </div>
  );
}

/** Scorrimento con rotella e trackpad guidato dall'app (22/12/2026, Michele: "non deve esserci vuoto"). Quello nativo sposta l'elenco
 *  prima che le righe nuove siano disegnate, e in uno scorrimento veloce si vede il vuoto; cosi' ogni fotogramma esce con le righe
 *  gia' pronte. Il trackpad manda da se' l'inerzia; per la rotella a scatti il movimento si addolcisce qui. Il tocco resta nativo. */
function drawnScroll(el: HTMLElement) {
  let goal = 0, raf = 0, last = 0;
  const glide = (now: number) => { const left = goal - el.scrollTop, k = 1 - Math.exp(-(last ? Math.max(1, now - last) : 16) / 55); last = now; if (Math.abs(left) < 1) { el.scrollTop = goal; raf = 0; return; } const was = el.scrollTop; el.scrollTop = was + (Math.abs(left * k) < 1 ? Math.sign(left) : left * k); raf = el.scrollTop === was ? 0 : requestAnimationFrame(glide); };
  const stop = () => { cancelAnimationFrame(raf); raf = 0; };
  const wheel = (e: WheelEvent) => {
    if (e.ctrlKey || e.shiftKey || !e.deltaY || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    e.preventDefault(); const max = el.scrollHeight - el.clientHeight, step = e.deltaY * (e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? el.clientHeight : 1);
    const w = Math.abs((e as WheelEvent & { wheelDeltaY?: number }).wheelDeltaY ?? 0), notch = e.deltaMode !== 0 || (w > 0 && w % 120 === 0 && w !== Math.round(Math.abs(e.deltaY) * 3)); // il trackpad da' sempre il triplo
    if (!notch) { stop(); el.scrollTop += step; return; }
    goal = Math.max(0, Math.min(max, (raf ? goal : el.scrollTop) + step)); if (!raf) { last = 0; raf = requestAnimationFrame(glide); } // il fotogramma puo' avere un orario precedente all'evento: niente performance.now() qui
  };
  el.addEventListener("wheel", wheel, { passive: false }); el.addEventListener("pointerdown", stop);
  return () => { stop(); el.removeEventListener("wheel", wheel); el.removeEventListener("pointerdown", stop); };
}
// ---------- elenco: le voci che entrano si decifrano, quelle che escono si cifrano ----------
type Shown = { e: Entry; out: number };
/** Righe disegnate subito aprendo l'elenco (piu' di uno schermo alto) e a ogni passo dopo. */
const FIRST = 32, STEP = 48;
function Rows({ groups, head: groupHead, abc, trash, list, shown: every, q, sel, picked, open, scope: place, ctx, menu }: { groups: Groups | null; head: (g: Group) => ReactNode; abc: boolean; trash: boolean; list: React.RefObject<HTMLUListElement | null>; shown: Entry[]; q: string; sel: string | null; picked: Set<string>; open: (e: Entry, ev?: React.MouseEvent) => void; scope: string; ctx: string | null; menu: (e: Entry, x: number, y: number) => void }) {
  // con le sezioni: quelle chiuse non hanno righe, e chiuderne una vale come cambiare posto (niente code di voci che escono)
  const shown = useMemo(() => (groups ? every.filter((e) => { const i = groups.at(e); return !groups.list[i].shut && !hidden(groups, i); }) : every), [every, groups]), scope = `${place}${groups ? groups.key : "-"}`;
  const [rows, setRows] = useState<Shown[]>(() => shown.map((e) => ({ e, out: 0 }))), first = useRef(true), born = useRef<Map<string, number> | null>(null), tops = useRef(new Map<string, { x: number; y: number }>()), lastQ = useRef(q), lastScope = useRef(scope), lastPlace = useRef(place);
  // prima di cambiare: dove stava ogni riga visibile, per farla scivolare al posto nuovo (FLIP)
  const measure = () => { const m = new Map<string, { x: number; y: number }>(), ul = list.current; if (!ul) return m; const box = ul.getBoundingClientRect(); for (const li of ul.querySelectorAll<HTMLElement>(".item[data-id]")) { const r = li.getBoundingClientRect(); if (r.bottom > box.top - 80 && r.top < box.bottom + 80) m.set(li.dataset.id!, { x: r.left, y: r.top }); } return m; };
  useLayoutEffect(() => {
    if (first.current) { first.current = false; return; }
    // una sezione che si apre o si chiude deve rispondere subito: niente scivolamenti ne' decifrature, solo una dissolvenza breve
    const flip = !!groups && lastPlace.current === place && lastScope.current !== scope; lastPlace.current = place;
    tops.current = flip ? new Map() : measure();
    const now = performance.now(), keep = new Set(shown.map((e) => e.id)), jump = lastScope.current !== scope || lastQ.current !== q; lastScope.current = scope; lastQ.current = q;
    setRows((prev) => {
      const next: Shown[] = shown.map((e) => ({ e, out: 0 })), had = new Set(prev.filter((r) => !r.out).map((r) => r.e.id));
      let k = 0; for (const e of shown) if (!had.has(e.id)) born.current!.set(e.id, flip ? -++k : k++);
      if (jump) return next; // cambiando cartella o ricerca si ricomincia, senza code: nella griglia chi esce terrebbe una casella vuota
      prev.forEach((r, i) => { if (keep.has(r.e.id)) return; if (r.out && now - r.out > 450) return; next.splice(Math.min(i, next.length), 0, { e: r.e, out: r.out || now }); });
      return next;
    });
  }, [shown]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const ul = list.current; if (!ul) return;
    for (const li of ul.querySelectorAll<HTMLElement>(".item[data-id]:not(.is-out)")) { const was = tops.current.get(li.dataset.id!); if (was === undefined) continue; const r = li.getBoundingClientRect(), dx = was.x - r.left, dy = was.y - r.top; if (Math.abs(dx) > 1 || Math.abs(dy) > 1) li.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: 520, easing: "cubic-bezier(.16, 1, .3, 1)" }); }
    tops.current = new Map();
    if (rows.some((r) => r.out)) { const h = setTimeout(() => setRows((p) => p.filter((r) => !r.out || performance.now() - r.out < 440)), 460); return () => clearTimeout(h); }
  }, [rows, list]);
  useEffect(() => (list.current ? drawnScroll(list.current) : undefined), [list]);
  // aprendo una voce l'elenco diventa una colonna e si allunga: quella scelta resta in vista
  useLayoutEffect(() => { const u = list.current, r = sel ? u?.querySelector(`.item[data-id="${CSS.escape(sel)}"]`)?.getBoundingClientRect() : null; if (!u || !r || !r.height || u.scrollHeight <= u.clientHeight) return; const b = u.getBoundingClientRect(); if (r.top < b.top + 12 || r.bottom > b.bottom - 24) u.scrollTop += r.top - b.top - (b.height - r.height) / 2; }, [sel, list]);
  // aprendo la pagina si disegnano le righe che si vedono, le altre subito dopo a gruppi: con centinaia di voci la pagina compare senza attesa.
  // Appena si tocca, si scorre o si preme un tasto ci sono tutte: chi scorre non trova mai il vuoto
  const [cut, setCut] = useState(() => (sel && shown.findIndex((e) => e.id === sel) >= FIRST ? Infinity : FIRST)), part0 = cut < rows.length;
  useEffect(() => {
    if (!part0) { if (cut !== Infinity) setCut(Infinity); return; }
    const all = () => flushSync(() => setCut(Infinity)), on = ["pointerdown", "wheel", "touchstart", "keydown"] as const;
    for (const k of on) window.addEventListener(k, all, { capture: true, passive: true, once: true });
    let h = 0; const f = requestAnimationFrame(() => { h = window.setTimeout(() => setCut((n) => n + STEP), 0); });
    return () => { cancelAnimationFrame(f); clearTimeout(h); for (const k of on) window.removeEventListener(k, all, { capture: true }); };
  }, [part0, cut]);
  if (!born.current) born.current = new Map(shown.map((e, i) => [e.id, i])); // alla prima apertura entrano tutte
  useEffect(() => { born.current!.clear(); }, [rows]);
  // le righe ricevono sempre lo stesso oggetto, cosi' si ridisegnano solo quelle che cambiano davvero
  const calls = useRef<Calls>({ open, menu, drag: () => [] }).current; calls.open = open; calls.menu = menu; calls.drag = (id) => (picked.has(id) ? [...picked] : [id]);
  const multi = picked.size > 0;
  const vaults = useSafe().vaults, sharedOf = (e: Entry) => vaults.find((v) => v.id === e.vault)?.kind === "shared";
  let prev = "", part = "", at = -1;
  // le testate fino alla sezione `to`, anche quelle vuote o chiuse che non hanno righe
  const heads = (to: number) => { const l: ReactNode[] = []; if (groups) for (; at < to;) { at++; if (!hidden(groups, at)) l.push(groupHead(groups.list[at])); } return l; };
  return <ul className={`items${multi ? " is-picking" : ""}`} ref={list}>{(part0 ? rows.slice(0, cut) : rows).map(({ e, out }) => { const b = born.current!.get(e.id), L = abc && !out ? letterOf(e) : "", head = L && L !== prev; if (L) prev = L;
    const row = <Row key={e.id} deep={groups ? groups.list[groups.at(e)].depth : 0} e={e} q={q} out={!!out} enter={b} on={sel === e.id && !multi} picked={picked.has(e.id)} calls={calls} ctx={ctx === e.id} />;
    if (groups) return out ? row : [...heads(groups.at(e)), row];
    if (trash && !out) {
      const mine = sharedOf(e) ? "shared" : "mine", at = safe.trashGoes(e), when = at === null ? "mai" : String(daysLeft(at)), above: ReactNode[] = [];
      if (mine !== part) { part = mine; prev = ""; above.push(<TrashPart key={`P-${mine}`} shared={mine === "shared"} list={rows.filter((r) => !r.out && (sharedOf(r.e) ? "shared" : "mine") === mine).map((r) => r.e)} can={!q} />); }
      if (when !== prev) { prev = when; above.push(<li key={`G-${mine}-${when}`} className="items__letter items__when"><span>{at === null ? t("Restano finché non le elimini", "Kept until you delete them") : t(`Vengono eliminate ${inDays(daysLeft(at))}`, `Deleted ${inDays(daysLeft(at))}`)}</span></li>); }
      return [...above, row];
    }
    return head ? [<li key={`L-${L}`} className="items__letter" data-letter={L} aria-hidden="true"><span>{L}</span></li>, row] : row; })}{groups && !part0 ? heads(groups.list.length - 1) : null}</ul>;
}
/** Quello che compare in fondo a una scheda lunga si porta in vista. */
const intoView = (el: HTMLElement | null) => el?.scrollIntoView({ block: "nearest", behavior: "smooth" });
const inDays = (n: number) => new Intl.RelativeTimeFormat(t("it", "en"), { numeric: "auto" }).format(n, "day");
/** Testata di una delle due parti del cestino, con il pulsante per svuotarla. */
function TrashPart({ shared, list, can }: { shared: boolean; list: Entry[]; can: boolean }) {
  const s = useSafe(), [ask, setAsk] = useState(false), { busy, run } = useAction(), es = list.filter((e) => s.vaults.find((v) => v.id === e.vault)?.role !== "reader"), n = es.length;
  return <li className="items__part"><div><h2>{shared ? t("Condivise", "Shared") : t("Solo tue", "Only yours")} <span className="n">{list.length}</span></h2>{shared ? <p className="muted small">{t("Le vedono anche le altre persone della cassaforte.", "Other people in the vault see them too.")}</p> : null}</div>
    {can && n ? <Btn sm kind="danger" icon="trash" onClick={() => setAsk(true)}>{t("Svuota", "Empty")}</Btn> : null}
    {ask ? <Dialog title={t(`Eliminare per sempre ${n} ${n === 1 ? "voce" : "voci"}?`, `Delete ${n} ${n === 1 ? "item" : "items"} forever?`)} close={() => setAsk(false)}><p>{shared ? t("Spariranno per tutte le persone della cassaforte, con i loro allegati. Non si può annullare.", "They will disappear for everyone in the vault, with their attachments. This cannot be undone.") : t("Spariranno da tutti i dispositivi, con i loro allegati. Non si può annullare.", "They will disappear from all devices, with their attachments. This cannot be undone.")}</p><SealWarn list={es.map((e) => e.data)} /><div className="dlg__acts"><Btn onClick={() => setAsk(false)}>{t("Annulla", "Cancel")}</Btn><Btn kind="danger" busy={busy} onClick={() => void run(async () => { await safe.removeMany(es.map((e) => e.id)); setAsk(false); toast(t("Cestino svuotato", "Trash emptied")); })}>{t("Elimina per sempre", "Delete forever")}</Btn></div></Dialog> : null}</li>;
}
function Hl({ text, q }: { text: string; q: string }) {
  if (!q) return <>{text}</>;
  const words = norm(q).split(/\s+/).filter(Boolean), n = norm(text), marks: [number, number][] = [];
  for (const w of words) { let i = n.indexOf(w); while (i >= 0) { marks.push([i, i + w.length]); i = n.indexOf(w, i + w.length); } }
  if (!marks.length || n.length !== text.length) return <>{text}</>;
  marks.sort((a, b) => a[0] - b[0]); const out: ReactNode[] = []; let at = 0;
  for (const [a, b] of marks) { if (a < at) continue; if (a > at) out.push(text.slice(at, a)); out.push(<mark key={a}>{text.slice(a, b)}</mark>); at = b; }
  out.push(text.slice(at)); return <>{out}</>;
}
interface Calls { open: (e: Entry, ev?: React.MouseEvent) => void; menu: (e: Entry, x: number, y: number) => void; drag: (id: string) => string[] }
/** In che cartella sta, con icona e colore suoi: nei risultati di ricerca e negli elenchi senza sezioni. */
function InFolder({ vault, path }: { vault: string; path: string }) {
  const st = lookOf(vault, path);
  return <em className="item__folder" title={path.split("/").join(" / ")} style={css({ "--c": folderColor(vault, path) ?? "var(--ink-2)" })}><Glyph icon={st.icon} size={13} fallback={<Icon name="folder" size={13} />} /><span>{path.slice(path.lastIndexOf("/") + 1)}</span></em>;
}
const Row = memo(function Row({ deep, e, q, out, enter, on, picked, calls, ctx }: { deep: number; ctx: boolean; calls: Calls; e: Entry; q: string; out: boolean; enter?: number; on: boolean; picked: boolean }) {
  const s = useSafe(), v = s.vaults.find((x) => x.id === e.vault), sub = subtitle(e.data), rw = v?.role !== "reader", btn = useRef<HTMLButtonElement>(null), coming = enter !== undefined && enter >= 0 && enter < 24, [quick] = useState(enter !== undefined && enter < 0 ? (enter > -25 ? " is-quick" : " is-still") : "");
  // l'ingresso si anima solo per le voci in vista e una volta sola: finito, la classe si toglie, se no scorrendo ripartirebbe
  const [fresh, setFresh] = useState(coming); useEffect(() => { if (!fresh) return; const h = setTimeout(() => setFresh(false), 1300); return () => clearTimeout(h); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // entrando la voce si decifra, uscendo si cifra (cipher.ts)
  useLayoutEffect(() => { const el = btn.current; if (!el) return; if (out) return cipher(el, { dur: 300, encrypt: true, skip: ".item__pick" }); if (coming) return cipher(el, { delay: Math.min(enter!, 14) * 34, dur: 520, skip: ".item__pick" }); }, [out, coming]); // eslint-disable-line react-hooks/exhaustive-deps
  return <li data-id={out ? undefined : e.id} onContextMenu={out ? undefined : (ev) => { ev.preventDefault(); const r = ev.currentTarget.getBoundingClientRect(); calls.menu(e, ev.clientX || r.left + 48, ev.clientY || r.bottom - 8); }} className={`item${quick}${on ? " is-on" : ""}${ctx ? " is-ctx" : ""}${picked ? " is-picked" : ""}${out ? " is-out" : fresh ? " is-in" : ""}`} style={css({ "--i": coming ? Math.min(enter!, 14) : 0, ...(deep ? { "--d": Math.min(deep, 3) } : {}) })} aria-hidden={out || undefined}>
    <button ref={btn} type="button" className="item__open" aria-current={on || undefined} aria-pressed={picked || undefined} tabIndex={out ? -1 : 0} draggable={rw && !out} onDragStart={(ev) => dragStart(calls.drag(e.id))(ev)} onDragEnd={dragEnd} onClick={(ev) => calls.open(e, ev)}>
      <span className="item__pick" aria-hidden="true"><Icon name="check" size={14} /></span><Tile e={e} /><span className="item__txt"><b><Hl text={e.data.title || t("Senza nome", "Untitled")} q={q} /></b><small className="item__sub"><span>{sub ? <Hl text={sub} q={q} /> : TYPES[e.data.type].one}</span>{e.data.folder ? <InFolder vault={e.vault} path={e.data.folder} /> : null}</small></span></button>
    <span className="item__end">{e.pending ? <i className="pend" title={t("Da sincronizzare", "Waiting to sync")} /> : null}{e.data.files?.length ? <Icon name="attach" size={14} /> : null}{e.data.fav ? <Icon name="star" size={14} /> : null}{v?.kind === "shared" ? <VaultDot v={v} /> : null}{e.data.password ? <CopyBtn small secret value={e.data.password} label={t("Copia la password", "Copy password")} /> : null}</span></li>;
});
function Bulk({ ids, trash, clear, all, at, closeMenu }: { ids: string[]; trash: boolean; clear: () => void; all: () => void; at: { x: number; y: number } | null; closeMenu: () => void }) {
  const s = useSafe(), [mv, setMv] = useState(false), [tag, setTag] = useState(false), [kill, setKill] = useState(false), [bin, setBin] = useState(false), [sites, setSites] = useState(false), { busy, run } = useAction();
  const es = ids.map((id) => s.items.get(id)!).filter((e) => e && s.vaults.find((v) => v.id === e.vault)?.role !== "reader"), favs = es.every((e) => e.data.fav);
  const upd = (f: (d: Item) => Item, msg: string) => void run(async () => { const before = es.map((e) => e.data); await safe.saveMany(es.map((e) => ({ e, data: f(e.data) }))); clear(); toast(msg, "ok", () => void safe.saveMany(es.map((e, i) => ({ e: safe.getState().items.get(e.id)!, data: before[i] })).filter((x) => x.e))); });
  const back = () => upd((d) => ({ ...d, trashedAt: undefined }), t("Ripristinate", "Restored"));
  const acts: { icon: IconName; l: string; f: () => void; bad?: boolean }[] = [
    { icon: "move", l: t("Sposta in una cartella", "Move to a folder"), f: () => setMv(true) },
    { icon: "star", l: favs ? t("Togli dalle preferite", "Remove from favourites") : t("Aggiungi alle preferite", "Add to favourites"), f: () => upd((d) => ({ ...d, fav: !favs }), favs ? t("Tolte dalle preferite", "Removed from favourites") : t("Aggiunte alle preferite", "Added to favourites")) },
    { icon: "tag", l: t("Aggiungi un'etichetta", "Add a tag"), f: () => setTag(true) },
    ...(LOCAL ? [] : [{ icon: "globe" as const, l: t("Icone e siti", "Icons and websites"), f: () => setSites(true) }]),
    { icon: "trash", l: t("Sposta nel cestino", "Move to trash"), f: () => setBin(true), bad: true },
  ];
  return <div className="bulk" role="toolbar" aria-label={t("Azioni sulle voci scelte", "Actions on selected items")}>
    <span className="bulk__n"><b>{ids.length}</b> {t("scelte", "selected")}</span>
    {trash ? <><Btn sm busy={busy} onClick={back}>{t("Ripristina", "Restore")}</Btn><Btn sm kind="danger" onClick={() => setKill(true)}>{t("Elimina per sempre", "Delete forever")}</Btn></>
      : acts.map((x) => <IconBtn key={x.l} icon={x.icon} className={x.icon === "star" && favs ? "is-on" : ""} label={x.l} onClick={x.f} />)}
    <IconBtn icon="select" label={t("Scegli tutte", "Select all")} onClick={all} /><IconBtn icon="x" label={t("Annulla la scelta", "Clear selection")} onClick={clear} />
    {at ? <Menu key={`${at.x},${at.y}`} at={at} close={closeMenu} items={[...(trash ? [{ icon: "refresh" as const, l: t("Ripristina", "Restore"), f: back }, { icon: "trash" as const, l: t("Elimina per sempre", "Delete forever"), f: () => setKill(true), bad: true }] : acts), { icon: "x", l: t("Annulla la scelta", "Clear selection"), f: clear }]} /> : null}
    {mv ? <FolderPick title={t(`Sposta ${es.length} voci`, `Move ${es.length} items`)} close={() => setMv(false)} done={async (v, p) => { await moveTo(es.map((e) => e.id), v, p); clear(); toast(t("Spostate", "Moved")); }} /> : null}
    {sites ? <SitesDialog list={es} close={() => setSites(false)} /> : null}
    {tag ? <TagDialog close={() => setTag(false)} done={(g) => upd((d) => ({ ...d, tags: [...new Set([...(d.tags ?? []), g])] }), t(`Etichetta "${g}" aggiunta`, `Tag "${g}" added`))} /> : null}
    {bin ? <Dialog title={t(`Eliminare ${es.length} ${es.length === 1 ? "voce" : "voci"}?`, `Delete ${es.length} items?`)} close={() => setBin(false)}><p>{t("Vanno nel cestino: da lì puoi ancora ripristinarle.", "They go to the trash: you can still restore them from there.")}</p><SealWarn list={es.map((e) => e.data)} /><div className="dlg__acts"><Btn onClick={() => setBin(false)}>{t("Annulla", "Cancel")}</Btn><Btn kind="danger" autoFocus onClick={() => { setBin(false); const now = Date.now(); upd((d) => ({ ...d, trashedAt: now }), t(`${es.length} nel cestino`, `${es.length} moved to trash`)); }}>{t("Elimina", "Delete")}</Btn></div></Dialog> : null}
    {kill ? <Dialog title={t(`Eliminare per sempre ${es.length} voci?`, `Delete ${es.length} items forever?`)} close={() => setKill(false)}><p>{t("Spariranno da tutti i dispositivi. Non si può annullare.", "They will disappear from every device. This cannot be undone.")}</p><SealWarn list={es.map((e) => e.data)} /><div className="dlg__acts"><Btn onClick={() => setKill(false)}>{t("Tieni", "Keep")}</Btn><Btn kind="danger" busy={busy} onClick={() => void run(async () => { for (const e of es) { for (const a of e.data.files ?? []) await safe.dropFile(a.id).catch(() => {}); await safe.remove(e.id); } setKill(false); clear(); })}>{t("Elimina", "Delete")}</Btn></div></Dialog> : null}
  </div>;
}
function TagDialog({ close, done }: { close: () => void; done: (tag: string) => void }) {
  const [v, setV] = useState("");
  return <Dialog title={t("Aggiungi un'etichetta", "Add a tag")} close={close}><form className="stack" onSubmit={(e) => { e.preventDefault(); if (v.trim()) { done(v.trim().slice(0, 40)); close(); } }}><Field label={t("Etichetta", "Tag")} value={v} onChange={(e) => setV(e.target.value)} autoFocus maxLength={40} /><div className="dlg__acts"><Btn onClick={close}>{t("Annulla", "Cancel")}</Btn><Btn kind="primary" type="submit" disabled={!v.trim()}>{t("Aggiungi", "Add")}</Btn></div></form></Dialog>;
}
function KindPick({ close, pick }: { close: () => void; pick: (k: Kind) => void }) {
  return <Dialog title={t("Che cosa vuoi salvare?", "What do you want to save?")} close={close} wide><div className="kinds">{KIND_ORDER.map((k, i) => <button key={k} type="button" className="kind" style={css({ "--i": i })} onClick={() => pick(k)}><span className="tile"><Icon name={k} size={20} /></span>{TYPES[k].one}</button>)}</div></Dialog>;
}
// segno della serratura, disegnato a tratto (21/12/2026: l'occhio e' stato tolto, la home ha il caveau)
const Keyhole = () => <svg className="keymark" viewBox="-40 -52 80 104" aria-hidden="true"><circle cx="0" cy="-14" r="17" pathLength="1" /><path d="M-8 -1 -15 34H15L8 -1" pathLength="1" /><circle cx="0" cy="0" r="48" pathLength="1" className="keymark__ring" /></svg>;
function EmptyMark() { return <span className="empty__eye"><Keyhole /></span>; }
function Idle({ n }: { n: number }) {
  return <div className="vault__idle"><Keyhole /><p className="muted small">{n ? t("Scegli una voce dall'elenco, oppure trascinala in una cartella.", "Pick an item from the list, or drag it into a folder.") : ""}</p></div>;
}

// ---------- scheda ----------
const Line = ({ label, children, copy, secret, end }: { label: string; children: ReactNode; copy?: string; secret?: boolean; end?: ReactNode }) => <div className="line"><div className="line__txt"><small>{label}</small><div className="line__v">{children}</div></div><div className="line__end">{end}{copy ? <CopyBtn value={copy} secret={secret} /> : null}</div></div>;
function Secret({ label, value, long }: { label: string; value: string; long?: boolean }) { const [on, setOn] = useState(false); return <Line label={label} copy={value} secret end={<IconBtn icon={on ? "eyeoff" : "eye"} label={on ? t("Nascondi", "Hide") : t("Mostra", "Show")} onClick={() => setOn(!on)} />}>{long ? (on ? <pre className="mono keytext">{value}</pre> : <span className="decode"><span className="dot">••••••••••••</span></span>) : <DotRead key={String(on)} value={value} hidden={!on} label={label} />}</Line>; }
function Totp({ value }: { value: string }) {
  const o = useMemo(() => parseOtp(value), [value]), [code, setCode] = useState(""), [left, setLeft] = useState(1);
  useEffect(() => { if (!o) return; let ok = true, step = -1; const f = () => { const now = Date.now() / 1000, st = Math.floor(now / o.period); setLeft(1 - (now % o.period) / o.period); if (st !== step) { step = st; void otpCode(o).then((c) => { if (ok) setCode(c); }); } }; f(); const h = setInterval(f, 500); return () => { ok = false; clearInterval(h); }; }, [o]);
  if (!o) return <Line label={t("Codice 2FA", "2FA code")}><span className="danger">{t("Chiave non valida", "Invalid key")}</span></Line>;
  return <Line label={t("Codice 2FA", "2FA code")} copy={code} secret end={<svg className={`ring${left * o.period < 6 ? " is-low" : ""}`} viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><circle cx="12" cy="12" r="9" pathLength="1" /><circle cx="12" cy="12" r="9" pathLength="1" style={{ strokeDashoffset: 1 - left }} /></svg>}><span className="mono totp" key={code}>{[...code].map((c, i) => <span key={i} style={css({ "--i": i })}>{c}</span>)}</span></Line>;
}
const days = (ms: number) => Math.round(ms / 864e5);
function When({ at, what }: { at: number; what: string }) { const d = days(at - Date.now()); return <span className={d < 0 ? "danger" : d < 30 ? "wait" : ""}>{date(at)} · {d < 0 ? t(`${what} da ${-d} giorni`, `${what} ${-d} days ago`) : d === 0 ? t("oggi", "today") : t(`tra ${d} giorni`, `in ${d} days`)}</span>; }

/** Eliminare la chiave vuol dire perdere il contenuto: si dice prima. */
const SealWarn = ({ list }: { list: Item[] }) => { const n = list.filter((d) => d.seal).length; return n ? <Notice>{list.length === 1 ? t("Questa voce ha la chiave di un contenuto cifrato: senza, quel file o quel testo non si apre più, nemmeno con Safe.", "This item holds the key to encrypted content: without it that file or text can never be opened again, not even by Safe.") : t(`${n === 1 ? "Una di queste voci ha" : `${n} di queste voci hanno`} la chiave di un contenuto cifrato: senza, non si apre più.`, `${n} of these items ${n === 1 ? "holds" : "hold"} the key to encrypted content: without it, that content can never be opened again.`)}</Notice> : null; };
type Ask = "move" | "share" | "bin" | "kill";
/** Le finestre delle azioni su una voce: le stesse dalla scheda e dal tasto destro. */
function ItemDialogs({ e, ask, close, moved, gone }: { e: Entry; ask: Ask; close: () => void; moved: (id: string) => void; gone: () => void }) {
  const d = e.data, v = useSafe().vaults.find((x) => x.id === e.vault);
  const trash = async () => { await safe.save(e.vault, e.id, { ...d, trashedAt: Date.now() }, e); const after = safe.getState().items.get(e.id); gone(); toast(t("Spostata nel cestino", "Moved to trash"), "ok", () => void safe.save(e.vault, e.id, { ...d, trashedAt: undefined }, after)); };
  return <>
      {ask === "share" ? <Share e={e} close={() => close()} moved={moved} /> : null}
      {ask === "move" ? <FolderPick title={t(`Sposta "${d.title}"`, `Move "${d.title}"`)} vault={e.vault} path={d.folder} close={() => close()} done={async (vv, p) => { const [n] = await moveTo([e.id], vv, p); if (n && n !== e.id) moved(n); toast(t("Spostata", "Moved")); }} /> : null}
      {ask === "bin" ? <Dialog title={t(`Eliminare "${d.title}"?`, `Delete "${d.title}"?`)} close={() => close()}><p>{t(`Va nel cestino${v && v.members.length > 1 ? ", anche per le altre persone della cassaforte" : ""}: da lì puoi ancora ripristinarla.`, `It goes to the trash${v && v.members.length > 1 ? ", for everyone in the vault too" : ""}: you can still restore it from there.`)}</p><SealWarn list={[d]} /><div className="dlg__acts"><Btn onClick={() => close()}>{t("Annulla", "Cancel")}</Btn><Btn kind="danger" autoFocus onClick={() => { close(); void trash(); }}>{t("Elimina", "Delete")}</Btn></div></Dialog> : null}
      {ask === "kill" ? <Dialog title={t("Eliminare per sempre?", "Delete forever?")} close={() => close()}><p>{t(`"${d.title}" sparirà da tutti i dispositivi${v && v.members.length > 1 ? " e per tutte le persone della cassaforte" : ""}. Non si può annullare.`, `"${d.title}" will disappear from every device${v && v.members.length > 1 ? " and for everyone in the vault" : ""}. This cannot be undone.`)}</p><SealWarn list={[d]} /><div className="dlg__acts"><Btn onClick={() => close()}>{t("Tieni", "Keep")}</Btn><Btn kind="danger" onClick={() => { void (async () => { for (const a of d.files ?? []) await safe.dropFile(a.id).catch(() => {}); await safe.remove(e.id); })(); close(); gone(); }}>{t("Elimina", "Delete")}</Btn></div></Dialog> : null}
  </>;
}
/** Tasto destro su una voce dell'elenco. */
function ItemMenu({ e, at, close, edit, open, select, moved, gone }: { e: Entry; at: { x: number; y: number }; close: () => void; edit: () => void; open: () => void; select: () => void; moved: (id: string) => void; gone: () => void }) {
  const s = useSafe(), d = e.data, rw = s.vaults.find((v) => v.id === e.vault)?.role !== "reader", [ask, setAsk] = useState<Ask | null>(null), picking = useRef(false);
  const cp = (v: string, secret: boolean, msg: string) => void copy(v, secret).then(() => toast(msg)).catch(() => toast(t("Copia non riuscita.", "Copy failed."), "err")), otp = d.totp ? parseOtp(d.totp) : null, link = d.urls?.map((u) => safeLink(u)).find(Boolean), put = (x: Partial<Item>) => void safe.save(e.vault, e.id, { ...d, ...x }).catch((x) => toast(safe.message(x), "err"));
  const want = (a: Ask) => () => { picking.current = true; setAsk(a); };
  if (ask) return <ItemDialogs e={e} ask={ask} close={close} moved={moved} gone={gone} />;
  // il menu si chiude prima di eseguire la scelta: se la scelta apre una finestra, questo componente resta
  return <Menu at={at} close={() => setTimeout(() => { if (!picking.current) close(); })} items={[
    { icon: "eye", l: t("Apri", "Open"), f: open },
    ...(d.trashedAt ? [] : [
      ...(d.password ? [{ icon: "copy" as const, l: t("Copia la password", "Copy password"), f: () => cp(d.password!, true, t("Password copiata", "Password copied")) }] : []),
      ...(d.username ? [{ icon: "copy" as const, l: t("Copia il nome utente", "Copy username"), f: () => cp(d.username!, false, t("Nome utente copiato", "Username copied")) }] : []),
      ...(otp ? [{ icon: "clock" as const, l: t("Copia il codice 2FA", "Copy 2FA code"), f: () => void otpCode(otp).then((c) => cp(c, true, t("Codice 2FA copiato", "2FA code copied"))) }] : []),
      ...(link ? [{ icon: "open" as const, l: t("Apri il sito", "Open website"), f: () => void window.open(link, "_blank", "noopener,noreferrer") }] : []),
      ...(rw ? [{ icon: "edit" as const, l: t("Modifica", "Edit"), f: edit }, { icon: "star" as const, l: d.fav ? t("Togli dalle preferite", "Remove from favourites") : t("Aggiungi alle preferite", "Add to favourites"), f: () => put({ fav: !d.fav }) }, { icon: "move" as const, l: t("Sposta", "Move"), f: want("move") }, ...(LOCAL ? [] : [{ icon: "share" as const, l: t("Condividi", "Share"), f: want("share") }])] : []),
    ]),
    { icon: "select", l: t("Seleziona", "Select"), f: select },
    ...(!rw ? [] : d.trashedAt ? [{ icon: "refresh" as const, l: t("Ripristina", "Restore"), f: () => put({ trashedAt: undefined }) }, { icon: "trash" as const, l: t("Elimina per sempre", "Delete forever"), f: want("kill"), bad: true }] : [{ icon: "trash" as const, l: t("Sposta nel cestino", "Move to trash"), f: want("bin"), bad: true }]),
  ]} />;
}

function Detail({ e, close, edit, moved }: { e: Entry; close: () => void; edit: () => void; moved: (id: string) => void }) {
  const s = useSafe(), d = e.data, v = s.vaults.find((x) => x.id === e.vault), rw = v?.role !== "reader", [ask, setAsk] = useState<Ask | null>(null), [hist, setHist] = useState(false), def = TYPES[d.type], x = d.extra ?? {};
  const exp = expiryOf(d), due = rotateDue(d), cmd = d.type === "server" ? sshCommand(d) : null, change = d.urls?.map((u) => changePasswordUrl(u)).find(Boolean), look = d.folder ? lookOf(e.vault, d.folder) : {};
  return (
    <article className="card detail">
      <header className="detail__head"><IconBtn icon="back" label={t("Torna all'elenco", "Back to list")} className="detail__back" onClick={close} /><Tile e={e} big /><div className="detail__title"><h2>{d.title || t("Senza nome", "Untitled")}</h2>
        <p className="small muted crumbs"><button type="button" className="textbtn" onClick={() => setFilter({ k: "vault", vault: e.vault })}><VaultDot v={v} /> {v?.name}</button>{d.folder ? d.folder.split("/").map((p, i, a) => <button type="button" key={i} className="textbtn" style={i === a.length - 1 && paint(look.color) ? css({ color: paint(look.color)! }) : undefined} onClick={() => setFilter({ k: "folder", vault: e.vault, path: a.slice(0, i + 1).join("/") })}><Icon name="chev" size={12} />{p}</button>) : null}{v && v.members.length > 1 ? <span> · {t(`${v.members.length} persone`, `${v.members.length} people`)}</span> : null}</p></div>
        <div className="detail__acts">{d.trashedAt ? null : <IconBtn icon="star" className={d.fav ? "is-on" : ""} aria-pressed={!!d.fav} label={t("Preferita", "Favourite")} disabled={!rw} onClick={() => void safe.save(e.vault, e.id, { ...d, fav: !d.fav })} />}{rw && !d.trashedAt ? <><IconBtn icon="move" label={t("Sposta", "Move")} onClick={() => setAsk("move")} />{LOCAL ? null : <IconBtn icon="share" label={t("Condividi", "Share")} onClick={() => setAsk("share")} />}<IconBtn icon="edit" label={t("Modifica", "Edit")} onClick={edit} /><IconBtn icon="trash" label={t("Sposta nel cestino", "Move to trash")} onClick={() => setAsk("bin")} /></> : null}<IconBtn icon="x" label={t("Chiudi", "Close")} className="detail__x" onClick={close} /></div></header>
      <div className="detail__body">
      {d.trashedAt ? <div className="notice notice--info"><Icon name="trash" size={18} /><div>{t("Nel cestino da", "In trash since")} {date(d.trashedAt)}. {(() => { const at = safe.trashGoes(e); return at === null ? null : t(`Viene eliminata ${inDays(daysLeft(at))}.`, `Deleted ${inDays(daysLeft(at))}.`); })()}{rw ? <div className="row"><Btn sm onClick={() => void safe.save(e.vault, e.id, { ...d, trashedAt: undefined })}>{t("Ripristina", "Restore")}</Btn><Btn sm kind="danger" onClick={() => setAsk("kill")}>{t("Elimina per sempre", "Delete forever")}</Btn></div> : null}</div></div> : null}
      {due && due < Date.now() + 7 * 864e5 ? <div className="notice notice--info"><Icon name="clock" size={18} /><div>{due < Date.now() ? t("È ora di cambiare questa password.", "Time to change this password.") : t("Fra pochi giorni è ora di cambiare questa password.", "This password is due for a change soon.")}{change ? <div className="row"><a className="btn btn--sm" href={change} target="_blank" rel="noopener noreferrer"><Icon name="open" size={16} />{t("Apri la pagina per cambiarla", "Open the change page")}</a></div> : null}</div></div> : null}
      <div className="lines">
        {def.fields.filter((f) => f.k === "host" || f.k === "engine" || f.k === "bank" || f.k === "kind" || f.k === "product").map((f) => (x[f.k] ? <Line key={f.k} label={f.l} copy={x[f.k]}><span className={f.mono ? "mono" : ""}>{x[f.k]}</span></Line> : null))}
        {d.username ? <Line label={d.type === "login" ? t("Nome utente", "Username") : t("Utente", "User")} copy={d.username}><DotRead value={d.username} /></Line> : null}
        {d.wifi?.ssid ? <Line label={t("Rete", "Network")} copy={d.wifi.ssid}>{d.wifi.ssid}</Line> : null}
        {d.password ? <Secret label="Password" value={d.password} /> : null}
        {d.totp ? <Totp value={d.totp} /> : null}
        {d.passkeys?.map((k) => <Line key={k.id} label="Passkey"><span>{k.rpId}{k.name && k.name !== d.username ? ` · ${k.name}` : ""}</span><small className="muted"> {t("creata il", "created")} {dateTime(k.createdAt)}</small></Line>)}
        {cmd ? <Line label={t("Comando", "Command")} copy={cmd}><span className="mono">{cmd}</span></Line> : null}
        {d.card?.number ? <Secret label={t("Numero", "Number")} value={d.card.number} /> : null}{d.card?.holder ? <Line label={t("Titolare", "Holder")} copy={d.card.holder}>{d.card.holder}</Line> : null}{d.card?.expiry ? <Line label={t("Scadenza", "Expiry")} copy={d.card.expiry}><span className="mono">{d.card.expiry}</span></Line> : null}{d.card?.cvv ? <Secret label="CVV" value={d.card.cvv} /> : null}{d.card?.pin ? <Secret label="PIN" value={d.card.pin} /> : null}
        {def.fields.filter((f) => !["host", "engine", "bank", "kind", "product"].includes(f.k)).map((f) => (!x[f.k] ? null : f.secret ? <Secret key={f.k} label={f.l} value={x[f.k]} long={f.long} /> : <Line key={f.k} label={f.l} copy={x[f.k]}>{f.long ? <pre className={`keytext${f.mono ? " mono" : ""}`}>{x[f.k]}</pre> : <span className={f.mono ? "mono" : ""}>{x[f.k]}</span>}</Line>))}
        {d.urls?.filter(Boolean).map((u, i) => { const l = safeLink(u); return <Line key={i} label={t("Sito", "Website")} copy={u} end={l ? <a className="icobtn" href={l} target="_blank" rel="noopener noreferrer" aria-label={t("Apri il sito", "Open website")} data-tip={t("Apri il sito", "Open website")}><Icon name="open" size={18} /></a> : null}>{host(u)}</Line>; })}
        {exp ? <Line label={t("Scadenza", "Expires")}><When at={exp} what={t("scaduta", "expired")} /></Line> : null}
        {due ? <Line label={t(`Da cambiare ogni ${d.rotate} giorni`, `Change every ${d.rotate} days`)}><When at={due} what={t("in ritardo", "overdue")} /></Line> : null}
        {d.fields?.map((f, i) => (f.hidden ? <Secret key={i} label={f.label} value={f.value} /> : <Line key={i} label={f.label} copy={f.value}>{f.value}</Line>))}
        {d.notes ? <Line label={t("Note", "Notes")} copy={d.notes}><p className="notes">{d.notes}</p></Line> : null}
      </div>
      {d.tags?.length ? <div className="chips">{d.tags.map((g) => <button key={g} type="button" className="chip" onClick={() => setFilter({ k: "tag", tag: g })}><Icon name="tag" size={14} />{g}</button>)}</div> : null}
      {d.seal && !d.trashedAt ? <div className="row"><Btn sm icon="seal" onClick={() => openSealed(e.id)}>{d.seal.kind === "text" ? t("Apri il testo cifrato", "Open the encrypted text") : t("Apri il file cifrato", "Open the encrypted file")}</Btn></div> : null}
      <Files e={e} rw={rw && !d.trashedAt} />
      {d.type === "wifi" && d.wifi?.ssid ? <div className="qrbox"><Qr text={wifiQr(d)} label={t("Codice QR per collegarsi", "QR code to connect")} /><p className="small muted">{t("Chi lo inquadra con il telefono si collega alla rete, senza scrivere la password.", "Anyone who scans it with their phone joins the network without typing the password.")}</p></div> : null}
      {hist ? <div className="lines" ref={intoView}>{d.history!.map((h) => <Secret key={h.at} label={date(h.at)} value={h.password} />)}</div> : null}
      </div>
      <footer className="detail__foot small muted"><span>{t("Modificata", "Edited")} {ago(d.updatedAt)}</span>{change && !due ? <a className="textbtn" href={change} target="_blank" rel="noopener noreferrer">{t("Cambia la password sul sito", "Change password on the site")}</a> : null}{d.history?.length ? <button type="button" className="textbtn" aria-expanded={hist} onClick={() => setHist(!hist)}>{t(`Password precedenti (${d.history.length})`, `Previous passwords (${d.history.length})`)}</button> : null}</footer>
      {ask ? <ItemDialogs e={e} ask={ask} close={() => setAsk(null)} moved={moved} gone={close} /> : null}
    </article>
  );
}

/** Allegati: si cifrano qui con una chiave loro, che resta dentro la voce. */
const MAX_FILE = 25 * 1048576, tooBig = (f: File) => safe.fail(t(`"${f.name}" supera i 25 MB.`, `"${f.name}" is over 25 MB.`));
async function attach(id: string, list: File[]) {
  let cur = safe.getState().items.get(id)!;
  for (const f of list) { if (f.size > MAX_FILE) throw tooBig(f); const a = await safe.uploadFile(cur.vault, cur.id, f, f.name); cur = safe.getState().items.get(id)!; await safe.save(cur.vault, cur.id, { ...cur.data, files: [...(cur.data.files ?? []), a] }, cur); cur = safe.getState().items.get(id)!; }
}
function Files({ e, rw }: { e: Entry; rw: boolean }) {
  const files = e.data.files ?? [], pick = useRef<HTMLInputElement>(null), { busy, error, run } = useAction(), [drop, setDrop] = useState<Attachment | null>(null), [over, setOver] = useState(false);
  const add = (list: FileList | File[]) => void run(async () => { await attach(e.id, [...list]); toast(t("Allegato", "Attached")); });
  const get = (a: Attachment) => void run(async () => { await saveBlob(a.name, await safe.openFile(e.vault, a)); });
  const del = (a: Attachment) => void run(async () => { const cur = safe.getState().items.get(e.id)!; await safe.save(cur.vault, cur.id, { ...cur.data, files: (cur.data.files ?? []).filter((x) => x.id !== a.id) }, cur); await safe.dropFile(a.id).catch(() => {}); setDrop(null); });
  if (!files.length && !rw) return null;
  return <section className={`files${over ? " is-over" : ""}`} onDragOver={(ev) => { if (rw && ev.dataTransfer.types.includes("Files")) { ev.preventDefault(); setOver(true); } }} onDragLeave={() => setOver(false)} onDrop={(ev) => { if (!rw || !ev.dataTransfer.files.length) return; ev.preventDefault(); setOver(false); add(ev.dataTransfer.files); }}>
    {files.length ? <ul className="lines">{files.map((a) => <li key={a.id} className="line"><Icon name="attach" size={18} /><div className="line__txt"><div className="line__v">{a.name}</div><small>{size(a.size)}</small></div><div className="line__end"><IconBtn icon="down" label={t("Scarica", "Download")} onClick={() => get(a)} />{rw ? <IconBtn icon="x" label={t("Togli", "Remove")} onClick={() => setDrop(a)} /> : null}</div></li>)}</ul> : null}
    {rw ? <button type="button" className="files__add" disabled={busy} onClick={() => pick.current?.click()}><Icon name="attach" size={18} />{busy ? t("Cifro e carico…", "Encrypting and uploading…") : t("Allega un file, o trascinalo qui", "Attach a file, or drop it here")}<small>{t("Fino a 25 MB, cifrato prima di partire", "Up to 25 MB, encrypted before it leaves")}</small></button> : null}
    <input ref={pick} type="file" multiple hidden onChange={(ev) => { if (ev.target.files?.length) add(ev.target.files); ev.target.value = ""; }} />
    {error ? <Notice>{error}</Notice> : null}
    {drop ? <Dialog title={t(`Togliere "${drop.name}"?`, `Remove "${drop.name}"?`)} close={() => setDrop(null)}><p>{t("Il file viene cancellato dal server.", "The file is deleted from the server.")}</p><div className="dlg__acts"><Btn onClick={() => setDrop(null)}>{t("Tieni", "Keep")}</Btn><Btn kind="danger" busy={busy} onClick={() => del(drop)}>{t("Togli", "Remove")}</Btn></div></Dialog> : null}
  </section>;
}

// ---------- condivisione ----------
function Share({ e, close, moved }: { e: Entry; close: () => void; moved: (id: string) => void }) {
  const [how, setHow] = useState<"people" | "link">("people");
  return <Dialog title={t(`Condividi "${e.data.title}"`, `Share "${e.data.title}"`)} close={close}>
    <Seg label={t("Come", "How")} value={how} set={setHow} options={[{ v: "people", l: t("Con chi usa Safe", "With Safe users") }, { v: "link", l: t("Con un link", "With a link") }]} />
    {how === "people" ? <SharePeople e={e} close={close} moved={moved} /> : <ShareLink e={e} close={close} />}
  </Dialog>;
}
function ShareLink({ e, close }: { e: Entry; close: () => void }) {
  const [exp, setExp] = useState(864e5), [views, setViews] = useState<number | null>(1), [pw, setPw] = useState(""), [url, setUrl] = useState(""), { busy, error, run } = useAction();
  if (url) return <><p className="muted">{t("Manda il link a chi deve riceverla. Si apre senza Safe; chi lo riceve non vede le altre tue voci.", "Send the link to the recipient. It opens without Safe; they cannot see your other items.")}{pw ? t(" La password del link mandala per un'altra strada.", " Send the link password another way.") : ""}</p><div className="linkbox"><span className="mono">{url}</span><CopyBtn value={url} secret label={t("Copia il link", "Copy link")} /></div><div className="dlg__acts"><Btn kind="primary" onClick={close}>{t("Fatto", "Done")}</Btn></div></>;
  return <>
    <p className="muted">{t("Crea un link cifrato con una copia di questa voce, per chi non ha Safe. La chiave sta nel link: il server non può leggerla.", "Create an encrypted link with a copy of this item, for people without Safe. The key is in the link: the server cannot read it.")}</p>
    <Seg label={t("Scade dopo", "Expires after")} value={exp} set={setExp} options={[{ v: 3600e3, l: t("1 ora", "1 hour") }, { v: 864e5, l: t("1 giorno", "1 day") }, { v: 7 * 864e5, l: t("7 giorni", "7 days") }, { v: 30 * 864e5, l: t("30 giorni", "30 days") }]} />
    <Seg label={t("Aperture", "Views")} value={views ?? 0} set={(v) => setViews(v || null)} options={[{ v: 1, l: t("Una sola", "Just one") }, { v: 5, l: "5" }, { v: 0, l: t("Senza limite", "No limit") }]} />
    <Field label={t("Password del link (facoltativa)", "Link password (optional)")} type="password" value={pw} onChange={(ev) => setPw(ev.target.value)} autoComplete="new-password" hint={t("Chi apre il link dovrà scriverla.", "Whoever opens the link will need to type it.")} />
    {error ? <Notice>{error}</Notice> : null}
    <div className="dlg__acts"><Btn onClick={close}>{t("Annulla", "Cancel")}</Btn><Btn kind="primary" busy={busy} onClick={() => void run(async () => { const { history: _h, files: _f, n: _n, ...data } = e.data; const r = await safe.createSend(data as Item, { expires: exp, views, password: pw || undefined }); setUrl(r.url); })}>{t("Crea il link", "Create link")}</Btn></div>
  </>;
}
type ShareRole = "reader" | "editor";
/** Condividere con persone di Safe vuol dire mettere la voce in una cassaforte con loro; se c'e' gia' si usa quella. */
function SharePeople({ e, close, moved }: { e: Entry; close: () => void; moved: (id: string) => void }) {
  const s = useSafe(), others = s.people.filter((p) => p.id !== s.me!.id), [who, setWho] = useState<Set<string>>(new Set()), [role, setRole] = useState<ShareRole>("editor"), [vault, setVault] = useState(""), { busy, error, run } = useAction(), shared = safe.writable().filter((v) => v.kind === "shared" && v.id !== e.vault);
  const go = () => void run(async () => {
    let target = vault;
    if (!target) { const same = shared.find((v) => v.role === "owner" && v.members.length === who.size + 1 && v.members.every((m) => m.id === s.me!.id || (who.has(m.id) && m.role === role))); target = same?.id ?? (await safe.createVault(`${s.me!.name.split(" ")[0]}, ${others.filter((p) => who.has(p.id)).map((p) => p.name.split(" ")[0]).join(", ")}`, 1 + (s.vaults.length % (COLORS.length - 1)), [...who].map((id) => ({ id, role })))); }
    moved(await safe.move(e.id, target)); toast(t("Condivisa", "Shared")); close();
  });
  return others.length ? <><p className="muted">{t("Scegli con chi. La voce si sposta in una cassaforte condivisa solo con queste persone.", "Choose who with. The item moves to a vault shared only with these people.")}</p>
    <PeoplePick others={others} who={who} setWho={setWho} role={role} setRole={setRole} shared={shared} vault={vault} setVault={setVault} />
    {error ? <Notice>{error}</Notice> : null}<div className="dlg__acts"><Btn onClick={close}>{t("Annulla", "Cancel")}</Btn><Btn kind="primary" busy={busy} disabled={!who.size && !vault} onClick={go}>{t("Condividi", "Share")}</Btn></div></>
    : <p className="muted">{t("Per ora ci sei solo tu. Un amministratore può invitare altre persone da Amministrazione; intanto puoi usare un link.", "It is just you for now. An administrator can invite people from Administration; meanwhile you can use a link.")}</p>;
}
/** Con chi: le persone e il permesso, oppure una cassaforte condivisa che c'e' gia'. */
function PeoplePick({ others, who, setWho, role, setRole, shared, vault, setVault, disabled }: { others: Person[]; who: Set<string>; setWho: (s: Set<string>) => void; role: ShareRole; setRole: (r: ShareRole) => void; shared: Vault[]; vault: string; setVault: (v: string) => void; disabled?: boolean }) {
  return <>
    <ul className="people">{others.map((p) => <li key={p.id}><label className="pick"><input type="checkbox" disabled={p.changed || disabled} checked={who.has(p.id)} onChange={() => { const n = new Set(who); if (!n.delete(p.id)) n.add(p.id); setWho(n); setVault(""); }} /><Avatar name={p.name} /><span><b>{p.name}</b><small>{p.changed ? t("Chiave cambiata: da verificare", "Key changed: needs checking") : p.email}</small></span></label></li>)}</ul>
    {who.size ? <Seg label={t("Permesso", "Permission")} value={role} set={setRole} options={[{ v: "editor", l: t("Può modificare", "Can edit") }, { v: "reader", l: t("Solo leggere", "Read only") }]} /> : null}
    {shared.length ? <><h3>{t("Oppure in una cassaforte che hai già", "Or in a vault you already have")}</h3><div className="chips">{shared.map((v) => <button type="button" key={v.id} className="chip" disabled={disabled} aria-pressed={vault === v.id} style={css({ "--c": COLORS[v.color] ?? COLORS[0] })} onClick={() => { setVault(v.id); setWho(new Set()); }}><VaultDot v={v} />{v.name}</button>)}</div></> : null}
  </>;
}
/** Condividere una cartella: diventa una cassaforte nuova con il suo nome, oppure passa intera in una che c'e' gia'. */
export function ShareFolder({ vault: from, path, close }: { vault: string; path: string; close: () => void }) {
  const s = useSafe(), name = path.slice(path.lastIndexOf("/") + 1), others = s.people.filter((p) => p.id !== s.me!.id), [who, setWho] = useState<Set<string>>(new Set()), [role, setRole] = useState<ShareRole>("editor"), [vault, setVault] = useState(""), [n, setN] = useState(0), { busy, error, run } = useAction();
  const [total] = useState(() => applyFilter([...s.items.values()], { k: "folder", vault: from, path }).length), src = s.vaults.find((v) => v.id === from), shared = safe.writable().filter((v) => v.kind === "shared" && v.id !== from);
  // se si interrompe a meta', "Condividi" riprende da dov'era, nella stessa cassaforte
  const [begun, setBegun] = useState<{ vault: string; flat: boolean } | null>(null);
  const go = () => void run(async () => {
    let to = begun;
    if (!to) {
      const st = lookOf(from, path);
      if (vault) canReceive({ vault: from, path }, vault, "");
      to = vault ? { vault, flat: false } : { vault: await safe.createVault(name, nearest(st.color) ?? 1 + (s.vaults.length % (COLORS.length - 1)), [...who].map((id) => ({ id, role }))), flat: true };
      setBegun(to);
    }
    await placeFolder({ vault: from, path }, to.vault, "", { flat: to.flat, resume: true, step: setN });
    toast(t(`"${name}" condivisa`, `"${name}" shared`)); close();
  });
  return <Dialog title={t(`Condividi "${name}"`, `Share "${name}"`)} close={() => { if (!busy) close(); }}>
    {others.length ? <>
      <p className="muted">{t(`Scegli con chi. La cartella diventa una cassaforte condivisa: ${total === 1 ? "la sua voce si sposta" : `le sue ${total} voci si spostano`} lì, con le sottocartelle.`, `Choose who with. The folder becomes a shared vault: its ${total === 1 ? "item moves" : `${total} items move`} there, with the subfolders.`)}</p>
      {src && src.members.length > 1 ? <Notice>{t(`Ora queste voci sono in "${src.name}": chi ne fa parte non le vedrà più lì.`, `These items are now in "${src.name}": its members will no longer see them there.`)}</Notice> : null}
      <PeoplePick others={others} who={who} setWho={setWho} role={role} setRole={setRole} shared={shared} vault={vault} setVault={setVault} disabled={busy || !!begun} />
      <p className="muted small">{t("Chi inviti vede anche le voci che aggiungerai lì in futuro.", "The people you add will also see the items you put there later.")}</p>
      {busy && begun && total ? <p className="muted small" role="status">{t(`Sposto ${Math.min(n + 1, total)} di ${total}`, `Moving ${Math.min(n + 1, total)} of ${total}`)}</p> : null}
      {error ? <Notice>{error}</Notice> : null}
      <div className="dlg__acts"><Btn disabled={busy} onClick={close}>{t("Annulla", "Cancel")}</Btn><Btn kind="primary" busy={busy} disabled={!who.size && !vault} onClick={go}>{begun && !busy ? t("Riprendi", "Resume") : t("Condividi", "Share")}</Btn></div>
    </> : <p className="muted">{t("Per ora ci sei solo tu. Un amministratore può invitare altre persone da Amministrazione.", "It is just you for now. An administrator can invite people from Administration.")}</p>}
  </Dialog>;
}
export const Avatar = ({ name }: { name: string }) => <span className="avatar" aria-hidden="true">{name.split(/\s+/).slice(0, 2).map((w) => [...w][0]).join("").toUpperCase()}</span>;

// ---------- allegati scelti mentre si scrive la voce: si cifrano e caricano al salvataggio ----------
function NewFiles({ list, set }: { list: File[]; set: (l: File[]) => void }) {
  const pick = useRef<HTMLInputElement>(null), [over, setOver] = useState(false), [err, setErr] = useState("");
  const add = (fs: FileList) => { const ok = [...fs].filter((f) => f.size <= MAX_FILE), big = [...fs].find((f) => f.size > MAX_FILE); setErr(big ? tooBig(big).message : ""); if (ok.length) set([...list, ...ok]); };
  return <div className="field"><span className="field__l">{t("Allegati", "Attachments")}</span>
    <section className={`files${over ? " is-over" : ""}`} onDragOver={(ev) => { if (ev.dataTransfer.types.includes("Files")) { ev.preventDefault(); setOver(true); } }} onDragLeave={() => setOver(false)} onDrop={(ev) => { if (!ev.dataTransfer.files.length) return; ev.preventDefault(); setOver(false); add(ev.dataTransfer.files); }}>
      {list.length ? <ul className="lines">{list.map((f, i) => <li key={i} className="line"><Icon name="attach" size={18} /><div className="line__txt"><div className="line__v">{f.name}</div><small>{size(f.size)}</small></div><div className="line__end"><IconBtn icon="x" label={t("Togli", "Remove")} onClick={() => set(list.filter((_, k) => k !== i))} /></div></li>)}</ul> : null}
      <button type="button" className="files__add" onClick={() => pick.current?.click()}><Icon name="attach" size={18} />{t("Allega un file, o trascinalo qui", "Attach a file, or drop it here")}<small>{t("Fino a 25 MB, cifrato quando salvi", "Up to 25 MB, encrypted when you save")}</small></button>
      <input ref={pick} type="file" multiple hidden onChange={(ev) => { if (ev.target.files?.length) add(ev.target.files); ev.target.value = ""; }} />
      {err ? <Notice>{err}</Notice> : null}
    </section></div>;
}

// ---------- icona di una voce ----------
const toIcon = async (b: Blob) => { if (!b.type.startsWith("image/") || b.type === "image/svg+xml") throw safe.fail(t("Non è un'immagine.", "Not an image.")); return resizeIcon(b).catch((e) => { throw (e as Error).message === "vuota" ? safe.fail(t("L'immagine è vuota.", "The image is blank.")) : e; }); };
const siteIcon = async (site: string) => { let last: unknown; for (const h of iconSites(site)) { try { return await toIcon(await safe.fetchIcon(`https://${h}/`)); } catch (e) { last = e; } } throw last; };
/** Il primo sito scritto, se e' un indirizzo da cui si puo' prendere un'icona (non "nas" o una parola a meta'). */
const linkOf = (d: Item) => { const h = host(d.urls?.find((u) => host(u)) ?? ""); return h.includes(".") && !/^[\d.]+$/.test(h) ? h : ""; };
/** L'icona del sito si mette da sola quando si scrive un sito nuovo, se la voce non ne ha una scelta da te. Tolta a mano, non torna. */
function useAutoIcon(start: { id: string | null; data: Item }, d: Item, setD: React.Dispatch<React.SetStateAction<Item>>) {
  const a = useRef<{ site: string; icon?: string; job?: Promise<string | undefined>; off: boolean }>({ site: start.id ? linkOf(start.data) : "", off: false });
  const mine = (icon?: string) => !icon || icon === a.current.icon;
  /** Restituisce l'icona in arrivo, o niente se non c'e' da aspettare. */
  const grab = () => {
    const c = a.current, site = linkOf(d);
    if (c.off || !mine(d.icon)) return;
    if (site === c.site) return c.job;
    const old = c.icon; c.site = site; c.icon = undefined;
    if (old) setD((x) => (x.icon === old ? { ...x, icon: undefined } : x));
    if (!site) { c.job = undefined; return; }
    // un sito senza icona non e' un errore: resta l'iniziale
    const job: Promise<string | undefined> = siteIcon(site).then((icon) => { if (c.job !== job || c.off) return; c.icon = icon; setD((x) => (x.icon ? x : { ...x, icon })); return icon; }, () => undefined).finally(() => { if (c.job === job) c.job = undefined; });
    return (c.job = job);
  };
  useEffect(() => { if (!start.id) void grab(); }, []); // il sito c'e' gia': voce nuova dall'estensione o proposta dal sistema
  return { grab, mine: (icon?: string) => !!icon && icon === a.current.icon, off: (v: boolean) => { a.current.off = v; } };
}
function IconPick({ d, up, removed }: { d: Item; up: (p: Partial<Item>) => void; removed: () => void }) {
  const [open, setOpen] = useState(false), [link, setLink] = useState(""), file = useRef<HTMLInputElement>(null), { busy, error, setError, run } = useAction(), site = d.urls?.find((u) => host(u)) ?? (d.extra?.endpoint || d.extra?.host);
  const fromBlob = async (b: Blob) => { up({ icon: await toIcon(b) }); setOpen(false); };
  const fake: Entry = { id: "x", vault: "", rev: 0, pending: false, data: d };
  return <div className="field"><span className="field__l">{t("Icona", "Icon")}</span>
    <div className="iconpick"><Tile e={fake} big /><div className="row">
      <Btn sm icon="image" aria-expanded={open} onClick={() => setOpen(!open)}>{t("Scegli", "Choose")}</Btn>
      {!d.icon && (site || TYPES[d.type].urls) ? <Btn sm icon="globe" busy={busy} disabled={!site} title={site ? undefined : t("Scrivi prima il sito", "Enter the website first")} onClick={() => void run(async () => { if (site) up({ icon: await siteIcon(site) }); })}>{t("Dal sito", "From the site")}</Btn> : null}
      <Btn sm icon="upload" onClick={() => file.current?.click()}>{t("Carica", "Upload")}</Btn>
      {d.icon ? <Btn sm icon="x" onClick={() => { removed(); up({ icon: undefined }); }}>{t("Togli", "Remove")}</Btn> : null}
    </div></div>
    <input ref={file} type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/x-icon,image/vnd.microsoft.icon" hidden onChange={(ev) => { const f = ev.target.files?.[0]; ev.target.value = ""; if (f) void run(() => fromBlob(f)); }} />
    {open ? <div className="iconpanel">
      <div className="icons">{CHOICES.map((n) => <button key={n} type="button" aria-label={n} aria-pressed={d.icon === `i:${n}`} onClick={() => { up({ icon: `i:${n}` }); setOpen(false); }}><Icon name={n} size={18} /></button>)}</div>
      <form className="with" onSubmit={(ev) => { ev.preventDefault(); if (!/^https?:\/\//i.test(link.trim())) return setError(t("Incolla l'indirizzo di un'immagine (https://…).", "Paste an image address (https://…).")); void run(async () => fromBlob(await safe.fetchIcon(link.trim()))); }}><Field label={t("Oppure il link di un'icona", "Or an icon link")} value={link} onChange={(ev) => setLink(ev.target.value)} placeholder="https://…/logo.png" inputMode="url" autoComplete="off" /><Btn type="submit" busy={busy}>{t("Usa", "Use")}</Btn></form>
    </div> : null}
    {error ? <Notice>{error}</Notice> : null}
  </div>;
}

// ---------- modifica ----------
/** `types`: per una voce nuova si puo' cambiare tipo da qui, tenendo quello che si e' gia' scritto (finestra dell'estensione). */
export function Editor({ start, close, types }: { start: { id: string | null; data: Item; vault: string; base?: Entry }; close: (id?: string) => void; types?: boolean }) {
  const [pend, setPend] = useState<File[]>([]), [d, setD] = useState<Item>(start.data), [vault, setVault] = useState(start.vault), [leave, setLeave] = useState(false), [tags, setTags] = useState((start.data.tags ?? []).join(", ")), up = (p: Partial<Item>) => setD((x) => ({ ...x, ...p })), { busy, error, setError, run } = useAction(), def = TYPES[d.type], auto = useAutoIcon(start, d, setD);
  const kept = useRef<Partial<Item>>({}); // cambiando tipo e tornando indietro, quello che si era scritto c'e' ancora
  const dirty = pend.length > 0 || JSON.stringify(auto.mine(d.icon) ? { ...d, icon: start.data.icon } : d) !== JSON.stringify(start.data) || vault !== start.vault || tags !== (start.data.tags ?? []).join(", "), quit = () => (dirty ? setLeave(true) : close());
  const xs = (k: string) => ({ value: d.extra?.[k] ?? "", onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => up({ extra: { ...d.extra, [k]: e.target.value } }) });
  const save = () => {
    if (!d.title.trim()) return setError(t("Dai un nome alla voce.", "Give the item a name."));
    if (d.totp?.trim() && !parseOtp(d.totp)) return setError(t("La chiave 2FA non è valida.", "The 2FA key is not valid."));
    const extra = Object.fromEntries(Object.entries(d.extra ?? {}).map(([k, x]) => [k, x.trim()]).filter(([, x]) => x));
    const clean: Item = { ...d, title: d.title.trim(), urls: d.urls?.map((u) => u.trim()).filter(Boolean), fields: d.fields?.filter((f) => f.label || f.value), totp: d.totp?.trim() || undefined, extra: Object.keys(extra).length ? extra : undefined, tags: [...new Set(tags.split(",").map((x) => x.trim()).filter(Boolean))].slice(0, 20), folder: d.folder ? cleanPath(d.folder) || undefined : undefined };
    void run(async () => {
      // salvando appena scritto il sito l'icona e' ancora in viaggio: si aspetta un attimo, non di piu'
      const job = auto.grab(); if (job) clean.icon = await Promise.race([job, new Promise<undefined>((ok) => setTimeout(ok, 2500))]);
      let id = await safe.save(start.id ? start.vault : vault, start.id, clean, start.base); if (start.id && vault !== start.vault) id = await safe.move(id, vault); if (pend.length) await attach(id, pend).catch((x) => toast(safe.message(x), "err")); close(id); });
  };
  // le opzioni del generatore anche qui: cambiandole la password si rigenera subito; restano salvate come nel Generatore
  const [gOpen, setGOpen] = useState(false), [gOpt, setGOpt] = useState(genPrefs);
  const gen = async (o = gOpt) => up({ password: (await generate(o)).value });
  const gUp = (p: Partial<GenOptions>) => { const n = { ...gOpt, ...p }; saveGenPrefs(n); setGOpt(n); void gen(n); };
  const card = (k: keyof NonNullable<Item["card"]>) => ({ value: d.card?.[k] ?? "", onChange: (e: React.ChangeEvent<HTMLInputElement>) => up({ card: { ...d.card!, [k]: e.target.value } }), autoComplete: "off" });
  const keygen = () => void run(async () => { const k = await sshKeygen(d.title.trim() || d.username || "safe"); up({ extra: { ...d.extra, public: k.publicKey, private: k.privateKey, fingerprint: k.fingerprint } }); toast(t("Chiave ed25519 creata", "ed25519 key created")); });
  const qr = (b: Blob) => void run(async () => { const txt = await decodeQr(b); if (!txt) throw safe.fail(t("Nell'immagine non trovo un codice QR.", "No QR code found in the image.")); if (txt.startsWith("otpauth-migration:")) throw safe.fail(t("Questo è un export di Google Authenticator: importalo da Impostazioni, Codici 2FA.", "This is a Google Authenticator export: import it from Settings, 2FA codes.")); if (!parseOtp(txt)) throw safe.fail(t("Il QR non contiene una chiave 2FA.", "The QR does not contain a 2FA key.")); up({ totp: txt }); toast(t("Chiave 2FA letta dal QR", "2FA key read from the QR")); });
  const qrFile = useRef<HTMLInputElement>(null);
  const field = (f: (typeof def.fields)[number]) => f.options ? <div className="field" key={f.k}><label htmlFor={`x-${f.k}`}>{f.l}</label><select id={`x-${f.k}`} className="select" {...xs(f.k)}><option value="">—</option>{f.options.map((o) => <option key={o}>{o}</option>)}{d.extra?.[f.k] && !f.options.includes(d.extra[f.k]) ? <option>{d.extra[f.k]}</option> : null}</select></div>
    : f.long ? <div className="field" key={f.k}><label htmlFor={`x-${f.k}`}>{f.l}</label><textarea id={`x-${f.k}`} rows={f.k === "private" ? 6 : 3} className={f.mono ? "mono" : ""} spellCheck={false} autoCorrect="off" autoCapitalize="off" {...xs(f.k)} onBlur={f.k === "public" ? () => void sshFingerprint(d.extra?.public ?? "").then((fp) => { if (fp) up({ extra: { ...d.extra, fingerprint: fp } }); }) : undefined} /></div>
    : <Field key={f.k} label={f.l} type={f.secret ? "password" : "text"} className={f.mono ? "mono" : ""} placeholder={f.hint} autoComplete="off" inputMode={f.k === "port" ? "numeric" : undefined} {...xs(f.k)} />;
  return (
    <form className="card editor" onSubmit={(e) => { e.preventDefault(); save(); }} onKeyDown={(e) => { if (e.key === "s" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); save(); } if (e.key === "Escape") quit(); }}>
      <header className="editor__head"><IconBtn icon="back" label={t("Annulla", "Cancel")} className="detail__back" onClick={quit} /><span className="tile"><Glyph icon={d.icon} size={19} fallback={<Icon name={d.type} size={19} />} /></span><h2>{start.id ? t("Modifica", "Edit") : t(`Nuova voce: ${def.one.toLowerCase()}`, `New ${def.one.toLowerCase()}`)}</h2></header>
      <div className="detail__body">
      {types ? <div className="field"><label htmlFor="kind">{t("Tipo", "Type")}</label><select id="kind" className="select" value={d.type} onChange={(e) => { const k = e.target.value as Kind, n = emptyItem(k), o = kept.current = { ...kept.current, ...Object.fromEntries(Object.entries(d).filter(([, x]) => x !== undefined)) } as Item; setD({ ...n, title: d.title, notes: d.notes, folder: d.folder, icon: d.icon, fields: d.fields, ...(TYPES[k].user ? { username: o.username ?? "" } : {}), ...(TYPES[k].pass || k === "wifi" ? { password: o.password ?? "" } : {}), ...(TYPES[k].urls ? { urls: o.urls ?? [""] } : {}), ...(TYPES[k].totp && o.totp ? { totp: o.totp } : {}), ...(o.passkeys?.length ? { passkeys: o.passkeys } : {}) }); }}>{KIND_ORDER.map((k) => <option key={k} value={k}>{TYPES[k].one}</option>)}</select></div> : null}
      <Field label={t("Nome", "Name")} value={d.title} onChange={(e) => up({ title: e.target.value })} autoFocus autoCapitalize="sentences" autoComplete="off" maxLength={200} />
      <Where vault={vault} path={d.folder ?? ""} done={(vv, p) => { setVault(vv); up({ folder: p || undefined }); }} />
      {def.fields.filter((f) => ["kind", "engine", "bank", "product", "host", "port", "db", "endpoint"].includes(f.k)).length ? <div className="grid2">{def.fields.filter((f) => ["kind", "engine", "bank", "product", "host", "port", "db", "endpoint"].includes(f.k)).map(field)}</div> : null}
      {def.user ? <Field label={d.type === "login" ? t("Nome utente o email", "Username or email") : t("Utente", "User")} value={d.username ?? ""} onChange={(e) => up({ username: e.target.value })} autoComplete="off" /> : null}
      {d.type === "wifi" ? <><Field label={t("Nome della rete", "Network name")} value={d.wifi!.ssid} onChange={(e) => up({ wifi: { ...d.wifi!, ssid: e.target.value } })} autoComplete="off" /><Seg label={t("Sicurezza", "Security")} value={d.wifi!.security} set={(x) => up({ wifi: { ...d.wifi!, security: x } })} options={[{ v: "WPA", l: "WPA" }, { v: "WEP", l: "WEP" }, { v: "nopass", l: t("Aperta", "Open") }]} /></> : null}
      {def.pass || d.type === "wifi" ? <div><div className="with"><Field label="Password" type="password" className="mono" value={d.password ?? ""} onChange={(e) => up({ password: e.target.value })} autoComplete="off" /><Btn icon="refresh" onClick={() => void gen()}>{t("Genera", "Generate")}</Btn><IconBtn icon="settings" label={t("Opzioni del generatore", "Generator options")} className={`genopt${gOpen ? " is-on" : ""}`} aria-expanded={gOpen} onClick={() => setGOpen((x) => !x)} /></div><Strength value={d.password ?? ""} />{gOpen ? <div className="genedit"><Presets o={gOpt} up={gUp} /><GenControls o={gOpt} up={gUp} /></div> : null}</div> : null}
      {d.type === "card" ? <><Field label={t("Numero", "Number")} inputMode="numeric" className="mono" {...card("number")} /><Field label={t("Titolare", "Holder")} {...card("holder")} autoCapitalize="words" /><div className="three"><Field label={t("Scadenza", "Expiry")} placeholder={t("MM/AA", "MM/YY")} className="mono" {...card("expiry")} /><Field label="CVV" type="password" inputMode="numeric" {...card("cvv")} /><Field label="PIN" type="password" inputMode="numeric" {...card("pin")} /></div></> : null}
      {d.type === "ssh" ? <div className="row"><Btn sm icon="key" busy={busy} onClick={keygen}>{d.extra?.private ? t("Genera una chiave nuova", "Generate a new key") : t("Genera una chiave ed25519", "Generate an ed25519 key")}</Btn></div> : null}
      {def.fields.filter((f) => !["kind", "engine", "bank", "product", "host", "port", "db", "endpoint"].includes(f.k)).map(field)}
      {def.urls ? (d.urls?.length ? d.urls : [""]).map((u, i, a) => <div className="with" key={i}><Field label={i ? t(`Sito ${i + 1}`, `Website ${i + 1}`) : t("Sito", "Website")} inputMode="url" value={u} placeholder="esempio.it" onChange={(e) => up({ urls: a.map((x, k) => (k === i ? e.target.value : x)) })} onBlur={() => void auto.grab()} autoComplete="off" />{i === a.length - 1 ? <Btn icon="plus" aria-label={t("Aggiungi un sito", "Add a website")} onClick={() => up({ urls: [...a, ""] })} /> : <Btn icon="x" aria-label={t("Togli il sito", "Remove website")} onClick={() => up({ urls: a.filter((_, k) => k !== i) })} />}</div>) : null}
      <IconPick d={d} up={up} removed={() => auto.off(true)} />
      {def.totp ? <div className="with with--hint" onPaste={(e) => { const f = [...e.clipboardData.files].find((x) => x.type.startsWith("image/")); if (f) { e.preventDefault(); qr(f); } }}><Field label={t("Chiave 2FA", "2FA key")} className="mono" value={d.totp ?? ""} onChange={(e) => up({ totp: e.target.value })} autoComplete="off" hint={t("Il codice che il sito mostra accanto al QR, oppure incolla qui la schermata del QR.", "The code the site shows next to the QR, or paste a screenshot of the QR here.")} /><Btn icon="qr" busy={busy} onClick={() => qrFile.current?.click()}>QR</Btn><input ref={qrFile} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) qr(f); }} /></div> : null}
      {d.type === "login" && d.passkeys?.length ? <div className="field"><span className="field__l">Passkey</span><ul className="lines">{d.passkeys.map((k) => <li key={k.id} className="line"><Icon name="key" size={18} /><div className="line__txt"><div className="line__v">{k.rpId}</div><small>{k.name}</small></div><div className="line__end"><IconBtn icon="x" label={t("Togli la passkey", "Remove passkey")} onClick={() => up({ passkeys: d.passkeys!.filter((x) => x.id !== k.id) })} /></div></li>)}</ul><small className="muted">{t("Toglila solo dopo averla tolta anche dal sito, o senza un altro modo per entrare resti fuori.", "Remove it only after removing it from the website too, or you may be locked out if you have no other way in.")}</small></div> : null}
      {def.expires ? <Field label={t("Scadenza", "Expiry")} type="date" value={d.expires ?? ""} onChange={(e) => up({ expires: e.target.value || undefined })} /> : null}
      {d.password !== undefined && d.type !== "wifi" ? <div className="field"><label htmlFor="rot">{t("Ricordami di cambiarla", "Remind me to change it")}</label><select id="rot" className="select" value={d.rotate ?? 0} onChange={(e) => up({ rotate: +e.target.value || undefined })}>{[[0, t("Mai", "Never")], [30, t("Ogni mese", "Every month")], [90, t("Ogni 3 mesi", "Every 3 months")], [180, t("Ogni 6 mesi", "Every 6 months")], [365, t("Ogni anno", "Every year")]].map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div> : null}
      {d.fields?.map((f, i) => { const set = (p: Partial<typeof f>) => up({ fields: d.fields!.map((x, k) => (k === i ? { ...x, ...p } : x)) }); return <div className="with with--field" key={i}><Field label={t("Campo", "Field")} value={f.label} onChange={(e) => set({ label: e.target.value })} /><Field label={t("Valore", "Value")} type={f.hidden ? "password" : "text"} autoComplete="off" value={f.value} onChange={(e) => set({ value: e.target.value })} /><IconBtn icon={f.hidden ? "lock" : "eye"} label={f.hidden ? t("Segreto", "Secret") : t("Visibile", "Visible")} onClick={() => set({ hidden: !f.hidden })} /><IconBtn icon="x" label={t("Togli il campo", "Remove field")} onClick={() => up({ fields: d.fields!.filter((_, k) => k !== i) })} /></div>; })}
      <div className="field"><label htmlFor="notes">{t("Note", "Notes")}</label><textarea id="notes" rows={d.type === "note" ? 10 : 3} spellCheck={false} autoCorrect="off" autoCapitalize="off" value={d.notes ?? ""} onChange={(e) => up({ notes: e.target.value })} /></div>
      <div className="row"><Btn sm icon="plus" onClick={() => up({ fields: [...(d.fields ?? []), { label: "", value: "", hidden: false }] })}>{t("Aggiungi un campo", "Add a field")}</Btn></div>
      <Field label={t("Etichette", "Tags")} value={tags} onChange={(e) => setTags(e.target.value)} placeholder={t("lavoro, famiglia", "work, family")} hint={t("Separate da virgole.", "Separated by commas.")} autoComplete="off" />
      {safe.borrowed() ? null : <NewFiles list={pend} set={setPend} />}
      </div>
      {error ? <Notice>{error}</Notice> : null}
      <div className="editor__acts"><Btn onClick={quit}>{t("Annulla", "Cancel")}</Btn><Btn kind="primary" type="submit" busy={busy}>{t("Salva", "Save")}</Btn></div>
      {leave ? <Dialog title={t("Scartare le modifiche?", "Discard changes?")} close={() => setLeave(false)}><p>{t("Quello che hai scritto non è stato salvato.", "What you typed has not been saved.")}</p><div className="dlg__acts"><Btn onClick={() => setLeave(false)}>{t("Continua a modificare", "Keep editing")}</Btn><Btn kind="danger" onClick={() => close()}>{t("Scarta", "Discard")}</Btn></div></Dialog> : null}
    </form>
  );
}

// ---------- rubrica (21/12/2026, Michele: "a tutto schermo, divisa per lettere, con lo scorrimento diretto su una lettera come
// nella rubrica del telefono; aprendo una voce l'elenco diventa una colonna a sinistra, chiudendola torna com'era") ----------
const ABC = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ", "#"];
export const letterOf = (e: Entry) => { const c = (e.data.title || "").normalize("NFD").replace(/\p{M}/gu, "").trim().charAt(0).toUpperCase(); return /[A-Z]/.test(c) ? c : "#"; };
/** Cambio di disposizione (elenco pieno <-> elenco e scheda) con una transizione di vista, dove il browser la sa fare. */
function morph(f: () => void) { if (!document.startViewTransition || touch()) return f(); /* al tocco basta l'entrata della scheda (detail-in): fotografare la pagina costa troppo ai telefoni economici */ document.documentElement.classList.add("vt-vault"); const v = document.startViewTransition(() => flushSync(f)); v.ready.catch(() => {}); void v.finished.finally(() => document.documentElement.classList.remove("vt-vault")); }
/** Le lettere a destra: un clic salta alla lettera, trascinando ci si scorre sopra come sul telefono. */
function Alpha({ list, shown }: { list: React.RefObject<HTMLUListElement | null>; shown: Entry[] }) {
  const has = useMemo(() => new Set(shown.map(letterOf)), [shown]), [on, setOn] = useState<string | null>(null), drag = useRef(false), [top, setTop] = useState(0), anim = useRef(0), moved = useRef(false);
  useLayoutEffect(() => { const u = list.current; if (!u) return; const m = () => setTop(u.offsetTop); m(); const o = new ResizeObserver(m); o.observe(u.parentElement!); return () => o.disconnect(); }, [list]);
  const jump = (L: string, smooth: boolean) => {
    // una lettera senza voci porta alla prima che viene dopo
    const at = ABC.indexOf(L), to = ABC.slice(at).find((x) => has.has(x)) ?? [...has].pop(); if (!to) return;
    const h = list.current?.querySelector<HTMLElement>(`[data-letter="${to}"]`); if (!h) return;
    setOn(to); const u = list.current!; cancelAnimationFrame(anim.current);
    const goal = Math.max(0, Math.min(u.scrollHeight - u.clientHeight, u.scrollTop + h.getBoundingClientRect().top - u.getBoundingClientRect().top - 4));
    if (!smooth) { u.scrollTop = goal; return; }
    // un tocco: scorre con una curva morbida, poi la lettera si accende e le sue voci entrano a cascata
    const from = u.scrollTop, d = goal - from, ms = Math.min(720, 320 + Math.abs(d) * .12), t0 = performance.now(), ease = (x: number) => 1 - Math.pow(1 - x, 4);
    for (const x of u.querySelectorAll(".is-hit")) x.classList.remove("is-hit");
    const step = (now: number) => { const k = Math.min(1, (now - t0) / ms); u.scrollTop = from + d * ease(k); if (k < 1) { anim.current = requestAnimationFrame(step); return; }
      h.classList.add("is-hit"); let n = h.nextElementSibling as HTMLElement | null, i = 0; while (n && !n.classList.contains("items__letter")) { n.style.setProperty("--k", String(i++)); n.classList.add("is-hit"); n = n.nextElementSibling as HTMLElement | null; }
      setTimeout(() => { for (const x of u.querySelectorAll(".is-hit")) x.classList.remove("is-hit"); }, 1100); };
    anim.current = requestAnimationFrame(step);
  };
  const at = (e: React.PointerEvent) => (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest<HTMLElement>("[data-l]")?.dataset.l;
  useEffect(() => { if (!on || drag.current) return; const h = setTimeout(() => setOn(null), 700); return () => clearTimeout(h); }, [on]);
  return <nav className={`alpha${on ? " is-on" : ""}`} style={css({ "--at": `${top}px` })} aria-label={t("Vai alla lettera", "Jump to letter")}
    onPointerDown={(e) => { drag.current = true; moved.current = false; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); const L = at(e); if (L) jump(L, true); }}
    onPointerMove={(e) => { if (!drag.current) return; const L = at(e); if (L && L !== on) { moved.current = true; jump(L, false); } }}
    onPointerUp={() => { drag.current = false; setTimeout(() => setOn(null), 500); }} onPointerCancel={() => { drag.current = false; setOn(null); }}>
    {ABC.map((L) => <button key={L} type="button" data-l={L} className={`${has.has(L) ? "" : "is-off"}${on === L ? " is-cur" : ""}`} tabIndex={has.has(L) ? 0 : -1} aria-label={L} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); jump(L, true); } }}>{L}</button>)}
    {on ? <span className="alpha__bubble" aria-hidden="true">{on}</span> : null}
  </nav>;
}
