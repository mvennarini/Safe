// Pezzi delle pagine aggiunti dopo: modalita' viaggio, codici 2FA da Google Authenticator, link attivi, password violate, doppioni.
import { useEffect, useMemo, useState } from "react";
import * as safe from "./engine.ts";
import { ago, date, t } from "./i18n.ts";
import { dueSoon, setFilter } from "./library.tsx";
import { decodeQr, parseMigration } from "./tools.ts";
import { Btn, Dialog, Icon, Notice, Tile, Toggle, toast, useAction, useSafe, VaultDot } from "./ui.tsx";
import { emptyItem, expiryOf, host, parseOtp, rotateDue } from "./util.ts";
import type { Entry } from "./types.ts";

// ---------- modalita' viaggio ----------
export function TravelCard() {
  const s = useSafe(), on = !!s.me!.travel, { busy, error, run } = useAction(), [sure, setSure] = useState(false), hidden = s.vaults.filter((v) => v.hide);
  return <section className="card"><h2><Icon name="travel" size={20} /> {t("Modalità viaggio", "Travel mode")}</h2>
    <p className="muted small">{t("Prima di un controllo alla frontiera: le casseforti che segni spariscono da tutti i tuoi dispositivi, anche dalla copia offline, finché non la spegni. Chi guarda vede solo il resto, e nessun segno che manchi qualcosa.", "Before a border check: the vaults you mark disappear from all your devices, including the offline copy, until you turn it off. Whoever looks sees only the rest, with no sign anything is missing.")}</p>
    {on ? <div className="notice notice--info"><Icon name="travel" size={18} /><div>{t("Attiva. Le casseforti nascoste non sono su questo dispositivo.", "On. Hidden vaults are not on this device.")}</div></div> : null}
    {s.vaults.filter((v) => v.kind === "shared" || !on).map((v) => v.kind === "personal" ? <div className="set" key={v.id}><div><b><VaultDot v={v} /> {v.name}</b><p className="muted small">{t("La personale resta sempre visibile: sposta in un'altra cassaforte ciò che vuoi nascondere.", "The personal vault always stays visible: move what you want to hide to another vault.")}</p></div></div>
      : <Toggle key={v.id} label={v.name} hint={v.hide ? t("Sparisce in viaggio", "Hidden while travelling") : t("Resta visibile", "Stays visible")} on={!!v.hide} set={(x) => void run(() => safe.setHidden(v.id, x))} />)}
    {!on && !s.vaults.some((v) => v.kind === "shared") ? <p className="muted small">{t("Per usarla crea una cassaforte (da Condivisi, anche solo per te) e mettici le voci da nascondere.", "To use it, create a vault (from Shared, even just for you) and put the items to hide in it.")}</p> : null}
    {error ? <Notice>{error}</Notice> : null}
    <div className="row">{on ? <Btn kind="primary" busy={busy} onClick={() => void run(async () => { await safe.setTravel(false); toast(t("Modalità viaggio spenta: le casseforti tornano", "Travel mode off: vaults are coming back")); })}>{t("Spegni la modalità viaggio", "Turn off travel mode")}</Btn>
      : <Btn kind="primary" icon="travel" disabled={!hidden.length} onClick={() => setSure(true)}>{t("Attiva la modalità viaggio", "Turn on travel mode")}</Btn>}</div>
    {sure ? <Dialog title={t("Attivare la modalità viaggio?", "Turn on travel mode?")} close={() => setSure(false)}><p>{t(`Spariranno ${hidden.map((v) => `"${v.name}"`).join(", ")} da tutti i tuoi dispositivi. Per riaverle dovrai spegnerla, con password o passkey.`, `${hidden.map((v) => `"${v.name}"`).join(", ")} will disappear from all your devices. To get them back you turn it off, with password or passkey.`)}</p><div className="dlg__acts"><Btn onClick={() => setSure(false)}>{t("Annulla", "Cancel")}</Btn><Btn kind="primary" busy={busy} onClick={() => void run(async () => { await safe.setTravel(true); setSure(false); toast(t("Modalità viaggio attiva", "Travel mode on")); })}>{t("Attiva", "Turn on")}</Btn></div></Dialog> : null}
  </section>;
}

// ---------- codici 2FA da QR ----------
type Found = { uri: string; label: string; issuer: string; match: Entry | null; pick: boolean };
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
function matchOf(issuer: string, account: string, items: Entry[]): Entry | null {
  const i = norm(issuer), a = account.toLowerCase(); if (!i && !a) return null;
  const logins = items.filter((e) => !e.data.trashedAt && (e.data.type === "login" || e.data.type === "bank" || e.data.type === "server") && !e.data.totp);
  const score = (e: Entry) => { const tt = norm(e.data.title), h = (e.data.urls ?? []).map((u) => norm(host(u))); let s = 0; if (i && (tt.includes(i) || i.includes(tt) && tt.length > 2)) s += 2; if (i && h.some((x) => x.includes(i))) s += 2; if (a && e.data.username?.toLowerCase() === a) s += 3; return s; };
  const best = logins.map((e) => [e, score(e)] as const).filter(([, s]) => s >= 2).sort((x, y) => y[1] - x[1]); return best[0]?.[0] ?? null;
}
export function OtpImport({ close }: { close: () => void }) {
  const s = useSafe(), [found, setFound] = useState<Found[]>([]), { busy, error, setError, run } = useAction(), [over, setOver] = useState(false), items = useMemo(() => [...s.items.values()], [s.items]);
  const read = (files: File[]) => void run(async () => {
    const add: Found[] = [];
    for (const f of files) { const txt = await decodeQr(f); if (!txt) continue; const uris = txt.startsWith("otpauth-migration:") ? parseMigration(txt) : parseOtp(txt) ? [txt] : []; for (const uri of uris) { const u = new URL(uri), lab = decodeURIComponent(u.pathname.slice(1)), issuer = u.searchParams.get("issuer") ?? (lab.includes(":") ? lab.split(":")[0] : ""), account = lab.includes(":") ? lab.split(":").slice(1).join(":") : lab; if (![...found, ...add].some((x) => x.uri === uri)) add.push({ uri, label: account, issuer, match: matchOf(issuer, account, items), pick: true }); } }
    if (!add.length) setError(t("Nelle immagini non trovo codici 2FA. Prova con una schermata più nitida.", "No 2FA codes found in the images. Try a sharper screenshot."));
    setFound((x) => [...x, ...add]);
  });
  useEffect(() => { const p = (e: ClipboardEvent) => { const f = [...(e.clipboardData?.files ?? [])].filter((x) => x.type.startsWith("image/")); if (f.length) { e.preventDefault(); read(f); } }; addEventListener("paste", p); return () => removeEventListener("paste", p); });
  const save = () => void run(async () => {
    const v = safe.writable().find((x) => x.kind === "personal") ?? safe.writable()[0]; let n = 0;
    for (const f of found.filter((x) => x.pick)) { const cur = f.match ? safe.getState().items.get(f.match.id) : undefined; if (cur) await safe.save(cur.vault, cur.id, { ...cur.data, totp: f.uri }, cur); else await safe.save(v.id, null, { ...emptyItem("login"), title: f.issuer || f.label || "2FA", username: f.label, totp: f.uri, urls: [] }); n++; }
    toast(t(`${n} codici 2FA salvati`, `${n} 2FA codes saved`)); close();
  });
  return <Dialog title={t("Codici 2FA da QR", "2FA codes from QR")} close={close} wide>
    <p className="muted">{t("In Google Authenticator: menu, Trasferisci account, Esporta. Fai una schermata di ogni QR e trascinale qui, oppure incollale. Vanno bene anche i QR dei siti. Le immagini si leggono qui e non partono.", "In Google Authenticator: menu, Transfer accounts, Export. Screenshot each QR and drop them here, or paste them. Site QR codes work too. Images are read here and never sent.")}</p>
    <label className={`drop${over ? " is-over" : ""}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); read([...e.dataTransfer.files]); }}><Icon name="qr" size={32} /><b>{busy ? t("Leggo…", "Reading…") : t("Trascina qui le schermate, o scegli i file", "Drop screenshots here, or choose files")}</b><input type="file" accept="image/*" multiple hidden onChange={(e) => { read([...(e.target.files ?? [])]); e.target.value = ""; }} /></label>
    {found.length ? <ul className="people">{found.map((f, i) => <li key={f.uri}><label className="pick"><input type="checkbox" checked={f.pick} onChange={() => setFound(found.map((x, k) => (k === i ? { ...x, pick: !x.pick } : x)))} /><span><b>{f.issuer || f.label}</b><small>{f.label}{f.match ? t(` · va in "${f.match.data.title}"`, ` · goes into "${f.match.data.title}"`) : t(" · voce nuova", " · new item")}</small></span></label></li>)}</ul> : null}
    {error ? <Notice>{error}</Notice> : null}
    <div className="dlg__acts"><Btn onClick={close}>{t("Annulla", "Cancel")}</Btn><Btn kind="primary" busy={busy} disabled={!found.some((x) => x.pick)} onClick={save}>{t(`Salva ${found.filter((x) => x.pick).length}`, `Save ${found.filter((x) => x.pick).length}`)}</Btn></div>
  </Dialog>;
}

// ---------- link attivi ----------
export function SendsCard() {
  const [list, setList] = useState<Awaited<ReturnType<typeof safe.listSends>> | null>(null), { error, run } = useAction(), s = useSafe();
  const load = () => void safe.listSends().then(setList).catch(() => setList(null));
  useEffect(load, [s.items]);
  if (!list?.length) return null;
  return <section className="card"><h2><Icon name="link" size={20} /> {t("Link condivisi", "Shared links")} <span className="n">{list.length}</span></h2><p className="muted small">{t("Copie di voci mandate a chi non ha Safe. Chiudi quelle che non servono più.", "Copies of items sent to people without Safe. Close the ones you no longer need.")}</p>
    {list.map((l) => <div className="set" key={l.id}><div><b>{l.label || t("Senza nome", "Untitled")}{l.locked ? <Icon name="lock" size={14} /> : null}</b><p className="muted small">{t("Creato", "Created")} {ago(l.createdAt)} · {t("scade", "expires")} {ago(l.expiresAt)} · {l.maxViews ? t(`aperto ${l.views} su ${l.maxViews}`, `opened ${l.views} of ${l.maxViews}`) : t(`aperto ${l.views} volte`, `opened ${l.views} times`)}</p></div><Btn sm kind="danger" onClick={() => void run(async () => { await safe.revokeSend(l.id); load(); toast(t("Link chiuso", "Link closed")); })}>{t("Chiudi", "Close")}</Btn></div>)}
    {error ? <Notice>{error}</Notice> : null}
  </section>;
}

// ---------- salute: violate, doppioni, scadenze ----------
const Row = ({ e, go, sub }: { e: Entry; go: (p: "items") => void; sub?: string }) => <li className="item"><button type="button" className="item__open" onClick={() => { void import("./items.tsx").then((m) => { m.openItem(e.id); go("items"); }); }}><Tile e={e} /><span className="item__txt"><b>{e.data.title}</b><small>{sub ?? e.data.username}</small></span><Icon name="right" size={18} /></button></li>;
export function BreachCard({ list, go }: { list: Entry[]; go: (p: "items") => void }) {
  const [hits, setHits] = useState<Map<string, number> | null>(null), [at, setAt] = useState(0), { busy, error, run } = useAction();
  const bad = hits ? list.filter((e) => (hits.get(e.data.password!) ?? 0) > 0) : [];
  return <section className="card"><h2>{t("Password violate", "Breached passwords")} {hits ? <span className="n">{bad.length}</span> : null}</h2>
    <p className="muted small">{t("Controlla se le tue password compaiono nei furti di dati noti (Have I Been Pwned). Dal server parte solo l'inizio dell'impronta di ogni password, mai la password: nessuno, nemmeno quel servizio, può sapere quale controlli.", "Checks whether your passwords appear in known data breaches (Have I Been Pwned). Only the start of each password's fingerprint leaves the server, never the password: nobody, not even that service, can tell which one you checked.")}</p>
    <div className={`grow${hits ? " is-open" : ""}`}><div>{hits ? bad.length ? <ul className="items items--flat">{bad.map((e) => <Row key={e.id} e={e} go={go} sub={t(`Trovata ${hits.get(e.data.password!)!.toLocaleString("it-IT")} volte nei furti: cambiala`, `Found ${hits.get(e.data.password!)!.toLocaleString()} times in breaches: change it`)} />)}</ul> : <Notice kind="ok">{t(`Nessuna delle ${list.length} password compare nei furti noti.`, `None of the ${list.length} passwords appear in known breaches.`)}</Notice> : null}</div></div>
    {error ? <Notice>{error}</Notice> : null}
    <div className="row"><Btn icon="shield" busy={busy} disabled={!list.length} onClick={() => void run(async () => { setHits(await safe.breached([...new Set(list.map((e) => e.data.password!))])); setAt(Date.now()); })}>{hits ? t("Controlla di nuovo", "Check again") : t("Controlla adesso", "Check now")}</Btn>{at ? <span className="muted small">{t("Ultimo controllo", "Last check")} {ago(at)}</span> : null}</div>
  </section>;
}
export function Duplicates({ go }: { go: (p: "items") => void }) {
  const s = useSafe(), groups = useMemo(() => { const m = new Map<string, Entry[]>(); for (const e of s.items.values()) { if (e.data.trashedAt) continue; const k = [e.vault, e.data.type, e.data.title.trim().toLowerCase(), e.data.username ?? "", e.data.password ?? "", (e.data.urls ?? []).map(host).join()].join("|"); m.set(k, [...(m.get(k) ?? []), e]); } return [...m.values()].filter((g) => g.length > 1); }, [s.items]), { busy, run } = useAction();
  if (!groups.length) return null;
  const extra = groups.flatMap((g) => [...g].sort((a, b) => b.data.updatedAt - a.data.updatedAt).slice(1));
  return <section className="card"><h2>{t("Doppioni", "Duplicates")} <span className="n">{extra.length}</span></h2><p className="muted small">{t("Voci identiche: stesso nome, utente, password e sito. Di solito arrivano da importazioni ripetute.", "Identical items: same name, user, password and site. They usually come from repeated imports.")}</p>
    <ul className="items items--flat">{groups.slice(0, 50).map((g) => <Row key={g[0].id} e={g[0]} go={go} sub={t(`${g.length} copie identiche`, `${g.length} identical copies`)} />)}</ul>
    <div className="row"><Btn busy={busy} onClick={() => void run(async () => { const now = Date.now(); await safe.saveMany(extra.map((e) => ({ e, data: { ...e.data, trashedAt: now } }))); toast(t(`${extra.length} doppioni nel cestino`, `${extra.length} duplicates moved to trash`), "ok", () => void safe.saveMany(extra.map((e) => ({ e: safe.getState().items.get(e.id)!, data: { ...e.data, trashedAt: undefined } })).filter((x) => x.e))); })}>{t(`Tieni la più recente, il resto nel cestino`, `Keep the newest, trash the rest`)}</Btn></div>
  </section>;
}
export function DueCard({ go }: { go: (p: "items") => void }) {
  const s = useSafe(), list = [...s.items.values()].filter((e) => !e.data.trashedAt && dueSoon(e)).sort((a, b) => (expiryOf(a.data) ?? rotateDue(a.data) ?? 0) - (expiryOf(b.data) ?? rotateDue(b.data) ?? 0));
  if (!list.length) return null;
  return <section className="card"><h2>{t("Scadenze", "Due")} <span className="n">{list.length}</span></h2><p className="muted small">{t("Carte e documenti che scadono entro due mesi, password da cambiare secondo i promemoria che hai messo.", "Cards and documents expiring within two months, passwords due for a change by your reminders.")}</p>
    <ul className="items items--flat">{list.slice(0, 50).map((e) => { const x = expiryOf(e.data), r = rotateDue(e.data); return <Row key={e.id} e={e} go={go} sub={x ? (x < Date.now() ? t(`Scaduta il ${date(x)}`, `Expired ${date(x)}`) : t(`Scade il ${date(x)}`, `Expires ${date(x)}`)) : t(`Password da cambiare entro il ${date(r!)}`, `Change password by ${date(r!)}`)} />; })}</ul>
    <div className="row"><Btn sm onClick={() => { setFilter({ k: "due" }); go("items"); }}>{t("Mostrale nell'elenco", "Show them in the list")}</Btn></div>
  </section>;
}
export const SettingsOtpRow = ({ open }: { open: () => void }) => <div className="set"><div><b>{t("Codici 2FA", "2FA codes")}</b><p className="muted small">{t("Porta qui tutti i codici di Google Authenticator, o i QR dei siti, senza ricopiarli.", "Bring all your Google Authenticator codes, or site QR codes, here without retyping them.")}</p></div><Btn sm icon="qr" onClick={open}>{t("Leggi i QR", "Read QR codes")}</Btn></div>;
