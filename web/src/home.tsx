// La home di Safe (21/12/2026, rifatta da capo: Michele voleva una home bella e appagante come quella di Hippo, non
// l'elenco con l'occhio). Saluto e una frase sulla cassaforte; quattro numeri che portano dove serve; il caveau (caveau.ts)
// con tutte le voci a spicchi per cartella; sotto, cosa sistemare, le voci usate di recente e le preferite, con la
// password da copiare subito.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Caveau, type CavPoint } from "./caveau.ts";
import { anchorOf, Peek, type Anchor } from "./peek.tsx";
import { t } from "./i18n.ts";
import { openItem } from "./items.tsx";
import { dueSoon, lookOf, recent, setFilter, type Filter } from "./library.tsx";
import { paint, toHex, CopyBtn, css, Icon, Tile, Title, useSafe } from "./ui.tsx";
import { guesses, host, level } from "./util.ts";
import type { Entry } from "./types.ts";

type Go = (p: "items" | "health" | "people") => void;
const hex = (c: string): [number, number, number] => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
const PALETTE = ["#7fa7e0", "#d98a6a", "#8fc79a", "#e0c27f", "#e08fa8", "#a7b8e8", "#c7a98a", "#9fd3cf", "#c9a0dc", "#b8c98a"];

export function Home({ go }: { go: Go }) {
  const s = useSafe(), me = s.me!, first = me.name.split(/\s+/)[0];
  const live = useMemo(() => [...s.items.values()].filter((e) => !e.data.trashedAt), [s.items]);
  const logins = useMemo(() => live.filter((e) => e.data.password && e.data.type === "login"), [live]);
  const [weak, setWeak] = useState<Map<string, number> | null>(null);
  useEffect(() => { let ok = true; void (async () => { const m = new Map<string, number>(); for (const e of logins) { m.set(e.id, level(await guesses(e.data.password!))); if (m.size % 20 === 0) await new Promise((r) => setTimeout(r)); if (!ok) return; } setWeak(m); })(); return () => { ok = false; }; }, [logins]);
  const reused = useMemo(() => { const m = new Map<string, number>(); for (const e of logins) m.set(e.data.password!, (m.get(e.data.password!) ?? 0) + 1); return m; }, [logins]);
  const isReused = (e: Entry) => (reused.get(e.data.password ?? "") ?? 0) > 1, isWeak = (e: Entry) => (weak?.get(e.id) ?? 9) < 2;
  const hurt = logins.filter((e) => isReused(e) || isWeak(e)), score = logins.length ? Math.round(100 * (1 - hurt.length / logins.length)) : 100;
  const due = live.filter((e) => dueSoon(e)), week = live.filter((e) => Date.now() - e.data.createdAt < 7 * 864e5).length, shared = s.vaults.filter((v) => v.kind === "shared");

  // gruppi del caveau: cassaforte + cartella di primo livello
  const { groups, points } = useMemo(() => {
    const key = (e: Entry) => `${e.vault}\u0000${(e.data.folder ?? "").split("/")[0]}`, by = new Map<string, Entry[]>();
    for (const e of live) by.set(key(e), [...(by.get(key(e)) ?? []), e]);
    const sorted = [...by.entries()].sort((a, b) => b[1].length - a[1].length).map(([k, list]) => { const [vault, top] = k.split("\u0000"), c = top ? paint(lookOf(vault, top).color) : undefined; return { k, list, vault, top, chosen: c ? toHex(c) : null }; });
    // il colore scelto per la cartella; a chi non ne ha si da' uno dei nostri che nessuno abbia gia' scelto
    const taken = new Set(sorted.map((g) => g.chosen)), free = PALETTE.filter((c) => !taken.has(c)), auto = free.length ? free : PALETTE; let n = 0;
    const groups = sorted.map(({ k, list, vault, top, chosen }) => {
      const v = s.vaults.find((x) => x.id === vault), color = chosen ?? (top ? auto[n++ % auto.length]! : "#c9cdd1");
      return { k, vault, top, name: top || (s.vaults.length > 1 ? v?.name ?? "" : t("Senza cartella", "No folder")), color, list };
    });
    const points: CavPoint[] = groups.flatMap((g, gi) => g.list.map((e) => ({ id: e.id, group: gi, color: hex(g.color), state: 0 as const })));
    return { groups, points };
  }, [live, s.vaults, s.profile]); // eslint-disable-line react-hooks/exhaustive-deps
  const stateOf = useMemo(() => new Map(points.map((p) => { const e = s.items.get(p.id)!; return [p.id, isReused(e) ? 2 : isWeak(e) ? 1 : 0] as const; })), [points, weak, reused]); // eslint-disable-line react-hooks/exhaustive-deps

  const openFull = (id: string) => { openItem(id); go("items"); };
  const [peek, setPeek] = useState<{ id: string; at: Anchor } | null>(null);
  // l'anteprima non deve spostare la pagina: il clic non da' il fuoco alla riga (Chrome la porterebbe in vista scorrendo)
  // e chiudendola si torna esattamente dove si era
  const y = useRef(0), work = () => document.querySelector<HTMLElement>(".work");
  const open = (id: string, at: Anchor) => { y.current = work()?.scrollTop ?? 0; setPeek({ id, at }); };
  const shut = () => { setPeek(null); const w = work(); if (w) w.scrollTop = y.current; };
  const show = (f: Filter) => { setFilter(f); go("items"); };
  const rec = recent().map((id) => s.items.get(id)).filter((e): e is Entry => !!e && !e.data.trashedAt).slice(0, 4);
  const favAll = live.filter((e) => e.data.fav), favs = favAll.slice(0, 4), favCount = favAll.length;
  const [tab, setTab] = useState<"rec" | "fav">("rec");
  const folders = groups.filter((g) => g.top).length;

  const tiles = [
    { k: t("Voci", "Items"), v: live.length.toLocaleString("it-IT"), sub: week ? t(`${week} aggiunte questa settimana`, `${week} added this week`) : t("Nessuna nuova questa settimana", "None new this week"), go: () => show({ k: "all" }) },
    { k: t("Salute", "Health"), v: weak ? `${score}` : "…", unit: "/100", sub: !weak ? t("Controllo in corso", "Checking") : hurt.length ? t(`${hurt.length} da sistemare`, `${hurt.length} to fix`) : t("Tutte in ordine", "All in good shape"), warn: !!weak && hurt.length > 0, go: () => go("health") },
    { k: t("Scadenze", "Due"), v: `${due.length}`, sub: due.length ? t("entro due mesi", "within two months") : t("Niente in scadenza", "Nothing due"), warn: due.length > 0, go: () => show({ k: "due" }) },
    { k: t("Condivise", "Shared"), v: `${shared.length}`, sub: shared.length ? t(`${shared.length === 1 ? "cassaforte" : "casseforti"} con altre persone`, "vaults with other people") : t("Solo tue, per ora", "Only yours, for now"), go: () => go("people") },
  ];

  return <div className="home">
    <header className="home__head"><Title>{t(`Ciao, ${first}`, `Hi, ${first}`)}</Title>
      <p className="home__lead">{live.length ? t(`${live.length} ${live.length === 1 ? "voce" : "voci"} al sicuro in ${folders} ${folders === 1 ? "cartella" : "cartelle"}${s.vaults.length > 1 ? ` e ${s.vaults.length} casseforti` : ""}. ${live.length === 1 ? "Cifrata" : "Cifrate"} qui, prima di partire.`, `${live.length} ${live.length === 1 ? "item" : "items"} safe in ${folders} ${folders === 1 ? "folder" : "folders"}${s.vaults.length > 1 ? ` and ${s.vaults.length} vaults` : ""}. Encrypted here, before they leave.`) : t("La cassaforte è pronta: aggiungi la prima voce o importa da un altro gestore.", "Your vault is ready: add the first item or import from another manager.")}</p></header>
    <ul className="home__tiles">{tiles.map((x, i) => <li key={x.k} style={css({ "--i": i })}><button type="button" className="tile2" onClick={x.go}><span className="tile2__k">{x.k}</span><span className="tile2__v">{x.v}{x.unit ? <small>{x.unit}</small> : null}</span><span className={`tile2__sub${x.warn ? " is-warn" : ""}`}>{x.sub}</span></button></li>)}</ul>
    <Vault groups={groups} points={points} stateOf={stateOf} open={open} show={show} />
    <section className="hcard home__fix"><div className="hcard__head"><h2>{t("Salute del caveau", "Vault health")}</h2>{logins.length ? <button type="button" className="hlink" onClick={() => go("health")}>{t("Vedi tutto", "See all")}</button> : null}</div>
      {!weak ? <p className="muted small">{t("Sto controllando le password…", "Checking passwords…")}</p> : <Vitals logins={logins} weak={weak} isReused={isReused} groups={new Set(logins.filter(isReused).map((e) => e.data.password)).size} go={() => go("health")} />}
    </section>
    <section className="hcard home__recent"><div className="hcard__head"><div className="htabs" role="tablist">{(["rec", "fav"] as const).map((k) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? "is-on" : ""} onClick={() => setTab(k)}>{k === "rec" ? t("Usate di recente", "Recently used") : t("Preferite", "Favourites")}{k === "fav" && favCount ? <span>{favCount}</span> : null}</button>)}</div><button type="button" className="hlink" onClick={() => show({ k: tab === "rec" ? "recent" : "fav" })}>{t("Vedi tutto", "See all")}</button></div>
      {(tab === "rec" ? rec : favs).length ? <ul className="quick" key={tab}>{(tab === "rec" ? rec : favs).map((e, i) => <Quick key={e.id} e={e} i={i} open={open} />)}</ul> : <p className="muted small">{tab === "rec" ? t("Le voci che apri o copi compaiono qui.", "Items you open or copy show up here.") : t("Segna una voce con la stella e la ritrovi qui.", "Star an item and you will find it here.")}</p>}
    </section>
    {peek ? <Peek key={peek.id} id={peek.id} at={peek.at} close={shut} openFull={openFull} /> : null}
  </div>;
}

function Quick({ e, i, open }: { e: Entry; i: number; open: (id: string, at: Anchor) => void }) {
  const sub = e.data.username || (e.data.urls?.[0] ? host(e.data.urls[0]) : "");
  return <li style={css({ "--i": i })}><button type="button" className="quick__open" onMouseDown={(ev) => ev.preventDefault()} onClick={(ev) => open(e.id, anchorOf(ev.currentTarget))}><Tile e={e} /><span className="quick__t"><b>{e.data.title}</b>{sub ? <small>{sub}</small> : null}</span></button>{e.data.password ? <CopyBtn value={e.data.password} secret small label={t("Copia la password", "Copy password")} /> : null}</li>;
}

type Group = { k: string; name: string; color: string; list: Entry[]; vault: string; top: string };
function Vault({ groups, points, stateOf, open, show }: { groups: Group[]; points: CavPoint[]; stateOf: Map<string, number>; open: (id: string, at: Anchor) => void; show: (f: Filter) => void }) {
  const cv = useRef<HTMLCanvasElement>(null), cav = useRef<Caveau | null>(null), s = useSafe(), [tip, setTip] = useState<{ id: string; x: number; y: number } | null>(null), [focus, setFocus] = useState(-1);
  const sig = points.map((p) => p.id + p.group).join() + [...stateOf.values()].join("");
  useEffect(() => {
    const c = new Caveau(cv.current!, points.map((p) => ({ ...p, state: (stateOf.get(p.id) ?? 0) as 0 | 1 | 2 })), groups.length); cav.current = c;
    c.onHover = (id, x, y) => setTip(id ? { id, x, y } : null); c.onPick = (id, x, y) => { const r = cv.current!.getBoundingClientRect(); open(id, { x: r.left + x - 6, y: r.top + y - 6, w: 12, h: 12 }); }; c.start();
    return () => { c.destroy(); cav.current = null; };
  }, [sig]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { cav.current?.setFocus(focus); }, [focus, sig]);
  const e = tip ? s.items.get(tip.id) : undefined, g = e ? groups.find((x) => x.list.includes(e)) : undefined;
  return <section className="home__vault" aria-label={t("Il caveau: tutte le voci per cartella", "The vault: all items by folder")}>
    <div className="cavbox"><canvas ref={cv} className="home__cav" aria-hidden="true" />
    {e ? <div className="cavtip" style={{ left: tip!.x, top: tip!.y }} key={tip!.id}><b>{e.data.title}</b><small>{g?.name}{e.data.username ? ` · ${e.data.username}` : ""}</small></div> : null}
    </div><div className="cavfoot"><Legend groups={groups} setFocus={setFocus} show={show} />
    <p className="cavkey"><span><i className="is-amber" />{t("debole", "weak")}</span><span><i className="is-rose" />{t("ripetuta", "reused")}</span></p></div>
  </section>;
}

/** Legenda delle cartelle sotto il caveau: due righe, poi "+N" le apre tutte a cascata (con molte cartelle copriva i puntini). */
function Legend({ groups, setFocus, show }: { groups: Group[]; setFocus: (i: number) => void; show: (f: Filter) => void }) {
  const ul = useRef<HTMLUListElement>(null), [all, setAll] = useState(false), [hid, setHid] = useState(0), [h, setH] = useState<{ two: number; full: number } | null>(null);
  useLayoutEffect(() => {
    const el = ul.current!; const measure = () => { const li = [...el.children] as HTMLElement[]; if (!li.length) return; const row = li[0].offsetHeight, gap = 5, two = row * 2 + gap;
      setHid(li.filter((x) => x.offsetTop - li[0].offsetTop >= two - 2).length); setH({ two, full: el.scrollHeight }); };
    measure(); const o = new ResizeObserver(measure); o.observe(el); return () => o.disconnect();
  }, [groups]);
  return <div className={`cavleg${all ? " is-all" : ""}`}>
    <ul ref={ul} style={h ? { maxHeight: `${all ? h.full : h.two}px` } : undefined}>{groups.map((x, i) => <li key={x.k} style={css({ "--i": i })}><button type="button" style={css({ "--c": x.color })} onPointerEnter={() => setFocus(i)} onPointerLeave={() => setFocus(-1)} onFocus={() => setFocus(i)} onBlur={() => setFocus(-1)} onClick={() => show(x.top ? { k: "folder", vault: x.vault, path: x.top } : { k: "vault", vault: x.vault })}><i />{x.name}<span>{x.list.length}</span></button></li>)}</ul>
    {hid || all ? <button type="button" className="cavleg__more" aria-expanded={all} onClick={() => setAll(!all)}>{all ? t("Meno", "Less") : `+${hid}`}<Icon name="chev" size={14} /></button> : null}
  </div>;
}

/** Una riga di puntini, uno per password: rosa le ripetute, ambra le deboli, spenti quelli a posto. Si legge a colpo d'occhio. */
/** Lo stato del caveau a colpo d'occhio, senza voci: punteggio, forza delle password, rischi principali. */
function Vitals({ logins, weak, isReused, groups, go }: { logins: Entry[]; weak: Map<string, number>; isReused: (e: Entry) => boolean; groups: number; go: () => void }) {
  if (!logins.length) return <p className="muted small">{t("Aggiungi un accesso e qui vedi come stanno le tue password.", "Add a login and see here how your passwords are doing.")}</p>;
  const n = logins.length, r = logins.filter(isReused).length, w = logins.filter((e) => !isReused(e) && (weak.get(e.id) ?? 4) < 2).length, ok = n - r - w, score = Math.round((100 * ok) / n);
  const lv = [0, 0, 0, 0, 0]; for (const e of logins) lv[weak.get(e.id) ?? 4]++; const top = Math.max(1, ...lv);
  const age = (e: Entry) => (Date.now() - (e.data.passwordAt ?? e.data.createdAt)) / (365 * 864e5), old = logins.filter((e) => age(e) >= 2).length, mfa = logins.filter((e) => e.data.totp).length;
  const avg = logins.reduce((x, e) => x + age(e), 0) / n, avgTxt = avg < 1 ? (() => { const m = Math.max(1, Math.round(avg * 12)); return m === 1 ? t("1 mese", "1 month") : t(`${m} mesi`, `${m} months`); })() : t(`${avg.toFixed(1).replace(".", ",")} anni`, `${avg.toFixed(1)} years`);
  const word = score >= 90 ? t("Ottima", "Excellent") : score >= 75 ? t("Buona", "Good") : score >= 50 ? t("Da migliorare", "Needs work") : t("A rischio", "At risk");
  const NAMES = [t("Pessime", "Very weak"), t("Deboli", "Weak"), t("Discrete", "Fair"), t("Buone", "Good"), t("Ottime", "Excellent")];
  return <button type="button" className="vit" onClick={go} aria-label={t(`Salute ${score} su 100: ${r} ripetute, ${w} deboli, ${ok} a posto`, `Health ${score} of 100: ${r} reused, ${w} weak, ${ok} fine`)}>
    <div className="vit__top">
      <svg className="vit__ring" viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="50" pathLength="100" /><circle cx="60" cy="60" r="50" pathLength="100" className="is-r" style={css({ "--a": r / n * 100, "--o": 0 })} /><circle cx="60" cy="60" r="50" pathLength="100" className="is-w" style={css({ "--a": w / n * 100, "--o": r / n * 100 })} /><circle cx="60" cy="60" r="50" pathLength="100" className="is-o" style={css({ "--a": ok / n * 100, "--o": (r + w) / n * 100 })} /></svg>
      <span className="vit__score"><b>{score}</b><small>/100</small></span>
      <div className="vit__sum"><strong>{word}</strong><span>{r + w ? t(`${r + w} password su ${n} da sistemare`, `${r + w} of ${n} passwords to fix`) : t(`Tutte le ${n} password sono in ordine`, `All ${n} passwords are in good shape`)}</span>
        <span className="vit__leg"><span><i className="is-r" /><b>{r}</b> {t("ripetute", "reused")}</span><span><i className="is-w" /><b>{w}</b> {t("deboli", "weak")}</span><span><i className="is-o" /><b>{ok}</b> {t("a posto", "fine")}</span></span></div>
    </div>
    <div className="vit__bars" aria-hidden="true">{lv.map((c, i) => <span key={i} className={`l${i}`} style={css({ "--h": c / top, "--i": i })}><b>{c}</b><i /><small>{NAMES[i]}</small></span>)}</div>
    <dl className="vit__facts">
      <div><dt>{t("Riusate", "Reused")}</dt><dd>{groups}<small>{t(groups === 1 ? " gruppo" : " gruppi", groups === 1 ? " group" : " groups")}</small></dd></div>
      <div><dt>{t("Ferme 2+ anni", "Unchanged 2y+")}</dt><dd>{old}</dd></div>
      <div><dt>{t("Età media", "Average age")}</dt><dd>{avgTxt}</dd></div>
      <div><dt>{t("Con 2FA", "With 2FA")}</dt><dd>{mfa}<small>/{n}</small></dd></div>
    </dl>
  </button>;
}
