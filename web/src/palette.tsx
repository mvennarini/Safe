// Ricerca rapida (21/12/2026, richiesta di Michele: "cmd+k come Spotlight del Mac"). Si apre da ogni pagina con
// Cmd+K o Ctrl+K: un campo grande al centro, i risultati compaiono sotto mentre scrivi. Su ogni voce si copiano nome
// utente, password, codice 2FA o il dato principale senza aprirla; clic o Invio la aprono. Frecce per muoversi,
// Cmd+C copia la password della voce scelta, Maiusc+Cmd+C il nome utente, Esc chiude.
import { useEffect, useMemo, useRef, useState } from "react";
import { t } from "./i18n.ts";
import { newPick, newWith, openItem } from "./items.tsx";
import { Menu, NewFolder, recent, touchRecent } from "./library.tsx";
import { css, Icon, IconBtn, Tile, toast, useSafe } from "./ui.tsx";
import * as safe from "./engine.ts";
import { copy, host, matches, otpCode, parseOtp } from "./util.ts";
import type { Entry } from "./types.ts";

const score = (e: Entry, q: string) => { const ti = e.data.title.toLowerCase(), w = q.toLowerCase(); return (ti.startsWith(w) ? 0 : ti.includes(w) ? 1 : 2) + (e.data.fav ? -.5 : 0); };

/** I dati da copiare di una voce, nell'ordine in cui servono. */
function grabs(e: Entry): { k: string; l: string; icon: "identity" | "lock" | "clock" | "bank" | "document" | "copy"; v: string | (() => Promise<string> | string); secret?: boolean }[] {
  const d = e.data, out: ReturnType<typeof grabs> = [];
  if (d.username) out.push({ k: "u", l: t("Copia il nome utente", "Copy username"), icon: "identity", v: d.username });
  if (d.password) out.push({ k: "p", l: t("Copia la password", "Copy password"), icon: "lock", v: d.password, secret: true });
  const o = d.totp ? parseOtp(d.totp) : null; if (o) out.push({ k: "o", l: t("Copia il codice 2FA", "Copy 2FA code"), icon: "clock", v: () => otpCode(o), secret: true });
  if (d.card?.number) out.push({ k: "c", l: t("Copia il numero della carta", "Copy card number"), icon: "bank", v: d.card.number.replace(/\s/g, ""), secret: true });
  if (d.type === "note" && d.notes) out.push({ k: "n", l: t("Copia il testo", "Copy the text"), icon: "document", v: d.notes, secret: true });
  if (!out.length) { const x = Object.values(d.extra ?? {}).find(Boolean); if (x) out.push({ k: "x", l: t("Copia il dato", "Copy the value"), icon: "copy", v: x, secret: true }); }
  return out;
}

export function Palette({ go }: { go: (p: "items") => void }) {
  const s = useSafe(), [open, setOpen] = useState(false), [q, setQ] = useState(""), [at, setAt] = useState(0), input = useRef<HTMLInputElement>(null), list = useRef<HTMLUListElement>(null), [closing, setClosing] = useState(false);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey) && !e.altKey) { e.preventDefault(); if (open) close(); else { setQ(""); setAt(0); setOpen(true); } } };
    // il campo cerca in alto a destra apre la ricerca col testo gia' scritto
    const ask = (e: Event) => { setQ((e as CustomEvent<string>).detail ?? ""); setAt(0); setClosing(false); setOpen(true); };
    addEventListener("keydown", k, true); addEventListener("safe:search", ask); return () => { removeEventListener("keydown", k, true); removeEventListener("safe:search", ask); };
  });
  useEffect(() => { if (open) requestAnimationFrame(() => input.current?.focus()); }, [open]);
  const close = () => { setClosing(true); setTimeout(() => { setOpen(false); setClosing(false); }, 160); };

  const res = useMemo(() => {
    if (!open) return [];
    const live = [...s.items.values()].filter((e) => !e.data.trashedAt), w = q.trim();
    if (!w) return recent().map((id) => s.items.get(id)).filter((e): e is Entry => !!e && !e.data.trashedAt).slice(0, 7);
    return live.filter((e) => matches(e.data, w)).sort((a, b) => score(a, w) - score(b, w) || a.data.title.localeCompare(b.data.title)).slice(0, 8);
  }, [open, q, s.items]);
  useEffect(() => { setAt(0); }, [q]);
  useEffect(() => { list.current?.querySelector<HTMLElement>(`[data-i="${at}"]`)?.scrollIntoView({ block: "nearest" }); }, [at]);

  if (!open) return null;
  const pick = (e: Entry) => { touchRecent(e.id); openItem(e.id); close(); go("items"); };
  const key = async (ev: React.KeyboardEvent) => {
    if (ev.key === "Escape") { ev.preventDefault(); close(); }
    else if (ev.key === "ArrowDown") { ev.preventDefault(); setAt((x) => Math.min(res.length - 1, x + 1)); }
    else if (ev.key === "ArrowUp") { ev.preventDefault(); setAt((x) => Math.max(0, x - 1)); }
    else if (ev.key === "Enter" && res[at]) { ev.preventDefault(); pick(res[at]); }
    else if (ev.key.toLowerCase() === "c" && (ev.metaKey || ev.ctrlKey) && res[at] && !(input.current && input.current.selectionStart !== input.current.selectionEnd)) {
      const d = res[at].data, v = ev.shiftKey ? d.username : d.password; if (!v) return; ev.preventDefault(); await copy(v, !ev.shiftKey); touchRecent(res[at].id);
      toast(ev.shiftKey ? t("Nome utente copiato", "Username copied") : t("Password copiata", "Password copied"), "ok");
    }
  };
  const w = q.trim();
  return <div className={`pal${closing ? " is-out" : ""}`} onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
    <div className="pal__box" role="dialog" aria-modal="true" aria-label={t("Ricerca rapida", "Quick search")}>
      <label className="pal__in"><Icon name="search" size={22} /><input ref={input} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={key} placeholder={t("Cerca in Safe", "Search Safe")} spellCheck={false} autoComplete="off" role="combobox" aria-expanded={res.length > 0} aria-controls="pal-list" aria-activedescendant={res[at] ? `pal-${res[at].id}` : undefined} /><kbd>esc</kbd></label>
      {res.length ? <>
        <p className="pal__sec">{w ? t("Voci", "Items") : t("Usate di recente", "Recently used")}</p>
        <ul className="pal__list" id="pal-list" role="listbox" ref={list}>{res.map((e, i) => {
          const d = e.data, sub = [d.username, d.urls?.[0] ? host(d.urls[0]) : "", d.folder].filter(Boolean).join(" · ");
          return <li key={e.id} id={`pal-${e.id}`} data-i={i} role="option" aria-selected={i === at} className={i === at ? "is-at" : ""} style={css({ "--i": i })} onMouseMove={() => { if (i !== at) setAt(i); }} onClick={() => pick(e)}>
            <Tile e={e} /><span className="pal__t"><b>{d.title}</b>{sub ? <small>{sub}</small> : null}</span>
            <span className="pal__acts" onClick={(x) => x.stopPropagation()}>{grabs(e).map((g) => <Grab key={g.k} g={g} id={e.id} />)}</span>
            <span className="pal__go" aria-hidden="true"><Icon name="chev" size={16} /></span>
          </li>;
        })}</ul>
      </> : <p className="pal__none">{w ? t(`Niente che somigli a "${w}".`, `Nothing matches "${w}".`) : t("Scrivi per cercare fra tutte le voci.", "Type to search all items.")}</p>}
      <footer className="pal__foot"><span><kbd>↑</kbd><kbd>↓</kbd>{t("scegli", "move")}</span><span><kbd>↵</kbd>{t("apri", "open")}</span><span><kbd>⌘</kbd><kbd>C</kbd>{t("password", "password")}</span><span><kbd>⇧</kbd><kbd>⌘</kbd><kbd>C</kbd>{t("nome utente", "username")}</span></footer>
    </div>
  </div>;
}

/** Un dato da copiare: l'icona dice cosa (utente, password, codice...), il clic copia e diventa una spunta. */
function Grab({ g, id }: { g: ReturnType<typeof grabs>[number]; id: string }) {
  const [ok, setOk] = useState(false), tm = useRef(0); useEffect(() => () => clearTimeout(tm.current), []);
  const go = async () => { try { await copy(typeof g.v === "string" ? g.v : await g.v(), g.secret); touchRecent(id); setOk(true); clearTimeout(tm.current); tm.current = window.setTimeout(() => setOk(false), 1400); } catch { toast(t("Copia non riuscita.", "Copy failed."), "err"); } };
  return <button type="button" className={`pal__grab${ok ? " is-ok" : ""}`} onClick={() => void go()} aria-label={g.l} data-tip={g.l}><Icon name={ok ? "check" : g.icon} size={16} /></button>;
}

const MAC = /Mac|iPhone|iPad/.test(navigator.platform);
/** Il campo cerca in alto a destra di ogni pagina: sopra la scorciatoia, scrivendo o cliccando si apre la ricerca rapida. */
/** Accanto, il + (21/12/2026, Michele): crea da qui password, altre voci e cartelle, senza passare dalle voci. */
export function TopSearch({ go, page }: { go: (p: "items") => void; page: string }) {
  const open = (q: string) => dispatchEvent(new CustomEvent("safe:search", { detail: q }));
  const [menu, setMenu] = useState(false), [folder, setFolder] = useState(false), rw = safe.writable().length > 0;
  return <div className="topsearch">
    <span className="topsearch__key" aria-hidden="true">{t("Ricerca rapida", "Quick search")}<kbd>{MAC ? "⌘ K" : "Ctrl K"}</kbd></span>
    <div className="topsearch__row">
    {rw && page !== "items" ? <span className="topsearch__new"><IconBtn icon="plus" className="topsearch__plus" label={t("Nuovo", "New")} aria-expanded={menu} onClick={() => setMenu(!menu)} />{menu ? <Menu close={() => setMenu(false)} items={[
      { icon: "login", l: t("Nuova password", "New password"), f: () => { newWith({}); go("items"); } },
      { icon: "note", l: t("Altro: carta, nota, chiave...", "Other: card, note, key..."), f: () => { newPick(); go("items"); } },
      { icon: "folderplus", l: t("Nuova cartella", "New folder"), f: () => setFolder(true) },
    ]} /> : null}</span> : null}
    <label className="topsearch__box" onClick={(e) => { e.preventDefault(); open(""); }} aria-label={t("Cerca in Safe", "Search Safe")}><Icon name="search" size={17} /><input type="search" placeholder={t("Cerca in Safe", "Search Safe")} aria-label={t("Cerca in Safe", "Search Safe")} aria-keyshortcuts={MAC ? "Meta+K" : "Control+K"} value="" onChange={(e) => open(e.target.value)} onFocus={(e) => { e.currentTarget.blur(); open(""); }} /></label>
    </div>
    {folder ? <NewFolder close={() => setFolder(false)} /> : null}
  </div>;
}
