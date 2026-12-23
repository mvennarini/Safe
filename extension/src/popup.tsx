// Il pannello dell'estensione: collegare il server, accedere, sbloccare, e poi le voci del sito aperto, la ricerca, la copia e
// il generatore. Non tiene segreti: chiede tutto al motore (host.ts) e mostra.
import { StrictMode, useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { apriFinestra } from "./finestra.ts";
import { api, ask, type Contesto, type Riga, type Stato } from "./msg.ts";
import { crea, leggi, possibile } from "./impronta.ts";
import { applica, nascosti, siPuo } from "./suggerimenti.ts";
import "./popup.css";

const IT = /^it\b/i.test(navigator.language), t = (it: string, en: string) => (IT ? it : en);
document.documentElement.lang = IT ? "it" : "en";

const ICON = {
  plus: "M12 5v14M5 12h14", key: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm2.6 15.5H9.4l1.25-5.06A2.8 2.8 0 0 1 12 7.2a2.8 2.8 0 0 1 1.35 5.24z",
  lock: "M7 10V7.5a5 5 0 0 1 10 0V10M5.5 10h13v10h-13z", user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-7 8.5c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5",
  pass: "M4 12h.01M8 12h.01M12 12h.01M16 12h.01M20 12h.01M3 7.5h18v9H3z", code: "M12 6v6l4 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z",
  fill: "M5 12h11M12 7l5 5-5 5M19 5v14", open: "M14 4h6v6M20 4l-9 9M18 14v5H5V6h5", gen: "M12 3.5 13.8 9l5.7 2-5.7 2L12 18.5 10.2 13 4.5 11l5.7-2z",
  copy: "M8.5 8.5h11v11h-11zM15.5 8.5v-4h-11v11h4", refresh: "M20 11a8 8 0 1 0-2.3 5.7M20 5v6h-6", out: "M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10", finger: "M12 11v3.5a9 9 0 0 1-1.2 4.5M8.5 17.5a7 7 0 0 0 .5-3V11a3 3 0 0 1 6 0v3a14 14 0 0 1-.7 4.5M5.5 14.5a12 12 0 0 0 .5-3.5 6 6 0 0 1 9.6-4.8M18 11v2.5a16 16 0 0 1-.4 3.5", search: "m20 20-4.2-4.2M17 11a6 6 0 1 1-12 0 6 6 0 0 1 12 0z",
};
const Ic = ({ d, s = 18 }: { d: string; s?: number }) => <svg viewBox="0 0 24 24" width={s} height={s} fill={d === ICON.key ? "currentColor" : "none"} stroke={d === ICON.key ? "none" : "currentColor"} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;

function useRun() {
  const [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const run = useCallback(async (f: () => Promise<unknown>) => { setBusy(true); setErr(""); try { await f(); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); } }, []);
  return { busy, err, setErr, run };
}
const Field = (p: React.InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string }) => { const { label, hint, ...rest } = p; return <label className="field"><span>{label}</span><input spellCheck={false} autoCapitalize="off" autoCorrect="off" {...rest} />{hint ? <small>{hint}</small> : null}</label>; };
const Err = ({ m }: { m: string }) => (m ? <p className="err" role="alert">{m}</p> : null);

function App() {
  const [s, setS] = useState<Stato | null>(null), [boot, setBoot] = useState("");
  const load = useCallback(() => ask<Stato>("stato").then(setS).catch((e) => setBoot(String(e.message ?? e))), []);
  useEffect(() => { void load(); }, [load]);
  if (!s) return <div className="pane center">{boot ? <Err m={boot} /> : <Logo />}</div>;
  if (s.phase === "server") return <Connect done={setS} />;
  if (s.phase === "setup" || s.phase === "register") return <div className="pane"><Logo /><p className="muted">{t("Questo server non ha ancora un account. Crealo prima nella web app, poi torna qui.", "This server has no account yet. Create it in the web app first, then come back here.")}</p><a className="btn btn--p" href={s.server!} target="_blank" rel="noreferrer">{t("Apri la web app", "Open the web app")}</a><Disconnect /></div>;
  if (s.phase === "login") return <Login s={s} done={setS} />;
  if (s.phase === "locked" || s.phase === "boot") return <Unlock s={s} done={setS} />;
  return <Open s={s} done={setS} />;
}
const Logo = () => <div className="logo"><Ic d={ICON.key} s={26} /><b>Safe</b></div>;

function Connect({ done }: { done: (s: Stato) => void }) {
  const [v, setV] = useState(""), { busy, err, run } = useRun();
  return <form className="pane" onSubmit={(e) => { e.preventDefault(); void run(async () => done(await ask<Stato>("collega", { server: v }))); }}>
    <Logo /><h1>{t("Collega il tuo Safe", "Connect your Safe")}</h1>
    <p className="muted">{t("L'estensione parla solo con il tuo server Safe. Scrivi il suo indirizzo, lo stesso che apri nel browser.", "The extension only talks to your own Safe server. Enter its address, the same one you open in the browser.")}</p>
    <Field label={t("Indirizzo del server", "Server address")} value={v} onChange={(e) => setV(e.target.value)} placeholder="https://safe.example.com" inputMode="url" autoFocus required />
    <Err m={err} /><button className="btn btn--p" disabled={busy}>{busy ? t("Controllo…", "Checking…") : t("Collega", "Connect")}</button>
  </form>;
}
function Disconnect() { const { run } = useRun(); return <button type="button" className="link" onClick={() => void run(async () => { await ask("scollega").catch(() => {}); location.reload(); })}>{t("Scollega da questo server", "Disconnect from this server")}</button>; }

function Login({ s, done }: { s: Stato; done: (s: Stato) => void }) {
  const [email, setEmail] = useState(s.email ?? ""), [pw, setPw] = useState(""), [key, setKey] = useState(""), [token, setToken] = useState(""), [code, setCode] = useState(""), { busy, err, run } = useRun();
  if (token) return <form className="pane" onSubmit={(e) => { e.preventDefault(); void run(async () => done(await ask<Stato>("codice", { token, code: code.replace(/\s/g, "") }))); }}>
    <Logo /><h1>{t("Il tuo codice", "Your code")}</h1><p className="muted">{t("Quello dell'app di autenticazione, o un codice di riserva.", "The one from your authenticator app, or a backup code.")}</p>
    <Field label={t("Codice", "Code")} value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" autoFocus required />
    <Err m={err} /><button className="btn btn--p" disabled={busy}>{busy ? t("Verifico…", "Checking…") : t("Entra", "Sign in")}</button>
  </form>;
  return <form className="pane" onSubmit={(e) => { e.preventDefault(); void run(async () => setToken((await ask<{ token: string }>("accedi", { email, password: pw, key })).token)); }}>
    <Logo /><h1>{t("Accedi", "Sign in")}</h1><p className="muted small">{s.server}</p>
    <Field label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" required autoFocus={!email} />
    <Field label={t("Password principale", "Master password")} type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" required autoFocus={!!email} />
    <Field label={t("Chiave segreta", "Secret key")} value={key} onChange={(e) => setKey(e.target.value)} placeholder="A3-…" hint={t("Sta nel foglio di recupero. Oppure incolla il link di Impostazioni > Aggiungi dispositivo.", "It is on your recovery sheet. Or paste the link from Settings > Add device.")} autoComplete="off" />
    <Err m={err} /><button className="btn btn--p" disabled={busy}>{busy ? t("Controllo…", "Checking…") : t("Continua", "Continue")}</button><Disconnect />
  </form>;
}

/** La richiesta dell'impronta sta in una finestra sua: quella dell'estensione si chiude appena perde il primo piano. */
const bioWindow = (what: "apri" | "attiva") => { const url = api.runtime.getURL(`popup.html?impronta=${what}`); void Promise.resolve(api.windows.create({ url, type: "popup", width: 420, height: 460, focused: true })).catch(() => api.tabs.create({ url })).then(() => window.close()); };
function useBio() { const [b, set] = useState<{ can: boolean; id: string | null; ready?: boolean }>({ can: false, id: null }); const load = useCallback(() => void Promise.all([possibile(), ask<string | null>("impronta")]).then(([can, id]) => set({ can, id, ready: true })).catch(() => set({ can: false, id: null, ready: true })), []); useEffect(load, [load]); return { ...b, load }; }
const annullata = (e: unknown) => e instanceof DOMException && (e.name === "NotAllowedError" || e.name === "AbortError");
const NO = () => new Error(t("Questo dispositivo non può aprire Safe con l'impronta. Usa la password.", "This device cannot open Safe with your fingerprint. Use your password."));

function Impronta({ what }: { what: "apri" | "attiva" }) {
  const [pw, setPw] = useState(""), [ok, setOk] = useState(false), { busy, err, run } = useRun(), first = useRef(false);
  const end = () => { setOk(true); setTimeout(() => window.close(), 900); };
  const quiet = (f: () => Promise<void>) => run(async () => { try { await f(); } catch (e) { if (!annullata(e)) throw e; } });
  const apri = useCallback(() => quiet(async () => { const id = await ask<string | null>("impronta"); if (!id) throw NO(); const prf = await leggi(id); if (!prf) throw NO(); await ask("impronta-apri", { prf }); end(); }), []); // eslint-disable-line react-hooks/exhaustive-deps
  const attiva = () => quiet(async () => { await ask("impronta-prova", { password: pw }); const s = await ask<Stato>("stato"), k = await crea(s.email ?? "Safe"); if (!k.prf) throw NO(); await ask("impronta-salva", { password: pw, id: k.id, prf: k.prf }); end(); });
  useEffect(() => { if (what === "apri" && !first.current) { first.current = true; void apri(); } }, [what, apri]);
  if (ok) return <div className="pane center"><Logo /><p className="muted" role="status">{what === "apri" ? t("Aperta.", "Open.") : t("Impronta attiva.", "Fingerprint on.")}</p></div>;
  if (what === "apri") return <div className="pane"><Logo /><h1>{t("Apri con l'impronta", "Open with your fingerprint")}</h1><p className="muted">{t("Conferma nella finestra del sistema.", "Confirm in the system window.")}</p><Err m={err} /><button type="button" className="btn btn--p" disabled={busy} onClick={() => void apri()}><Ic d={ICON.finger} />{busy ? t("Aspetto l'impronta…", "Waiting for your fingerprint…") : t("Riprova", "Try again")}</button></div>;
  return <form className="pane" onSubmit={(e) => { e.preventDefault(); void attiva(); }}><Logo /><h1>{t("Attiva l'impronta", "Turn on fingerprint")}</h1><p className="muted">{t("Da ora riapri l'estensione su questo computer con l'impronta. La password principale resta valida e ogni tanto serve ancora: non dimenticarla.", "From now on you reopen the extension on this computer with your fingerprint. Your master password still works and is still needed at times: do not forget it.")}</p>
    <Field label={t("Password principale", "Master password")} type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" autoFocus required /><Err m={err} /><button className="btn btn--p" disabled={busy}><Ic d={ICON.finger} />{busy ? t("Aspetto l'impronta…", "Waiting for your fingerprint…") : t("Attiva", "Turn on")}</button></form>;
}

function Suggerimenti() {
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => { if (siPuo()) void nascosti().then(setOn); }, []);
  if (on === null) return null;
  return <label className="once"><input type="checkbox" checked={on} onChange={(e) => { const x = e.target.checked; setOn(x); void applica(x).catch(() => setOn(!x)); }} /><span>{t("Nascondi le passkey del browser nei campi", "Hide the browser's passkeys in fields")}<small>{t("Vale dalla prossima pagina che apri. I pulsanti per accedere con una passkey restano.", "Applies from the next page you open. Buttons to sign in with a passkey still work.")}</small></span></label>;
}

/** `job`: siamo nella finestrella aperta da una pagina. Li' l'impronta si legge sul posto e si sceglie se richiudere subito dopo. */
function Unlock({ s, done, job }: { s: Stato; done: (s: Stato) => void; job?: Contesto }) {
  const [pw, setPw] = useState(""), [once, setOnce] = useState(job?.subito ?? false), { busy, err, run } = useRun(), bio = useBio(), extra = job ? { finestra: true, once } : {};
  const [auto, setAuto] = useState(!!job?.impronta), [next, setNext] = useState(false), asked = useRef(false), ok = useRef(false);
  const finger = () => { if (!job) return bioWindow("apri"); return run(async () => { try { const prf = await leggi(bio.id!); if (!prf) throw NO(); const st = await ask<Stato>("impronta-apri", { prf, ...extra }); ok.current = true; done(st); } catch (e) { if (!annullata(e)) throw e; } }); };
  // annullata o non riuscita: si torna alla password, nella finestra di misura normale
  const plain = () => { setAuto(false); void Promise.resolve(api.windows.getCurrent()).then((w: any) => api.windows.update(w.id, { height: 640 })).catch(() => {}); };
  useEffect(() => { if (!auto || asked.current || !bio.ready) return; asked.current = true; if (!bio.id || !bio.can) return plain(); const go = () => void Promise.resolve(finger()).then(() => { if (!ok.current) plain(); }); if (document.hasFocus()) go(); else { const k = setTimeout(on, 800); function on() { clearTimeout(k); removeEventListener("focus", on); go(); } addEventListener("focus", on); } }); // eslint-disable-line react-hooks/exhaustive-deps
  const enter = () => run(async () => {
    const st = await ask<Stato>("sblocca", { password: pw, ...extra });
    // attivarla qui non chiede altre password. Se non riesce o si annulla, Safe e' comunque aperta e si va avanti
    if (next) try { const k = await crea(s.email ?? "Safe"); if (k.prf) await ask("impronta-salva", { password: pw, id: k.id, prf: k.prf }); } catch { /* resta la password */ }
    done(st);
  });
  if (auto) return <div className="pane center"><Ic d={ICON.finger} /><h1>{t("Conferma con l'impronta", "Confirm with your fingerprint")}</h1><button type="button" className="link" onClick={plain}>{t("Usa la password", "Use your password")}</button></div>;
  return <form className="pane" onSubmit={(e) => { e.preventDefault(); void enter(); }}>
    <Logo /><h1>{t("Safe è bloccata", "Safe is locked")}</h1><p className="muted small">{job?.site ? `${job.what === "nuova" ? t("Per salvare la voce di", "To save the item for") : t("Per riempire", "To fill")} ${job.site}` : `${s.email} · ${s.server}`}</p>
    <Field label={t("Password principale", "Master password")} type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" autoFocus required />
    {job ? <label className="once"><input type="checkbox" checked={once} onChange={(e) => setOnce(e.target.checked)} /><span>{t("Ribloccala appena ho finito", "Lock it again as soon as I am done")}<small>{t("Dopo aver riempito o salvato, o comunque dopo 3 minuti.", "After filling or saving, or after 3 minutes anyway.")}</small></span></label> : null}
    {job && bio.can && !bio.id ? <label className="once"><input type="checkbox" checked={next} onChange={(e) => setNext(e.target.checked)} /><span>{t("La prossima volta usa l'impronta", "Use my fingerprint next time")}<small>{t("La sblocchi dal campo del sito con il dito, senza scrivere la password.", "Unlock from the site's field with your finger, without typing the password.")}</small></span></label> : null}
    <Err m={err} /><button className="btn btn--p" disabled={busy}>{busy ? t("Apro…", "Opening…") : t("Sblocca", "Unlock")}</button>{bio.can && bio.id ? <button type="button" className="btn" disabled={busy} onClick={finger}><Ic d={ICON.finger} />{t("Usa l'impronta", "Use fingerprint")}</button> : null}{job ? null : <Disconnect />}
  </form>;
}

/** La finestrella aperta dal pulsante in un campo: sblocca, poi riempie (se la voce e' una sola), riapre il menu, o passa alla scheda. */
function Finestra({ id }: { id: string }) {
  const [s, setS] = useState<Stato | null>(null), [job, setJob] = useState<Contesto | null>(null), { err, run } = useRun(), going = useRef(false);
  const next = useCallback(async (j: Contesto) => {
    if (going.current) return; going.current = true;
    if (j.what === "nuova") return location.replace(api.runtime.getURL(`scheda.html?finestra=${id}`));
    const send = (m: Record<string, unknown>) => Promise.race([Promise.resolve(api.tabs.sendMessage(j.tab, { to: "page", ...m }, { frameId: j.frame ?? 0 })).catch(() => false), new Promise((r) => setTimeout(r, 1500))]);
    const { rows } = await ask<{ rows: Riga[] }>("voci", { url: j.url });
    if (rows.length === 1 && !j.nuova) await send({ op: "riempi", id: rows[0]!.id }); else await send({ op: "menu" });
    window.close();
  }, [id]);
  useEffect(() => { void run(async () => { const j = await ask<Contesto>("contesto", { id }), st = await ask<Stato>("stato"); setJob(j); setS(st); if (st.phase === "open") await next(j); }); }, [id, run, next]);
  if (err) return <div className="pane"><Logo /><Err m={err} /></div>;
  if (!s || !job || s.phase === "open") return <div className="pane center"><Logo /></div>;
  if (s.phase === "locked") return <Unlock s={s} job={job} done={(x) => { setS(x); void run(() => next(job)); }} />;
  return <App />;
}

async function activeTab(): Promise<{ id?: number; url?: string }> { const [tab] = await api.tabs.query({ active: true, currentWindow: true }); return { id: tab?.id, url: tab?.url }; }
async function copy(v: string) { await navigator.clipboard.writeText(v); }

function Open({ s, done }: { s: Stato; done: (s: Stato) => void }) {
  const [q, setQ] = useState(""), [rows, setRows] = useState<Riga[] | null>(null), [tab, setTab] = useState<{ id?: number; url?: string }>({}), [flash, setFlash] = useState(""), [gen, setGen] = useState(""), [other, setOther] = useState<Riga | null>(null), { err, setErr, run } = useRun(), timer = useRef(0), bio = useBio();
  const web = /^https?:/.test(tab.url ?? "");
  useEffect(() => { void activeTab().then(setTab); }, []);
  useEffect(() => { const h = setTimeout(() => void ask<{ locked: boolean; rows: Riga[] }>("voci", { url: tab.url, q }).then((r) => { if (r.locked) void ask<Stato>("stato").then(done); else setRows(r.rows); }).catch((e) => setErr(e.message)), q ? 120 : 0); return () => clearTimeout(h); }, [q, tab.url, done, setErr]);
  const say = (m: string) => { setFlash(m); clearTimeout(timer.current); timer.current = window.setTimeout(() => setFlash(""), 1600); };
  const take = (id: string, field: "username" | "password" | "totp", what: string) => void run(async () => { await copy(await ask<string>("valore", { id, field })); say(what); });
  const here = (() => { try { return new URL(tab.url ?? "").host; } catch { return ""; } })();
  /** Voce del sito: alla pagina va solo l'id, la password la chiede il riquadro giusto. Voce di un altro sito: prima si avvisa. */
  const fill = (r: Riga, anyway = false) => void run(async () => {
    if (!r.match && !anyway) { setOther(r); return; }
    setOther(null);
    const late = new Promise<false>((ok) => setTimeout(() => ok(false), 2500));
    const send = async () => {
      if (r.match) return api.tabs.sendMessage(tab.id, { to: "page", op: "riempi", id: r.id });
      const c = await ask<{ username: string; password: string }>("riempi", { id: r.id });
      return api.tabs.sendMessage(tab.id, { to: "page", op: "riempi", origin: new URL(tab.url!).origin, ...c }, { frameId: 0 });
    };
    const ok = await Promise.race([send().catch(() => false), late]);
    if (ok) window.close(); else setErr(t("In questa pagina non trovo un modulo di accesso.", "No sign-in form found on this page."));
  });
  return <div className="pane pane--open">
    <header className="top"><Logo /><div className="top__acts">
      <button type="button" className="icon" title={t("Nuova voce", "New item")} aria-label={t("Nuova voce", "New item")} onClick={() => void run(async () => { const id = await ask<string>("finestra", { what: "nuova", url: tab.url, perTab: tab.id }); await apriFinestra(id); window.close(); })}><Ic d={ICON.plus} /></button>
      <button type="button" className="icon" title={t("Apri Safe", "Open Safe")} aria-label={t("Apri Safe", "Open Safe")} onClick={() => void api.tabs.create({ url: s.server })}><Ic d={ICON.open} /></button>
      <button type="button" className="icon" title={t("Blocca", "Lock")} aria-label={t("Blocca", "Lock")} onClick={() => void ask<Stato>("blocca").then(done)}><Ic d={ICON.lock} /></button>
    </div></header>
    <label className="search"><Ic d={ICON.search} s={16} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Cerca in Safe", "Search Safe")} autoFocus aria-label={t("Cerca", "Search")} /></label>
    <p className="label">{q ? t("Risultati", "Results") : t("Per questo sito", "For this site")}</p>
    {other ? <div className="warn" role="alertdialog" aria-label={t("Sito diverso", "Different site")}>
      <b>{t("Questa voce non è di questo sito", "This item is not for this site")}</b>
      <p>{other.site ? t(`"${other.title}" è per ${other.site}, la pagina aperta è ${here}.`, `"${other.title}" is for ${other.site}, the open page is ${here}.`) : t(`"${other.title}" non ha un sito, la pagina aperta è ${here}.`, `"${other.title}" has no site, the open page is ${here}.`)}{/^http:/.test(tab.url ?? "") ? t(" La pagina non è cifrata (http).", " The page is not encrypted (http).") : ""} {t("Se non sei sicuro, potrebbe essere una truffa.", "If you are not sure, it could be a scam.")}</p>
      <div className="warn__acts"><button type="button" className="btn btn--p" autoFocus onClick={() => setOther(null)}>{t("Annulla", "Cancel")}</button><button type="button" className="btn" onClick={() => fill(other, true)}>{t("Riempi lo stesso", "Fill anyway")}</button></div>
    </div> : null}
    {rows === null ? null : rows.length ? <ul className="rows">{rows.map((r) => <li key={r.id} className="item">
      <div className="item__t"><b>{r.title}</b><small>{r.username || r.site}</small></div>
      <div className="item__acts">
        {web ? <button type="button" className="icon icon--p" title={t("Riempi", "Fill")} aria-label={t(`Riempi con ${r.title}`, `Fill with ${r.title}`)} onClick={() => fill(r)}><Ic d={ICON.fill} /></button> : null}
        {r.username ? <button type="button" className="icon" title={t("Copia il nome utente", "Copy username")} aria-label={t("Copia il nome utente", "Copy username")} onClick={() => take(r.id, "username", t("Nome utente copiato", "Username copied"))}><Ic d={ICON.user} /></button> : null}
        <button type="button" className="icon" title={t("Copia la password", "Copy password")} aria-label={t("Copia la password", "Copy password")} onClick={() => take(r.id, "password", t("Password copiata", "Password copied"))}><Ic d={ICON.pass} /></button>
        {r.totp ? <button type="button" className="icon" title={t("Copia il codice 2FA", "Copy 2FA code")} aria-label={t("Copia il codice 2FA", "Copy 2FA code")} onClick={() => take(r.id, "totp", t("Codice copiato", "Code copied"))}><Ic d={ICON.code} /></button> : null}
      </div></li>)}</ul>
      : <p className="muted small empty">{q ? t("Nessuna voce trovata.", "No items found.") : t("Nessuna voce per questo sito. Cerca qui sopra, oppure accedi: Safe ti propone di salvarla.", "No items for this site. Search above, or sign in: Safe will offer to save it.")}</p>}
    <div className="gen">
      {gen ? <><code className="gen__v">{gen}</code><button type="button" className="icon" aria-label={t("Un'altra", "Another")} title={t("Un'altra", "Another")} onClick={() => void ask<string>("genera").then(setGen)}><Ic d={ICON.refresh} /></button><button type="button" className="icon" aria-label={t("Copia", "Copy")} title={t("Copia", "Copy")} onClick={() => void copy(gen).then(() => say(t("Password copiata", "Password copied")))}><Ic d={ICON.copy} /></button></>
        : <button type="button" className="btn" onClick={() => void ask<string>("genera").then(setGen)}><Ic d={ICON.gen} s={16} />{t("Genera una password", "Generate a password")}</button>}
    </div>
    <Suggerimenti />
    {bio.can ? <button type="button" className="link" onClick={() => (bio.id ? void run(async () => { await ask("impronta-togli"); bio.load(); say(t("Impronta tolta", "Fingerprint off")); }) : bioWindow("attiva"))}>{bio.id ? t("Togli l'impronta", "Turn off fingerprint") : t("Apri con l'impronta la prossima volta", "Open with your fingerprint next time")}</button> : null}
    <Err m={err} />
    <p className={`flash${flash ? " is-on" : ""}`} role="status">{flash}</p>
  </div>;
}

const query = new URLSearchParams(location.search), bioPage = query.get("impronta"), winPage = query.get("finestra");
createRoot(document.getElementById("root")!).render(<StrictMode>{bioPage === "apri" || bioPage === "attiva" ? <Impronta what={bioPage} /> : winPage ? <Finestra id={winPage} /> : <App />}</StrictMode>);
