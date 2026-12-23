// Salute (21/12/2026, richiesta di Michele: "da Salute devo poter sistemare tutto senza saltare alla pagina Password, e capire
// quale password e' usata in quali siti, raggruppate per password uguale"). Ogni riga si sistema sul posto: si genera la nuova,
// la si copia, si apre la pagina del sito per cambiarla, si salva. Le ripetute stanno in gruppi, uno per password.
import { useEffect, useMemo, useState } from "react";
import * as safe from "./engine.ts";
import { BreachCard, DueCard, Duplicates } from "./extras.tsx";
import { DotRead } from "./dotfield.tsx";
import { t } from "./i18n.ts";
import { openItem } from "./items.tsx";
import { changePasswordUrl } from "./tools.ts";
import { Btn, CopyBtn, css, Icon, IconBtn, Strength, Tile, toast, useSafe, View } from "./ui.tsx";
import { generate, genPrefs, guesses, host, level, safeLink } from "./util.ts";
import type { Entry } from "./types.ts";

type Go = (p: "items") => void;
const years = (e: Entry) => Math.floor((Date.now() - (e.data.passwordAt ?? e.data.createdAt)) / (365 * 864e5));

export function Health({ go }: { go: Go }) {
  const s = useSafe(), list = useMemo(() => [...s.items.values()].filter((e) => e.data.password && e.data.type === "login" && !e.data.trashedAt), [s.items]), [weak, setWeak] = useState<Map<string, number> | null>(null);
  useEffect(() => { let ok = true; void (async () => { const m = new Map<string, number>(); for (const e of list) { m.set(e.id, level(await guesses(e.data.password!))); if (m.size % 20 === 0) await new Promise((r) => setTimeout(r)); if (!ok) return; } setWeak(m); })(); return () => { ok = false; }; }, [list]);
  const groups = useMemo(() => { const m = new Map<string, Entry[]>(); for (const e of list) m.set(e.data.password!, [...(m.get(e.data.password!) ?? []), e]); return [...m.values()].filter((g) => g.length > 1).sort((a, b) => b.length - a.length); }, [list]);
  const same = groups.flat(), reused = new Set(same.map((e) => e.id));
  const bad = list.filter((e) => (weak?.get(e.id) ?? 9) < 2 && !reused.has(e.id)), old = list.filter((e) => years(e) >= 2 && !reused.has(e.id) && !bad.includes(e));
  const hurt = new Set([...list.filter((e) => (weak?.get(e.id) ?? 9) < 2), ...same].map((e) => e.id)).size, score = list.length ? Math.round(100 * (1 - hurt / list.length)) : 100;
  // le liste lunghe si disegnano a blocchi, un fotogramma alla volta: all'apertura c'e' subito quello che si vede
  const total = groups.length + bad.length + old.length, [n, setN] = useState(6);
  useEffect(() => { if (n >= total) return; const h = requestAnimationFrame(() => setN((x) => x + 6)); return () => cancelAnimationFrame(h); }, [n, total]);
  const gN = Math.min(groups.length, n), bN = Math.max(0, Math.min(bad.length, n - groups.length)), oN = Math.max(0, Math.min(old.length, n - groups.length - bad.length));
  return <View className="view--health" title={t("Salute", "Health")} lead={t("I controlli avvengono sul tuo dispositivo; quello sui furti di dati manda solo l'inizio di un'impronta, mai la password.", "Checks run on your device; the breach check sends only the start of a fingerprint, never the password.")}>
    <div className="card score"><svg viewBox="0 0 120 120" role="img" aria-label={`${score}%`}><circle cx="60" cy="60" r="52" pathLength="1" /><circle cx="60" cy="60" r="52" pathLength="1" style={{ strokeDashoffset: weak ? 1 - score / 100 : 1 }} /></svg><b>{weak ? score : "…"}</b><div><h2>{!list.length ? t("Ancora nessuna password da controllare", "No passwords to check yet") : !weak ? t("Controllo in corso", "Checking") : hurt ? t(`${hurt} da sistemare su ${list.length}`, `${hurt} to fix out of ${list.length}`) : t("Tutte in ordine", "All in good shape")}</h2><p className="muted">{hurt && weak ? t("Si sistemano da qui: Cambia genera una password nuova, tu la metti sul sito e salvi. Comincia dalle ripetute.", "Fix them from here: Change makes a new password, you set it on the site and save. Start with the reused ones.") : t("Password diverse per ogni sito, e difficili da indovinare.", "A different password for every site, and hard to guess.")}</p></div></div>
    {/* due colonne decise qui, non bilanciate dal browser: se un riquadro cresce gli altri restano al loro posto */}
    <div className="hcols"><div className="hcol"><BreachCard list={list} go={go} />
    {groups.length ? <section className="card hgroup-card"><h2>{t("Ripetute", "Reused")} <span className="n">{same.length}</span></h2><p className="muted small">{t(`${groups.length} ${groups.length === 1 ? "password usata" : "password usate"} in più voci. Se un sito viene violato, aprono anche gli altri: dai a ciascuno la sua.`, `${groups.length} ${groups.length === 1 ? "password" : "passwords"} used in several items. If one site is breached, they open the others too: give each its own.`)}</p>
      <div className="hgroups">{groups.slice(0, gN).map((g, i) => <Group key={g[0].id} list={g} lv={weak?.get(g[0].id)} i={i} go={go} />)}</div></section> : null}</div>
    <div className="hcol"><DueCard go={go} />
    {bad.length ? <section className="card"><h2>{t("Deboli", "Weak")} <span className="n">{bad.length}</span></h2><p className="muted small">{t("Si indovinano in fretta con un computer normale.", "Quickly guessed with an ordinary computer.")}</p><ul className="hrows">{bad.slice(0, bN).map((e, i) => <Fix key={e.id} e={e} i={i} go={go} note={t("Debole", "Weak")} tone="amber" />)}</ul></section> : null}
    {old.length ? <section className="card"><h2>{t("Ferme da più di due anni", "Unchanged for over two years")} <span className="n">{old.length}</span></h2><p className="muted small">{t("Se sono forti e uniche non c'è fretta.", "If they are strong and unique there is no hurry.")}</p><ul className="hrows">{old.slice(0, oN).map((e, i) => <Fix key={e.id} e={e} i={i} go={go} note={t(`${years(e)} anni`, `${years(e)} years`)} />)}</ul></section> : null}
    <Duplicates go={go} /></div></div>
  </View>;
}

/** Un gruppo di voci con la stessa password: la password (nascosta) in testa, sotto i siti che la usano. */
function Group({ list, lv, i, go }: { list: Entry[]; lv?: number; i: number; go: Go }) {
  const [show, setShow] = useState(false), pw = list[0].data.password!;
  return <div className="hgroup" style={css({ "--i": i })}>
    <header className="hgroup__head"><span className="hgroup__n">{list.length}</span><div className="hgroup__pw"><small>{t(`Stessa password in ${list.length} voci`, `Same password in ${list.length} items`)}</small>{show ? <DotRead value={pw} label="Password" /> : <span className="hveil" role="img" aria-label={t("Password nascosta", "Hidden password")} />}</div>
      <span className="rank__m" aria-hidden="true">{[0, 1, 2, 3].map((k) => <i key={k} className={k < Math.max(1, lv ?? 4) ? "on" : ""} />)}</span>
      <IconBtn icon={show ? "eyeoff" : "eye"} label={show ? t("Nascondi", "Hide") : t("Mostra", "Show")} onClick={() => setShow(!show)} /><CopyBtn value={pw} secret label={t("Copia la password", "Copy password")} /></header>
    <ul className="hrows">{list.map((e, k) => <Fix key={e.id} e={e} i={k} go={go} />)}</ul>
  </div>;
}

/** Una voce da sistemare: si cambia la password qui, senza lasciare Salute. */
function Fix({ e, i, go, note, tone }: { e: Entry; i: number; go: Go; note?: string; tone?: "amber" | "rose" }) {
  const s = useSafe(), d = e.data, v = s.vaults.find((x) => x.id === e.vault), rw = v?.role !== "reader", url = d.urls?.find(Boolean);
  const change = d.urls?.map((u) => changePasswordUrl(u)).find(Boolean) ?? (url ? safeLink(url) : null);
  const [open, setOpen] = useState(false), [pw, setPw] = useState(""), [busy, setBusy] = useState(false);
  const fresh = async () => { const o = genPrefs(); setPw((await generate(o.mode === "pin" ? { ...o, mode: "random" } : o)).value); };
  const start = () => { setOpen(true); if (!pw) void fresh(); };
  const save = async () => { if (!pw || pw === d.password) return; setBusy(true); try { await safe.save(e.vault, e.id, { ...d, password: pw }, e); toast(t(`"${d.title}" aggiornata`, `"${d.title}" updated`), "ok"); setOpen(false); } finally { setBusy(false); } };
  return <li className={`hrow${open ? " is-open" : ""}`} style={css({ "--i": i })}>
    <div className="hrow__top">
      <Tile e={e} /><span className="hrow__t"><b>{d.title}</b><small>{[url ? host(url) : null, d.username].filter(Boolean).join(" · ") || "\u00a0"}</small></span>
      {note ? <span className={`hrow__note${tone ? ` is-${tone}` : ""}`}>{note}</span> : null}
      <span className="hrow__acts">
        {change ? <a className="icobtn" href={change} target="_blank" rel="noopener noreferrer" aria-label={t("Apri la pagina per cambiarla sul sito", "Open the page to change it on the site")} data-tip={t("Cambiala sul sito", "Change it on the site")}><Icon name="out" size={18} /></a> : null}
        <IconBtn icon="document" label={t("Apri la scheda", "Open item")} onClick={() => { openItem(e.id); go("items"); }} />
        {rw ? <Btn sm kind={open ? "ghost" : "primary"} onClick={() => (open ? setOpen(false) : start())}>{open ? t("Chiudi", "Close") : t("Cambia", "Change")}</Btn> : null}
      </span>
    </div>
    {open ? <div className="hfix">
      <ol className="hfix__steps"><li>{t("Copia la nuova password", "Copy the new password")}</li><li>{change ? <a href={change} target="_blank" rel="noopener noreferrer">{t("Cambiala sul sito", "Change it on the site")}</a> : t("Cambiala sul sito", "Change it on the site")}</li><li>{t("Salva qui", "Save it here")}</li></ol>
      <div className="hfix__in"><input className="mono" value={pw} spellCheck={false} autoComplete="off" aria-label={t("Nuova password", "New password")} onChange={(ev) => setPw(ev.target.value)} /><IconBtn icon="refresh" label={t("Generane un'altra", "Generate another")} onClick={() => void fresh()} /><CopyBtn value={pw} secret label={t("Copia la nuova password", "Copy the new password")} /></div>
      {pw ? <Strength value={pw} /> : null}
      <div className="hfix__acts"><span className="muted small">{t("La vecchia resta nella cronologia della voce.", "The old one stays in the item's history.")}</span><Btn kind="primary" sm busy={busy} disabled={!pw || pw === d.password} onClick={() => void save()}>{t("Salva", "Save")}</Btn></div>
    </div> : null}
  </li>;
}
