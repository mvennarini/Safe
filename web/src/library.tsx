// La libreria: filtri, casseforti e cartelle annidate nella barra a sinistra, con trascinamento delle voci.
// Le cartelle vivono dentro le voci (Item.folder, cifrato con la voce); quelle ancora vuote, e colore e icona, nel profilo cifrato.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { LOCAL } from "./app.ts";
import * as safe from "./engine.ts";
import { ShareFolder } from "./items.tsx";
import { t } from "./i18n.ts";
import { Btn, COLORS, css, paint, toHex, Dialog, Field, Glyph, Icon, IconBtn, Notice, toast, useAction, useSafe, VaultDot, type IconName } from "./ui.tsx";
import { cleanPath, expiryOf, KIND_ORDER, rotateDue, TYPES } from "./util.ts";
import type { Entry, Item, Kind, Vault } from "./types.ts";

// ---------- filtro corrente, condiviso tra barra ed elenco ----------
export type Filter = { k: "all" } | { k: "fav" } | { k: "recent" } | { k: "trash" } | { k: "due" } | { k: "type"; type: Kind } | { k: "vault"; vault: string } | { k: "folder"; vault: string; path: string } | { k: "tag"; tag: string };
let filter: Filter = { k: "all" }; const fsubs = new Set<() => void>();
export const getFilter = () => filter;
export function setFilter(f: Filter) { filter = f; for (const x of fsubs) x(); }
export const useFilter = () => useSyncExternalStore((cb) => { fsubs.add(cb); return () => { fsubs.delete(cb); }; }, getFilter);
export const same = (a: Filter, b: Filter) => JSON.stringify(a) === JSON.stringify(b);

// voci aperte di recente: solo su questo dispositivo, solo gli id (casuali)
const RECENT = "recenti";
export const recent = (): string[] => { try { return JSON.parse(localStorage.getItem(RECENT) ?? "[]"); } catch { return []; } };
export const touchRecent = (id: string) => localStorage.setItem(RECENT, JSON.stringify([id, ...recent().filter((x) => x !== id)].slice(0, 30)));

/** Voci con una scadenza vicina (60 giorni) o un promemoria di cambio password scaduto o vicino (7 giorni). */
export function dueSoon(e: Entry, now = Date.now()) { const x = expiryOf(e.data), r = rotateDue(e.data); return (x !== null && x - now < 60 * 864e5) || (r !== null && r - now < 7 * 864e5); }
export const inPath = (f: string | undefined, path: string) => !!f && (f === path || f.startsWith(`${path}/`));
export function applyFilter(all: Entry[], f: Filter): Entry[] {
  if (f.k === "trash") return all.filter((e) => e.data.trashedAt);
  const live = all.filter((e) => !e.data.trashedAt);
  switch (f.k) {
    case "fav": return live.filter((e) => e.data.fav);
    case "recent": { const r = recent(), m = new Map(live.map((e) => [e.id, e])); return r.map((id) => m.get(id)).filter((e): e is Entry => !!e); }
    case "due": return live.filter((e) => dueSoon(e));
    case "type": return live.filter((e) => e.data.type === f.type);
    case "vault": return live.filter((e) => e.vault === f.vault);
    case "folder": return live.filter((e) => e.vault === f.vault && inPath(e.data.folder, f.path));
    case "tag": return live.filter((e) => e.data.tags?.includes(f.tag));
    default: return live;
  }
}

// ---------- cartelle ----------
export function folders(vault: string, items: Iterable<Entry>, extra: string[] = []): string[] {
  const s = new Set<string>(); const add = (p?: string) => { if (!p) return; const parts = p.split("/"); for (let i = 1; i <= parts.length; i++) s.add(parts.slice(0, i).join("/")); };
  for (const e of items) if (e.vault === vault && !e.data.trashedAt) add(e.data.folder);
  for (const p of extra) add(p);
  return [...s].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base", numeric: true }));
}
export const leaf = (p: string) => p.slice(p.lastIndexOf("/") + 1);
/** Le casseforti hanno solo i colori della tavolozza: di un colore a codice si prende il piu' vicino. */
export function nearest(color?: number | string): number | undefined {
  if (typeof color !== "string") return color;
  const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)), a = rgb(color), far = (h: string) => rgb(h).reduce((d, x, i) => d + (x - a[i]) ** 2, 0);
  return COLORS.reduce((best, c, i) => (far(c) < far(COLORS[best]) ? i : best), 0);
}
const parent = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
const styleOf = (vault: string, path: string) => safe.getState().profile?.folderStyle?.[vault]?.[path] ?? {};

async function saveFolders(vault: string, f: (list: string[], style: Record<string, { color?: number | string; icon?: string }>) => void) {
  const p = safe.getState().profile!, list = [...(p.folders?.[vault] ?? [])], style = { ...(p.folderStyle?.[vault] ?? {}) };
  f(list, style);
  await safe.saveProfile({ folders: { ...p.folders, [vault]: [...new Set(list)] }, folderStyle: { ...p.folderStyle, [vault]: style } });
}
export async function createFolder(vault: string, path: string, look: { color?: number | string; icon?: string } = {}) {
  await saveFolders(vault, (l, st) => { l.push(path); if (look.color !== undefined || look.icon) st[path] = look; });
}
export async function renameFolder(vault: string, from: string, to: string, look?: { color?: number | string; icon?: string }) {
  const s = safe.getState(), move = (p: string) => (p === from ? to : `${to}${p.slice(from.length)}`);
  if (from !== to) await safe.saveMany([...s.items.values()].filter((e) => e.vault === vault && inPath(e.data.folder, from)).map((e) => ({ e, data: { ...e.data, folder: move(e.data.folder!) } })));
  await saveFolders(vault, (l, st) => {
    for (let i = 0; i < l.length; i++) if (inPath(l[i], from)) l[i] = move(l[i]);
    for (const k of Object.keys(st)) if (inPath(k, from)) { const v = st[k]; delete st[k]; st[move(k)] = v; }
    if (look) st[to] = look; if (!l.includes(to)) l.push(to);
  });
  const f = getFilter(); if (f.k === "folder" && f.vault === vault && inPath(f.path, from)) setFilter({ k: "folder", vault, path: move(f.path) });
}
/** Le voci dentro salgono di un livello: non si perde niente. */
export async function deleteFolder(vault: string, path: string) {
  const s = safe.getState(), up = parent(path), move = (p: string) => cleanPath(up ? `${up}/${p.slice(path.length + 1)}` : p.slice(path.length + 1));
  await safe.saveMany([...s.items.values()].filter((e) => e.vault === vault && inPath(e.data.folder, path)).map((e) => ({ e, data: { ...e.data, folder: e.data.folder === path ? up || undefined : move(e.data.folder!) } })));
  await saveFolders(vault, (l, st) => { const keep = l.filter((x) => !inPath(x, path)); l.length = 0; l.push(...keep); for (const k of Object.keys(st)) if (inPath(k, path)) delete st[k]; });
  const f = getFilter(); if (f.k === "folder" && f.vault === vault && inPath(f.path, path)) setFilter(up ? { k: "folder", vault, path: up } : { k: "vault", vault });
}
/** Sposta voci in una cassaforte e cartella. Cambiare cassaforte vuol dire cifrarle con l'altra chiave. */
export async function moveTo(ids: string[], vault: string, path: string): Promise<string[]> {
  const out: string[] = [];
  for (const id of ids) {
    let e = safe.getState().items.get(id); if (!e) continue;
    if (e.vault !== vault) { const n = await safe.move(id, vault); e = safe.getState().items.get(n); if (!e) continue; }
    if ((e.data.folder ?? "") !== path) await safe.save(vault, e.id, { ...e.data, folder: path || undefined }, e);
    out.push(e.id);
  }
  return out;
}

// ---------- icone da scegliere per cartelle e voci ----------
export const CHOICES: IconName[] = ["folder", "work", "home", "globe", "mail", "bank", "card", "cart", "server", "database", "ssh", "api", "cloud", "phone", "game", "music", "film", "school", "health2", "heart", "car", "plane", "shield", "key", "lock", "wifi", "people", "star", "document", "identity", "license", "tag"];

// ---------- trascinamento ----------
const DRAG = "application/x-safe-voci";
export const dragStart = (ids: string[]) => (ev: React.DragEvent) => { ev.dataTransfer.setData(DRAG, ids.join(",")); ev.dataTransfer.effectAllowed = "move"; const g = document.createElement("div"); g.className = "dragghost"; g.textContent = ids.length > 1 ? t(`${ids.length} voci`, `${ids.length} items`) : (safe.getState().items.get(ids[0])?.data.title ?? ""); document.body.append(g); ev.dataTransfer.setDragImage(g, 16, 16); setTimeout(() => g.remove()); };
export const dragEnd = () => {};
// le cartelle si trascinano nella barra (21/12/2026, Michele): dentro un'altra cartella o in cima a una cassaforte
const FOLDER = "application/x-safe-cartella";
type Src = { vault: string; path: string };
let dragging: Src | null = null;
const folderStart = (src: Src) => (ev: React.DragEvent) => { dragging = src; ev.dataTransfer.setData(FOLDER, JSON.stringify(src)); ev.dataTransfer.effectAllowed = "move"; const g = document.createElement("div"); g.className = "dragghost"; g.textContent = leaf(src.path); document.body.append(g); ev.dataTransfer.setDragImage(g, -12, -8); setTimeout(() => g.remove()); };
const folderEnd = () => { dragging = null; };
/** Una cartella puo' andare in `vault`/`into` se non e' gia' li' e non finisce dentro se stessa. */
const canPlace = (src: Src | null, vault: string, into: string) => !!src && !(src.vault === vault && (parent(src.path) === into || inPath(into, src.path)));
export function useDrop(onDrop: (ids: string[]) => void | Promise<void>, ok: () => boolean = () => true, place?: { vault: string; into: string }) {
  const [over, setOver] = useState(false);
  const folderOk = (ev: React.DragEvent) => !!place && ev.dataTransfer.types.includes(FOLDER) && ok() && canPlace(dragging, place.vault, place.into);
  return { over, props: {
    onDragOver: (ev: React.DragEvent) => { if (!(ev.dataTransfer.types.includes(DRAG) && ok()) && !folderOk(ev)) return; ev.preventDefault(); ev.dataTransfer.dropEffect = "move"; if (!over) setOver(true); },
    onDragLeave: () => setOver(false),
    onDrop: (ev: React.DragEvent) => {
      ev.preventDefault(); setOver(false);
      const f = ev.dataTransfer.getData(FOLDER);
      if (f && place) { let src: Src; try { src = JSON.parse(f); } catch { return; } if (canPlace(src, place.vault, place.into)) void placeFolder(src, place.vault, place.into).catch((e) => toast(safe.message(e), "err")); return; }
      const ids = ev.dataTransfer.getData(DRAG).split(",").filter(Boolean); if (ids.length) void Promise.resolve(onDrop(ids)).catch((e) => toast(safe.message(e), "err"));
    },
  } };
}
/** Sposta una cartella, con le sottocartelle, i colori e le voci. In un'altra cassaforte le voci si cifrano con l'altra chiave. */
export function canReceive(src: Src, vault: string, into: string) {
  const s = safe.getState(), name = leaf(src.path), to = cleanPath(into ? `${into}/${name}` : name);
  if (folders(vault, s.items.values(), s.profile?.folders?.[vault]).includes(to)) throw new Error(t(`In quel punto c'è già una cartella "${name}".`, `There is already a folder "${name}" there.`));
}
/** `flat`: il contenuto va in cima alla cassaforte, senza la cartella intorno. `resume`: riprende uno spostamento interrotto. */
export async function placeFolder(src: Src, vault: string, into: string, { flat = false, resume = false, step }: { flat?: boolean; resume?: boolean; step?: (n: number) => void } = {}) {
  if (!resume) canReceive(src, vault, into);
  const s = safe.getState(), name = leaf(src.path), to = flat ? "" : cleanPath(into ? `${into}/${name}` : name);
  if (src.vault === vault) { await renameFolder(vault, src.path, to); toast(t(`"${name}" spostata`, `"${name}" moved`)); return; }
  const move = (p: string) => (flat ? p.slice(src.path.length + 1) : p === src.path ? to : `${to}${p.slice(src.path.length)}`);
  const subs = folders(src.vault, s.items.values(), s.profile?.folders?.[src.vault]).filter((p) => inPath(p, src.path)), style = s.profile?.folderStyle?.[src.vault] ?? {};
  let n = 0;
  for (const e of [...s.items.values()].filter((x) => x.vault === src.vault && !x.data.trashedAt && inPath(x.data.folder, src.path))) { await moveTo([e.id], vault, move(e.data.folder!)); step?.(++n); }
  await saveFolders(vault, (l, st) => { for (const p of subs) { if (!move(p)) continue; l.push(move(p)); if (style[p]) st[move(p)] = style[p]; } });
  await saveFolders(src.vault, (l, st) => { const keep = l.filter((x) => !inPath(x, src.path)); l.length = 0; l.push(...keep); for (const k of Object.keys(st)) if (inPath(k, src.path)) delete st[k]; });
  setFilter(to ? { k: "folder", vault, path: to } : { k: "vault", vault });
  if (!step) toast(t(`"${name}" spostata in un'altra cassaforte`, `"${name}" moved to another vault`));
}

// ---------- barra ----------
const OPEN = "cartelle-aperte";
const opened = () => new Set(safe.seenAs(OPEN));

export function Library({ pick }: { pick: () => void }) {
  const s = useSafe(), f = useFilter(), [open, setOpen] = useState(opened), [dlg, setDlg] = useState<null | { vault: string; path: string | null; parent: string }>(null), [del, setDel] = useState<null | { vault: string; path: string }>(null), [share, setShare] = useState<null | { vault: string; path: string }>(null);
  const all = useMemo(() => [...s.items.values()], [s.items]), live = useMemo(() => all.filter((e) => !e.data.trashedAt), [all]);
  const go = (x: Filter) => { setFilter(x); pick(); };
  const toggle = (k: string) => { const n = new Set(open); if (!n.delete(k)) n.add(k); setOpen(n); safe.rememberView(OPEN, [...n]); };
  const kinds = KIND_ORDER.map((k) => [k, live.filter((e) => e.data.type === k).length] as const).filter(([, n]) => n);
  const tags = useMemo(() => [...new Set(live.flatMap((e) => e.data.tags ?? []))].sort((a, b) => a.localeCompare(b)), [live]);
  const trash = all.length - live.length, due = live.filter((e) => dueSoon(e)).length;
  return (
    <nav className="lib" aria-label={t("Libreria", "Library")}>
      {/* "Tutte" non c'e' piu' (21/12/2026, Michele): ci porta l'icona Password della barra */}
      <FavNode on={f.k === "fav"} n={live.filter((e) => e.data.fav).length} go={() => go({ k: "fav" })} />
      <Node icon="recent" label={t("Recenti", "Recent")} on={f.k === "recent"} go={() => go({ k: "recent" })} />
      {due ? <Node icon="calendar" label={t("Scadenze", "Due")} n={due} hot on={f.k === "due"} go={() => go({ k: "due" })} /> : null}
      <Section k="tipi" title={t("Categorie", "Categories")} open={open} toggle={toggle}>
        {kinds.map(([k, n]) => <Node key={k} icon={k} label={TYPES[k].l} n={n} on={f.k === "type" && f.type === k} go={() => go({ k: "type", type: k })} />)}
      </Section>
      <Section k="casseforti" title={t("Casseforti", "Vaults")} open={open} toggle={toggle}>
        {s.vaults.map((v) => <VaultTree key={v.id} v={v} live={live} f={f} open={open} toggle={toggle} go={go} add={(parent) => setDlg({ vault: v.id, path: null, parent })} edit={(path) => setDlg({ vault: v.id, path, parent: parent(path) })} del={(path) => setDel({ vault: v.id, path })} share={(path) => setShare({ vault: v.id, path })} />)}
      </Section>
      {tags.length ? <Section k="etichette" title={t("Etichette", "Tags")} open={open} toggle={toggle}>{tags.map((g) => <Node key={g} icon="tag" label={g} n={live.filter((e) => e.data.tags?.includes(g)).length} on={f.k === "tag" && f.tag === g} go={() => go({ k: "tag", tag: g })} />)}</Section> : null}
      {trash ? <TrashNode n={trash} on={f.k === "trash"} go={() => go({ k: "trash" })} /> : null}
      {dlg ? <FolderDialog {...dlg} close={() => setDlg(null)} /> : null}
      {share ? <ShareFolder {...share} close={() => setShare(null)} /> : null}
      {del ? <DeleteFolder {...del} close={() => setDel(null)} /> : null}
    </nav>
  );
}
function Section({ k, title, open, toggle, children }: { k: string; title: string; open: Set<string>; toggle: (k: string) => void; children: ReactNode }) {
  const shut = open.has(`-${k}`);
  return <div className={`lib__sec${shut ? " is-shut" : ""}`}><button type="button" className="lib__head" aria-expanded={!shut} onClick={() => toggle(`-${k}`)}>{title}<Icon name="chev" size={14} /></button><div className="lib__body"><div>{children}</div></div></div>;
}
function Node({ icon, glyph, label, n, on, go, depth = 0, color, caret, more, drop, hot, drag, menu }: { icon?: IconName; glyph?: ReactNode; label: string; n?: number; on: boolean; go: () => void; depth?: number; color?: string; caret?: { open: boolean; toggle: () => void } | null; more?: ReactNode; drop?: ReturnType<typeof useDrop>; hot?: boolean; drag?: Src; menu?: (at: { x: number; y: number }) => void }) {
  return <div className={`lib__node${on ? " is-on" : ""}${drop?.over ? " is-over" : ""}`} style={css({ "--d": depth, ...(color ? { "--c": color } : {}) })} {...drop?.props}
    draggable={drag ? true : undefined} onDragStart={drag ? folderStart(drag) : undefined} onDragEnd={drag ? folderEnd : undefined}
    onContextMenu={menu ? (ev) => { ev.preventDefault(); menu({ x: ev.clientX, y: ev.clientY }); } : undefined}>
    {caret !== undefined ? <button type="button" className={`lib__caret${caret?.open ? " is-open" : ""}`} aria-label={caret?.open ? t("Chiudi", "Collapse") : t("Apri", "Expand")} tabIndex={caret ? 0 : -1} style={caret ? undefined : { visibility: "hidden" }} onClick={caret?.toggle}><Icon name="chev" size={13} /></button> : null}
    <button type="button" className="lib__go" title={label} aria-current={on || undefined} onClick={go}><span className={`lib__ico${color ? " is-tinted" : ""}`}>{glyph ?? <Icon name={icon!} size={17} />}</span><span className="lib__l">{label}</span>{n ? <span className={`lib__n${hot ? " is-hot" : ""}`}>{n}</span> : null}</button>{more}
  </div>;
}
function FavNode({ on, n, go }: { on: boolean; n: number; go: () => void }) {
  const drop = useDrop(async (ids) => { const s = safe.getState(); await safe.saveMany(ids.map((id) => s.items.get(id)!).filter((e) => e && !e.data.fav && s.vaults.find((v) => v.id === e.vault)?.role !== "reader").map((e) => ({ e, data: { ...e.data, fav: true } }))); toast(t("Aggiunte alle preferite", "Added to favourites")); });
  return <Node icon="star" label={t("Preferite", "Favourites")} n={n} on={on} go={go} drop={drop} />;
}
function TrashNode({ on, n, go }: { on: boolean; n: number; go: () => void }) {
  const drop = useDrop(async (ids) => { const s = safe.getState(), now = Date.now(); const l = ids.map((id) => s.items.get(id)!).filter((e) => e && !e.data.trashedAt && s.vaults.find((v) => v.id === e.vault)?.role !== "reader"); await safe.saveMany(l.map((e) => ({ e, data: { ...e.data, trashedAt: now } }))); const keys = l.filter((e) => e.data.seal).length;
    toast(t(`${l.length} nel cestino`, `${l.length} moved to trash`) + (keys ? t(". Dentro c'è la chiave di un file cifrato: senza, quel file non si apre più", ". One holds the key of an encrypted file: without it, that file can no longer be opened") : ""), "ok", () => void safe.saveMany(l.map((e) => ({ e: safe.getState().items.get(e.id)!, data: { ...e.data, trashedAt: undefined } })).filter((x) => x.e))); });
  return <div className="lib__end"><Node icon="trash" label={t("Cestino", "Trash")} n={n} on={on} go={go} drop={drop} /></div>;
}
function VaultTree({ v, live, f, open, toggle, go, add, edit, del, share }: { v: Vault; live: Entry[]; f: Filter; open: Set<string>; toggle: (k: string) => void; go: (f: Filter) => void; add: (parent: string) => void; edit: (p: string) => void; del: (p: string) => void; share: (p: string) => void }) {
  const s = useSafe(), list = useMemo(() => folders(v.id, live, s.profile?.folders?.[v.id]), [v.id, live, s.profile]), rw = v.role !== "reader", key = `v:${v.id}`, isOpen = !open.has(`-${key}`);
  const drop = useDrop(async (ids) => { await moveTo(ids, v.id, ""); }, () => rw, { vault: v.id, into: "" }), [ctx, setCtx] = useState<{ x: number; y: number } | null>(null);
  const kids = (p: string) => list.filter((x) => parent(x) === p);
  const count = (p: string) => live.filter((e) => e.vault === v.id && inPath(e.data.folder, p)).length;
  const tree = (p: string, depth: number): ReactNode => kids(p).map((x) => <FolderNode key={x} v={v} path={x} depth={depth} n={count(x)} on={f.k === "folder" && f.vault === v.id && f.path === x} hasKids={kids(x).length > 0} open={open.has(`${key}/${x}`)} toggle={() => toggle(`${key}/${x}`)} go={() => go({ k: "folder", vault: v.id, path: x })} rw={rw} add={() => add(x)} edit={() => edit(x)} del={() => del(x)} share={() => share(x)}>{open.has(`${key}/${x}`) ? tree(x, depth + 1) : null}</FolderNode>);
  return <>
    <Node glyph={<VaultDot v={v} />} label={v.name} n={live.filter((e) => e.vault === v.id).length} on={f.k === "vault" && f.vault === v.id} go={() => go({ k: "vault", vault: v.id })} caret={list.length ? { open: isOpen, toggle: () => toggle(`-${key}`) } : null} drop={drop}
      more={rw ? <IconBtn icon="folderplus" className="lib__more" label={t("Nuova cartella", "New folder")} onClick={() => add("")} /> : null}
      menu={setCtx} />
    {ctx ? <Menu at={ctx} close={() => setCtx(null)} items={[{ icon: "vault", l: t("Apri", "Open"), f: () => go({ k: "vault", vault: v.id }) }, ...(rw ? [{ icon: "folderplus" as const, l: t("Nuova cartella", "New folder"), f: () => add("") }] : [])]} /> : null}
    {isOpen ? tree("", 1) : null}
  </>;
}
function FolderNode({ v, path, depth, n, on, hasKids, open, toggle, go, rw, add, edit, del, share, children }: { v: Vault; path: string; depth: number; n: number; on: boolean; hasKids: boolean; open: boolean; toggle: () => void; go: () => void; rw: boolean; add: () => void; edit: () => void; del: () => void; share: () => void; children: ReactNode }) {
  const st = styleOf(v.id, path), drop = useDrop(async (ids) => { await moveTo(ids, v.id, path); }, () => rw, { vault: v.id, into: path }), [menu, setMenu] = useState(false), [ctx, setCtx] = useState<{ x: number; y: number } | null>(null);
  const acts = [{ icon: "folderplus" as const, l: t("Nuova sottocartella", "New subfolder"), f: add }, { icon: "edit" as const, l: t("Nome, colore e icona", "Name, colour and icon"), f: edit }, ...(LOCAL ? [] : [{ icon: "share" as const, l: t("Condividi", "Share"), f: share }]), ...(depth > 1 ? [{ icon: "up" as const, l: t("Porta al primo livello", "Move to top level"), f: () => void placeFolder({ vault: v.id, path }, v.id, "").catch((e) => toast(safe.message(e), "err")) }] : []), { icon: "trash" as const, l: t("Elimina cartella", "Delete folder"), f: del, bad: true }];
  return <>
    <Node glyph={<Glyph icon={st.icon} size={17} fallback={<Icon name="folder" size={17} />} />} color={paint(st.color) ?? undefined} label={leaf(path)} n={n} on={on} go={go} depth={depth} caret={hasKids ? { open, toggle } : null} drop={drop}
      drag={rw ? { vault: v.id, path } : undefined} menu={rw ? setCtx : undefined}
      more={rw ? <span className="lib__menu"><IconBtn icon="more" className="lib__more" label={t("Azioni sulla cartella", "Folder actions")} aria-expanded={menu} onClick={() => setMenu(!menu)} />{menu ? <Menu close={() => setMenu(false)} items={acts} /> : null}</span> : null} />
    {ctx ? <Menu at={ctx} close={() => setCtx(null)} items={[{ icon: "folder", l: t("Apri", "Open"), f: go }, ...acts]} /> : null}
    {children}
  </>;
}
/** Menu a comparsa: vive sopra tutto (popover; se c'e' una finestra aperta sta dentro quella, se no non si potrebbe toccare), allineato al pulsante che lo apre; se sotto non c'e' posto si apre in su. */
export function Menu({ items, close, at: point }: { items: { icon: IconName; l: string; f: () => void; bad?: boolean; /** quante voci, in fondo alla riga */ n?: number }[]; close: () => void; at?: { x: number; y: number } }) {
  const [host] = useState(() => [...document.querySelectorAll<HTMLElement>("dialog[open]")].at(-1) ?? document.body), ref = useRef<HTMLDivElement>(null), mark = useRef<HTMLSpanElement>(null), [at, setAt] = useState<{ top: number; left: number; up: boolean } | null>(null);
  useLayoutEffect(() => { try { ref.current?.showPopover(); } catch { /* gia' aperto, o browser che non lo conosce */ } if (point && ref.current) { const h = ref.current.offsetHeight, w = ref.current.offsetWidth, up = point.y + h + 8 > innerHeight; setAt({ top: Math.max(8, up ? point.y - h : point.y), left: Math.max(8, Math.min(innerWidth - w - 8, point.x)), up }); return; } const k = mark.current, a = (k?.previousElementSibling ?? k?.parentElement)?.getBoundingClientRect(), m = ref.current; if (!a || !m) return; const h = m.offsetHeight, w = m.offsetWidth, up = a.bottom + h + 12 > innerHeight && a.top > h + 12, x = a.left + a.width / 2 < innerWidth / 2 ? a.left : a.right - w; setAt({ top: up ? a.top - h - 6 : a.bottom + 6, left: Math.max(8, Math.min(innerWidth - w - 8, x)), up }); }, []);
  useEffect(() => { const out = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) close(); }, esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); } }; const h = setTimeout(() => addEventListener("pointerdown", out)); addEventListener("keydown", esc, true); addEventListener("resize", close); ref.current?.querySelector("button")?.focus(); return () => { clearTimeout(h); removeEventListener("pointerdown", out); removeEventListener("keydown", esc, true); removeEventListener("resize", close); }; }, [close]);
  return <><span ref={mark} hidden />{createPortal(<div className={`menu${at?.up ? " is-up" : ""}`} role="menu" popover="manual" ref={ref} style={at ? { top: at.top, left: at.left } : { visibility: "hidden", top: 0, left: 0 }}>{items.map((i) => <button key={i.l} type="button" role="menuitem" className={i.bad ? "is-bad" : ""} onClick={() => { close(); i.f(); }}><Icon name={i.icon} size={17} />{i.l}{i.n === undefined ? null : <span className="menu__n">{i.n}</span>}</button>)}</div>, host)}</>;
}

// ---------- finestre ----------
/** Un colore qualsiasi, scritto come codice HEX: si applica appena il codice e' valido. */
function HexField({ color, set }: { color?: number | string; set: (c: string) => void }) {
  const [v, setV] = useState(typeof color === "string" ? color : ""), ok = toHex(v), shown = ok ?? (typeof color === "string" ? color : undefined);
  return <label className={`hexfield${typeof color === "string" ? " is-on" : ""}`}>
    <i style={css({ "--c": shown ?? "transparent" })} aria-hidden="true" />
    <span>{t("Codice HEX", "HEX code")}</span>
    <input value={v} placeholder="#3a7fb0" maxLength={7} spellCheck={false} autoComplete="off" aria-invalid={v !== "" && !ok} onChange={(e) => { setV(e.target.value); const h = toHex(e.target.value); if (h) set(h); }} />
  </label>;
}
export function LookPick({ color, icon, set }: { color?: number | string; icon?: string; set: (p: { color?: number | string; icon?: string }) => void }) {
  return <>
    <div className="field"><span className="field__l">{t("Colore", "Colour")}</span><div className="swatches" role="radiogroup" aria-label={t("Colore", "Colour")}><button type="button" role="radio" aria-checked={color === undefined} aria-label={t("Nessuno", "None")} className="swatch--none" style={css({ "--c": "var(--surface-3)" })} onClick={() => set({ color: undefined, icon })} />{COLORS.map((c, i) => <button key={c} type="button" role="radio" aria-checked={color === i} aria-label={c} style={css({ "--c": c })} onClick={() => set({ color: i, icon })} />)}</div>
      <HexField color={color} set={(c) => set({ color: c, icon })} /></div>
    <div className="field"><span className="field__l">{t("Icona", "Icon")}</span><div className="icons" role="radiogroup" aria-label={t("Icona", "Icon")}>{CHOICES.map((n) => <button key={n} type="button" role="radio" aria-checked={icon === `i:${n}` || (!icon && n === "folder")} aria-label={n} style={css({ "--c": paint(color) ?? "var(--ink-2)" })} onClick={() => set({ color, icon: n === "folder" ? undefined : `i:${n}` })}><Icon name={n} size={18} /></button>)}</div></div>
  </>;
}
/** Nuova cartella da qualunque punto (il + della home): si sceglie anche dove, cassaforte e cartella che la contiene. */
export function NewFolder({ close }: { close: () => void }) {
  const s = useSafe(), vaults = safe.writable(), [vault, setVault] = useState(vaults[0]?.id ?? ""), [up, setUp] = useState("");
  const list = useMemo(() => (vault ? folders(vault, s.items.values(), s.profile?.folders?.[vault]) : []), [vault, s.items, s.profile]);
  const where = <>
    {vaults.length > 1 ? <div className="chips">{vaults.map((v) => <button type="button" key={v.id} className="chip" aria-pressed={vault === v.id} style={css({ "--c": COLORS[v.color] ?? COLORS[0] })} onClick={() => { setVault(v.id); setUp(""); }}><VaultDot v={v} />{v.name}</button>)}</div> : null}
    {list.length ? <div className="field"><span className="field__l">{t("Dove", "Where")}</span><div className="fpick" role="radiogroup" aria-label={t("Dove", "Where")}>
      <button type="button" role="radio" aria-checked={up === ""} onClick={() => setUp("")}><Icon name="vault" size={17} />{t("Al primo livello", "At the top level")}</button>
      {list.map((p) => { const st = styleOf(vault, p); return <button key={p} type="button" role="radio" aria-checked={up === p} style={css({ "--d": p.split("/").length - 1, ...(paint(st.color) ? { "--c": paint(st.color) } : {}) })} onClick={() => setUp(p)}><span className={`lib__ico${st.color !== undefined ? " is-tinted" : ""}`}><Glyph icon={st.icon} size={17} fallback={<Icon name="folder" size={17} />} /></span>{leaf(p)}</button>; })}
    </div></div> : null}
  </>;
  if (!vault) return null;
  return <FolderDialog key={vault} vault={vault} path={null} parent={up} close={close} where={where} />;
}
function FolderDialog({ vault, path, parent: up, close, where }: { vault: string; path: string | null; parent: string; close: () => void; where?: ReactNode }) {
  const st = path ? styleOf(vault, path) : {}, [name, setName] = useState(path ? leaf(path) : ""), [look, setLook] = useState<{ color?: number | string; icon?: string }>(st), { busy, error, setError, run } = useAction();
  const s = useSafe(), v = s.vaults.find((x) => x.id === vault);
  const go = () => { const n = name.replace(/\//g, "-").trim(); if (!n) return setError(t("Dai un nome alla cartella.", "Give the folder a name.")); const to = cleanPath(up ? `${up}/${n}` : n); if (to !== path && folders(vault, s.items.values(), s.profile?.folders?.[vault]).includes(to)) return setError(t("C'è già una cartella con questo nome.", "A folder with this name already exists.")); void run(async () => { if (path) await renameFolder(vault, path, to, look); else { await createFolder(vault, to, look); setFilter({ k: "folder", vault, path: to }); } close(); }); };
  return <Dialog title={path ? t("Modifica cartella", "Edit folder") : up ? t(`Nuova cartella in "${leaf(up)}"`, `New folder in "${leaf(up)}"`) : t(`Nuova cartella in ${v?.name}`, `New folder in ${v?.name}`)} close={close}>
    <form className="stack" onSubmit={(e) => { e.preventDefault(); go(); }}>
      <div className="folderprev" style={css({ "--c": paint(look.color) ?? "var(--ink-2)" })}><span className="lib__ico is-tinted"><Glyph icon={look.icon} size={22} fallback={<Icon name="folder" size={22} />} /></span><b>{name || t("Nuova cartella", "New folder")}</b></div>
      <Field label={t("Nome", "Name")} value={name} onChange={(e) => setName(e.target.value)} autoFocus maxLength={60} autoComplete="off" />
      {where}
      <LookPick {...look} set={setLook} />
      {error ? <Notice>{error}</Notice> : null}
      <div className="dlg__acts"><Btn onClick={close}>{t("Annulla", "Cancel")}</Btn><Btn kind="primary" type="submit" busy={busy}>{path ? t("Salva", "Save") : t("Crea", "Create")}</Btn></div>
    </form>
  </Dialog>;
}
function DeleteFolder({ vault, path, close }: { vault: string; path: string; close: () => void }) {
  const s = useSafe(), n = [...s.items.values()].filter((e) => e.vault === vault && inPath(e.data.folder, path) && !e.data.trashedAt).length, { busy, run } = useAction(), up = parent(path);
  return <Dialog title={t(`Eliminare "${leaf(path)}"?`, `Delete "${leaf(path)}"?`)} close={close}>
    <p>{n ? t(`Le ${n} voci dentro non si cancellano: passano in ${up ? `"${leaf(up)}"` : "cima alla cassaforte"}, con le loro sottocartelle.`, `The ${n} items inside are kept: they move to ${up ? `"${leaf(up)}"` : "the top of the vault"}, with their subfolders.`) : t("La cartella è vuota.", "The folder is empty.")}</p>
    <div className="dlg__acts"><Btn onClick={close}>{t("Tieni", "Keep")}</Btn><Btn kind="danger" busy={busy} onClick={() => void run(async () => { await deleteFolder(vault, path); close(); })}>{t("Elimina cartella", "Delete folder")}</Btn></div>
  </Dialog>;
}
/** Scegliere dove mettere delle voci: una cassaforte e, dentro, una cartella (anche nuova). */
export function FolderPick({ title, vault: start, path: startPath, close, done, action }: { title: string; action?: string; vault?: string; path?: string; close: () => void; done: (vault: string, path: string) => void | Promise<void> }) {
  const s = useSafe(), vaults = safe.writable(), [vault, setVault] = useState(start ?? vaults[0]?.id), [path, setPath] = useState(startPath ?? ""), [fresh, setFresh] = useState(""), { busy, error, run } = useAction();
  const list = useMemo(() => (vault ? folders(vault, s.items.values(), s.profile?.folders?.[vault]) : []), [vault, s.items, s.profile]);
  const go = () => void run(async () => { let p = path; if (fresh.trim()) { p = cleanPath(p ? `${p}/${fresh.replace(/\//g, "-")}` : fresh.replace(/\//g, "-")); await createFolder(vault!, p); } await done(vault!, p); close(); });
  return <Dialog title={title} close={close}>
    {vaults.length > 1 ? <div className="chips">{vaults.map((v) => <button type="button" key={v.id} className="chip" aria-pressed={vault === v.id} style={css({ "--c": COLORS[v.color] ?? COLORS[0] })} onClick={() => { setVault(v.id); setPath(""); }}><VaultDot v={v} />{v.name}</button>)}</div> : null}
    <div className="fpick" role="radiogroup" aria-label={t("Cartella", "Folder")}>
      <button type="button" role="radio" aria-checked={path === ""} onClick={() => setPath("")}><Icon name="vault" size={17} />{t("Nessuna cartella", "No folder")}</button>
      {list.map((p) => { const st = vault ? styleOf(vault, p) : {}; return <button key={p} type="button" role="radio" aria-checked={path === p} style={css({ "--d": p.split("/").length - 1, ...(paint(st.color) ? { "--c": paint(st.color) } : {}) })} onClick={() => setPath(p)}><span className={`lib__ico${st.color !== undefined ? " is-tinted" : ""}`}><Glyph icon={st.icon} size={17} fallback={<Icon name="folder" size={17} />} /></span>{leaf(p)}</button>; })}
    </div>
    <Field label={path ? t(`Nuova cartella dentro "${leaf(path)}" (facoltativa)`, `New folder inside "${leaf(path)}" (optional)`) : t("Nuova cartella (facoltativa)", "New folder (optional)")} value={fresh} onChange={(e) => setFresh(e.target.value)} maxLength={60} autoComplete="off" />
    {error ? <Notice>{error}</Notice> : null}
    <div className="dlg__acts"><Btn onClick={close}>{t("Annulla", "Cancel")}</Btn><Btn kind="primary" busy={busy} disabled={!vault} onClick={go}>{action ?? t("Sposta qui", "Move here")}</Btn></div>
  </Dialog>;
}
/** Dove va una voce, o un'importazione: cassaforte e cartella, da cambiare con un clic. */
export function Where({ vault, path, done, label, title, action }: { vault: string; path: string; done: (vault: string, path: string) => void; label?: string; title?: string; action?: string }) {
  const [on, setOn] = useState(false), v = useSafe().vaults.find((x) => x.id === vault), color = path ? paint(styleOf(vault, path).color) : undefined;
  return <><div className="field"><span className="field__l">{label ?? t("Dove", "Where")}</span><button type="button" className="wherebtn" onClick={() => setOn(true)} style={color ? css({ "--c": color }) : undefined}><VaultDot v={v} />{v?.name}{path ? path.split("/").map((p, i) => <span key={i}><Icon name="chev" size={12} />{p}</span>) : null}<Icon name="move" size={16} /></button></div>
    {on ? <FolderPick title={title ?? t("Dove la metto?", "Where should it go?")} action={action} vault={vault} path={path} close={() => setOn(false)} done={done} /> : null}</>;
}
/** Le cartelle di Bitwarden importate prima che Safe le avesse finivano tra le etichette: si possono convertire. */
export function TagsToFolders() {
  const s = useSafe(), list = [...s.items.values()].filter((e) => !e.data.folder && e.data.tags?.length === 1 && !e.data.trashedAt && s.vaults.find((v) => v.id === e.vault)?.role !== "reader"), any = [...s.items.values()].some((e) => e.data.folder), { busy, run } = useAction(), [gone, setGone] = useState(() => localStorage.getItem("etichette-ok") === "1");
  if (any || gone || list.length < 3) return null;
  return <div className="notice notice--info"><Icon name="folder" size={18} /><div>{t(`${list.length} voci hanno le cartelle di Bitwarden come etichette. Le trasformo in cartelle?`, `${list.length} items have Bitwarden folders as tags. Turn them into folders?`)}<div className="row"><Btn sm kind="primary" busy={busy} onClick={() => void run(async () => { await safe.saveMany(list.map((e) => ({ e, data: { ...e.data, folder: cleanPath(e.data.tags![0]) || undefined, tags: [] } as Item }))); toast(t("Cartelle create", "Folders created")); })}>{t("Trasforma in cartelle", "Turn into folders")}</Btn><Btn sm onClick={() => { localStorage.setItem("etichette-ok", "1"); setGone(true); }}>{t("Lascia così", "Leave as is")}</Btn></div></div></div>;
}
export const folderLabel = (vault: string, path?: string) => (path ? path.split("/").join(" / ") : "");
export const lookOf = styleOf;
