import { LOCAL } from "./app.ts";
import { Component, StrictMode, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Home } from "./home.tsx";
import { setFilter } from "./library.tsx";
import { Cipher } from "./cifra.tsx";
import { Generator } from "./generator.tsx";
import { Palette, TopSearch } from "./palette.tsx";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import "./fonts.css";
import "./style.css";
import * as safe from "./engine.ts";
import { t } from "./i18n.ts";
import { scriptUrl } from "./trust.ts";
import type { Offer } from "./types.ts";
import { Gate } from "./gate.tsx";
import { Items, newWith } from "./items.tsx";
import { Library } from "./library.tsx";
import { cipher } from "./cipher.ts";
import { touch } from "./ritmo.ts";
import { Admin, ConfirmHost, openSettings, Settings, Shared } from "./pages.tsx";
import { Health } from "./health.tsx";

// iOS, app sulla schermata Home a schermo intero: la finestra dichiarata e' piu' bassa dello schermo (resta una fascia vuota in
// fondo e la barra di navigazione sale). Da app installata la finestra e' sempre lo schermo intero: se ne usa l'altezza vera.
if (matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone) {
  const fit = () => { const a = screen.width, b = screen.height, port = matchMedia("(orientation: portrait)").matches, h = port ? Math.max(a, b) : Math.min(a, b);
    document.documentElement.style.setProperty("--app-h", `${Math.max(h, innerHeight)}px`); document.documentElement.classList.add("is-app"); };
  fit(); addEventListener("resize", fit); addEventListener("orientationchange", () => setTimeout(fit, 300));
}
import { Ambient, Btn, Icon, IconBtn, Notice, TipHost, Toasts, useAction, useSafe, Wordmark, type IconName } from "./ui.tsx";
import { NoticeBanner, wireNotices } from "./notices.tsx";
import { Comodo } from "./comodo.tsx";
import { onOffer, takeOffer, wireAutofill } from "./autofill.ts";
import { DOWNLOAD, later, useUpdate, watchUpdates } from "./update.ts";

type Page = "home" | "items" | "gen" | "cifra" | "health" | "people" | "settings" | "admin";
function App() {
  const s = useSafe(), open = s.phase === "open", [opening, setOpening] = useState(false), was = useRef(false);
  // la porta resta montata il tempo di aprirsi, sopra l'app che sta gia' comparendo
  useLayoutEffect(() => { if (open && !was.current) { setOpening(true); const h = setTimeout(() => setOpening(false), 1750); was.current = true; return () => clearTimeout(h); } if (!open) { was.current = false; setOpening(false); } }, [open]);
  useEffect(() => { if (touch()) return; /* la luce segue il puntatore: col dito non serve */ let x = innerWidth / 2, y = innerHeight / 3, tx = x, ty = y, raf = 0; const spot = () => document.querySelector<HTMLElement>(".amb__spot")?.style, tick = () => { x += (tx - x) * .08; y += (ty - y) * .08; const r = spot(); if (r) r.transform = `translate3d(${x}px, ${y}px, 0)`; raf = Math.abs(tx - x) + Math.abs(ty - y) > .5 ? requestAnimationFrame(tick) : 0; }; const mv = (e: PointerEvent) => { tx = e.clientX; ty = e.clientY; spot()?.setProperty("--so", "1"); if (!raf) raf = requestAnimationFrame(tick); }; addEventListener("pointermove", mv, { passive: true }); return () => { removeEventListener("pointermove", mv); cancelAnimationFrame(raf); }; }, []);
  // bloccando la porta compare sopra l'app (sfocata), si chiude e poi resta: e' la stessa dello sblocco
  const [closing, setClosing] = useState(false);
  useEffect(() => { safe.onLock(() => new Promise<void>((res) => { document.documentElement.classList.add("is-locking"); setClosing(true); const t = setTimeout(res, 3000); addEventListener("porta-chiusa", () => { clearTimeout(t); res(); }, { once: true }); })); return () => safe.onLock(null); }, []);
  useEffect(() => { if (!open) { setClosing(false); document.documentElement.classList.remove("is-locking"); } }, [open]);
  return <><Ambient />{open && s.me ? <Shell entering={opening} closing={closing} /> : null}{!open || opening || closing || !was.current ? <Gate opening={open && !closing} closing={closing} /> : null}<ConfirmHost /><Toasts /></>;
}
/** Al tocco la pagina cambia subito: niente entrate (durano fino a un secondo) e niente fotografia delle due pagine, che oltre a
 *  costare lasciava scoperto per un attimo cio' che scorre dietro la barra in basso (23/12/2026, su iPhone). */
const ENTRY = new Set(["fade-up", "rise", "rise-in"]);
function Shell({ entering, closing }: { entering: boolean; closing: boolean }) {
  const s = useSafe(), [page, setPage] = useState<Page>("home"), nav = useRef<HTMLElement>(null), bar = useRef<HTMLSpanElement>(null), work = useRef<HTMLElement>(null);
  const items: { id: Page; icon: IconName; l: string; s?: string }[] = [{ id: "home", icon: "dial", l: "Home" }, { id: "items", icon: "vault", l: t("Password", "Passwords") }, ...(LOCAL ? [] : [{ id: "people" as const, icon: "people" as const, l: t("Condivisi", "Shared") }]), { id: "gen", icon: "gen", l: t("Generatore", "Generator"), s: t("Genera", "Generate") }, { id: "cifra", icon: "seal", l: t("Cifra", "Encrypt") }, { id: "health", icon: "health", l: t("Salute", "Health") }, { id: "settings", icon: "settings", l: t("Impostazioni", "Settings"), s: t("Opzioni", "Settings") }, ...(s.me!.role === "admin" && !LOCAL ? [{ id: "admin" as const, icon: "admin" as const, l: t("Amministrazione", "Administration"), s: "Admin" }] : [])];
  const go = (p: Page) => { if (p === page) return; const set = () => { flushSync(() => setPage(p)); work.current?.scrollTo(0, 0); }; if (matchMedia("(max-width: 860px), (pointer: coarse)").matches) { set(); work.current?.getAnimations({ subtree: true }).forEach((a) => { if (ENTRY.has((a as CSSAnimation).animationName)) a.finish(); }); } else if (document.startViewTransition) document.startViewTransition(set).ready.catch(() => {}); /* un altro cambio pagina interrompe l'animazione: non e' un errore */ else set(); };
  useLayoutEffect(() => { const place = () => { const on = [...nav.current?.querySelectorAll<HTMLElement>('[aria-current="page"], [data-near]') ?? []].filter((x) => x.offsetWidth).at(-1), b = bar.current; if (!on || !b) return; b.style.transform = `translate3d(${on.offsetLeft}px, ${on.offsetTop}px, 0)`; b.style.width = `${on.offsetWidth}px`; b.style.height = `${on.offsetHeight}px`; b.style.opacity = "1"; }; place(); const o = new ResizeObserver(place); o.observe(nav.current!); return () => o.disconnect(); }, [page, s.me!.role]);
  // una password da salvare proposta dal sistema (riempimento automatico di Android): voce nuova gia' compilata
  useEffect(() => { const take = () => { const o = takeOffer(); if (!o) return; newWith({ title: o.app || (o.site ?? "").replace(/^http:\/\//, ""), username: o.username, password: o.password, passwordAt: o.password ? Date.now() : undefined, urls: o.site ? [/^http:/.test(o.site) ? o.site : `https://${o.site}`] : o.pkg ? [`androidapp://${o.pkg}`] : [] }); setFilter({ k: "all" }); go("items"); }; take(); return onOffer(take); }); // eslint-disable-line react-hooks/exhaustive-deps
  // da una voce che apre un file cifrato si arriva alla pagina Cifra
  useEffect(() => { const f = () => go("cifra"); addEventListener("safe-cifra", f); return () => removeEventListener("safe-cifra", f); });
  // il nome compare in un'etichetta e si decifra (cipher.ts); sul telefono le etichette non ci sono
  const tip = (e: React.SyntheticEvent<HTMLElement>) => { const el = e.currentTarget.querySelector<HTMLElement>(".rail__tip"); if (el && getComputedStyle(el).position === "absolute") cipher(el, { dur: 360 }); };
  const P = { items: Items, people: Shared, settings: Settings, admin: Admin };
  const Cur = page === "health" || page === "home" || page === "gen" || page === "cifra" ? null : P[page];
  return (
    <div className={`shell${entering ? " is-entering" : ""}`} inert={closing}>
      <aside className="rail"><span className="rail__logo"><Wordmark size={2.5} /></span>
        <nav className="rail__nav" ref={nav} aria-label="Safe"><span className="rail__bar" ref={bar} aria-hidden="true" />{items.map((i) => <button key={i.id} type="button" className="rail__item" data-page={i.id} data-near={page === "cifra" && i.id === "gen" ? "" : undefined} aria-label={i.l} aria-current={page === i.id ? "page" : undefined} onClick={() => { if (i.id === "items") setFilter({ k: "all" }); go(i.id); }} onPointerEnter={tip} onFocus={tip}><Icon name={i.icon} /><span className="full rail__tip" aria-hidden="true">{i.l}</span><span className="brief" aria-hidden="true">{i.s ?? i.l}</span></button>)}</nav>
        <div className="rail__lib"><Library pick={() => go("items")} /></div>
        {s.update ? <button type="button" className="rail__update" onClick={() => { void navigator.serviceWorker.getRegistration().then((r) => r?.waiting?.postMessage("aggiorna")); }}><Icon name="refresh" size={16} /><span>{t("Nuova versione: aggiorna", "New version: update")}</span></button> : null}
        <div className="rail__me"><Link /><span className="rail__email">{s.me!.name}</span><IconBtn icon="lock" label={t("Blocca", "Lock")} className="rail__out" onClick={safe.lock} /></div></aside>
      <main className={`work${page === "items" ? " work--fixed" : page === "home" ? " work--home" : ""}`} ref={work}>
        <TopSearch go={go} page={page} />
        {s.empty && s.link === "login" ? <div className="notice notice--info"><Icon name="warn" size={18} /><div>{t("Il server risponde ma è vuoto. Le tue voci sono ancora su questo dispositivo: puoi ricaricarle da qui.", "The server answers but it is empty. Your items are still on this device: you can load them back from here.")}</div><Btn sm onClick={() => { openSettings("data"); go("settings"); }}>{t("Ricostruisci", "Rebuild")}</Btn></div> : s.link === "login" ? <div className="notice notice--info"><Icon name="warn" size={18} /><div>{t("La sessione è finita: puoi leggere e modificare, ma per sincronizzare devi accedere di nuovo.", "Your session has ended: you can read and edit, but you need to sign in again to sync.")}</div><Btn sm onClick={safe.signInAgain}>{t("Accedi", "Sign in")}</Btn></div> : null}
        {s.alerts.map((a) => <Notice key={a}>{a}</Notice>)}
        {s.rebuild ? <div className={`notice${s.rebuild.error ? "" : " notice--info"}`} role="status"><Icon name={s.rebuild.error ? "warn" : "up"} size={18} /><div>{s.rebuild.error ? t(`La ricostruzione si è fermata: ${s.rebuild.error} Riprova da sola alla prossima sincronizzazione.`, `The rebuild has stopped: ${s.rebuild.error} It will retry at the next sync.`) : t(`Sto ricostruendo il server: ${s.rebuild.left === 1 ? "manca una cosa" : `mancano ${s.rebuild.left} cose`} tra voci e allegati. Tieni Safe aperta; se la chiudi riprende da qui.`, `Rebuilding the server: ${s.rebuild.left} ${s.rebuild.left === 1 ? "thing" : "things"} left, items and attachments. Keep Safe open; if you close it, it resumes from here.`)}</div></div> : null}
        <UpdateNotice />
        {LOCAL ? null : <NoticeBanner devices={() => { openSettings("devices"); go("settings"); }} />}
        {s.offers.map((o) => <OfferCard key={o.id} o={o} />)}
        {s.me!.resetAt && s.profile!.seenReset !== s.me!.resetAt ? <div className="notice notice--info"><Icon name="key" size={18} /><div>{t(`La tua password è stata reimpostata da ${s.me!.resetBy}. Se non eri presente, cambiala subito.`, `Your password was reset by ${s.me!.resetBy}. If you were not there, change it now.`)}</div><Btn sm onClick={() => void safe.saveProfile({ seenReset: s.me!.resetAt! })}>{t("Ero presente", "I was there")}</Btn></div> : null}
        <Palette go={go} /><TipHost /><Comodo ready={!entering && !closing} /><div className="page" key={page}>{Cur ? <Cur /> : page === "home" ? <Home go={go} /> : page === "gen" ? <><Tools page={page} go={go} /><Generator go={go} /></> : page === "cifra" ? <><Tools page={page} go={go} /><Cipher go={go} /></> : <Health go={go} />}</div>
      </main>
    </div>
  );
}
/** Sul telefono la barra non ha posto per un'altra icona: Generatore e Cifra stanno sotto la stessa e si scelgono qui. */
const Tools = ({ page, go }: { page: Page; go: (p: Page) => void }) => <nav className="tabs tabs--phone" aria-label={t("Strumenti", "Tools")}>{([["gen", t("Generatore", "Generator")], ["cifra", t("Cifra", "Encrypt")]] as const).map(([k, l]) => <button key={k} type="button" aria-current={page === k ? "true" : undefined} onClick={() => go(k)}>{l}</button>)}</nav>;
/** Nelle app: e' uscita una versione nuova. */
function UpdateNotice() {
  const u = useUpdate(); useEffect(watchUpdates, []);
  if (!u.v || u.hidden) return null;
  return <div className={`notice notice--info notices${u.security ? " is-warn" : ""}`} role="status"><Icon name={u.security ? "warn" : "refresh"} size={18} /><div><b>{t(`È uscita Safe ${u.v}`, `Safe ${u.v} is out`)}</b><p className="muted small">{u.security ? t("Corregge problemi di sicurezza: installala appena puoi. Si mette sopra questa e le tue voci restano dove sono.", "It fixes security problems: install it as soon as you can. It goes over this one and your items stay where they are.") : t("Si installa sopra questa: le tue voci restano dove sono.", "It installs over this one: your items stay where they are.")}</p></div>
    <div className="row"><Btn sm onClick={later}>{t("Più tardi", "Later")}</Btn><a className="btn btn--primary btn--sm" href={DOWNLOAD} target="_blank" rel="noreferrer">{t("Scarica", "Download")}</a></div></div>;
}
function OfferCard({ o }: { o: Offer }) {
  const { busy, error, run } = useAction(), [no, setNo] = useState(false), me = safe.getState().me!.id;
  return <div className="notice notice--info" role="status"><Icon name={o.suspicious ? "warn" : "share"} size={18} /><div>{o.suspicious ? t(`Una cassaforte condivisa da ${o.from} non si può accettare: le firme o la chiave di chi la manda non tornano.`, `A vault shared by ${o.from} cannot be accepted: the signatures or the sender's key do not match.`) : t(`${o.from} vuole condividere con te "${o.name}".`, `${o.from} wants to share "${o.name}" with you.`)}{o.twin ? <p className="muted small">{t("Attenzione: c'è un'altra persona con lo stesso nome. Controlla l'email.", "Careful: someone else has the same name. Check the email.")}</p> : null}{error ? <p className="danger">{error}</p> : null}</div>
    <div className="row"><Btn sm disabled={busy} onClick={() => (no ? void run(() => safe.removeMember(o.id, me)) : setNo(true))}>{no ? t("Sì, rifiuta", "Yes, decline") : t("Rifiuta", "Decline")}</Btn>{o.suspicious ? null : <Btn sm kind="primary" busy={busy} onClick={() => void run(() => safe.acceptOffer(o.id))}>{t("Accetta", "Accept")}</Btn>}</div></div>;
}
declare const __VERSION__: string; // la mette vite, da package.json: e' la versione della pagina che si sta usando
function Link() {
  const s = useSafe(), off = s.link !== "online", l = s.syncing && !off ? t("Sincronizzo", "Syncing") : off ? t("Offline", "Offline") : t("Aggiornato", "Up to date");
  return <div className="link__row"><span className={`link${off ? " is-off" : ""}${s.syncing ? " is-sync" : ""}`} role="status"><i />{l}{s.pending ? `, ${t(`${s.pending} in attesa`, `${s.pending} waiting`)}` : ""}</span><span className="link__v" title={t("Versione di Safe", "Safe version")}>{__VERSION__}</span></div>;
}

// chi apre un link ricevuto (#s=...) vede solo quella pagina: niente accesso, copia locale o service worker
const sending = location.hash.startsWith("#s=");
/** Ricaricare da solo riapre la copia tenuta dal service worker. Se quella copia e' vecchia e non capisce i dati scritti da una
 *  versione nuova, si resterebbe fermi qui per sempre: prima si cerca la versione nuova e la si attiva, poi si ricarica. */
async function reloadFresh() {
  const wait = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms));
  try {
    const r = await navigator.serviceWorker?.getRegistration();
    if (r) {
      if (!r.waiting) await Promise.race([r.update(), wait(4000)]).catch(() => {});
      for (let i = 0; i < 40 && r.installing && !r.waiting; i++) await wait(250);
      if (r.waiting) { const on = new Promise<void>((ok) => navigator.serviceWorker.addEventListener("controllerchange", () => ok(), { once: true })); r.waiting.postMessage("aggiorna"); await Promise.race([on, wait(4000)]); }
    }
  } catch { /* si ricarica comunque */ }
  location.reload();
}
/** Un errore di disegno non deve lasciare la pagina bianca: si blocca e si offre di ricaricare. */
class Guard extends Component<{ children: ReactNode }, { err: boolean }> {
  state = { err: false };
  static getDerivedStateFromError() { return { err: true }; }
  componentDidCatch(e: unknown) { console.error(e); safe.lock(); }
  render() { return this.state.err ? <div className="gate gate--center"><div className="card" role="alert"><h1>{t("Qualcosa non va", "Something went wrong")}</h1><p className="muted">{t("Safe si è bloccata per sicurezza. Le tue voci sono al loro posto. Ricarica: se c'è una versione nuova, si aggiorna da sola.", "Safe locked itself for safety. Your items are where you left them. Reload: if there is a new version, it updates by itself.")}</p><button type="button" className="btn btn--primary" onClick={(e) => { e.currentTarget.disabled = true; void reloadFresh(); }}>{t("Ricarica", "Reload")}</button></div></div> : this.props.children; }
}
// Il menu del browser (Indietro, Salva, Stampa...) qui non serve: resta solo dove e' utile, cioe' nei campi, sui link e sul testo selezionato
addEventListener("contextmenu", (e) => { if (!(e.target as Element).closest?.("input, textarea, [contenteditable], a[href]") && !getSelection()?.toString()) e.preventDefault(); });
if (sending) void import("./send.tsx").then(({ SendView }) => createRoot(document.getElementById("root")!).render(<StrictMode><SendView /></StrictMode>));
else { createRoot(document.getElementById("root")!).render(<StrictMode><Guard><App /></Guard></StrictMode>); wireNotices(); wireAutofill(); void safe.boot(); }
addEventListener("hashchange", () => { if (/^#(invito|chiave|s)=/.test(location.hash)) location.reload(); });
if (!sending && "serviceWorker" in navigator && import.meta.env.PROD) {
  const had = !!navigator.serviceWorker.controller; let once = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (had && !once) { once = true; location.reload(); } });
  void navigator.serviceWorker.register(scriptUrl("/sw.js")).then((r) => {
    const look = () => { if (r.waiting && navigator.serviceWorker.controller) safe.patch({ update: true }); };
    look();
    // versione nuova gia' pronta e Safe chiusa: si passa subito, se questa e' l'unica finestra (nelle altre si potrebbe stare scrivendo)
    // solo da bloccata: con un invito o una chiave appena letti dal link, ricaricare li perderebbe
    const idle = () => { const p = safe.getState().phase; if (p === "boot") setTimeout(idle, 100); else if (p === "locked" && navigator.serviceWorker.controller) r.waiting?.postMessage("aggiorna-se-sola"); };
    if (r.waiting) idle();
    r.addEventListener("updatefound", () => r.installing?.addEventListener("statechange", look)); setInterval(() => void r.update().catch(() => {}), 3600e3);
  }).catch((e) => console.error(e));
}
