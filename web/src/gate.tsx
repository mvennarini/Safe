// L'ingresso: primo avvio, invito, accesso, sblocco. La porta resta la stessa e si sposta da una scena all'altra.
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import * as safe from "./engine.ts";
import { Door, type Mood } from "./door.ts";
import { liveCav } from "./caveau.ts";
import { t } from "./i18n.ts";
import { APP, BIO, DEVICE, folderName, LOCAL, native, publicOrigin } from "./app.ts";
import { supported } from "./passkey.ts";
import { download, guesses, MASTER_MIN } from "./util.ts";
import { Btn, CopyBtn, Decode, DotCtx, Field, Icon, Notice, OtpInput, Qr, Strength, Title, useAction, useSafe, Wordmark } from "./ui.tsx";

/** La prima richiesta automatica, all'apertura dell'app: una volta sola per pagina. */
let autoDone = false; // e solo nei primi secondi dopo l'apertura: un caveau creato e poi bloccato aspetta il clic
export function Gate({ opening, closing = false }: { opening: boolean; closing?: boolean }) {
  const s = useSafe(), cv = useRef<HTMLCanvasElement>(null), door = useRef<Door | null>(null), [mood, setMood] = useState<Mood>("idle"), [narrow, setNarrow] = useState(innerWidth < 860);
  const now = s.phase === "locked" || s.phase === "boot" || (opening && !!s.device && mood !== "busy"), held = useRef(now);
  if (!opening) held.current = now;
  const centered = opening ? held.current : now; // aprendosi la porta non cambia posto
  useEffect(() => { const d = (door.current = new Door(cv.current!)); d.start(); const r = () => setNarrow(innerWidth < 860); addEventListener("resize", r); return () => { removeEventListener("resize", r); d.destroy(); }; }, []);
  useEffect(() => { door.current?.set(opening ? "open" : mood); }, [mood, opening]);
  useEffect(() => { if (!opening || !door.current) return; // solo sull'app, non sulla radice: cambiare una variabile sulla radice ricalcola lo stile di tutta la pagina a ogni fotogramma
    const r = (document.querySelector<HTMLElement>(".shell") ?? document.documentElement).style; door.current.onKey = (x, y, u, o) => { r.setProperty("--kx", `${x}px`); r.setProperty("--ky", `${y}px`); r.setProperty("--ku", `${u / 1000}px`); r.setProperty("--ko", `${o}`); }; return () => { if (door.current) door.current.onKey = null; for (const k of ["--kx", "--ky", "--ku", "--ko"]) r.removeProperty(k); }; }, [opening]);
  // aprendosi la porta resta dov'e': si entra nella sua serratura, non la si sposta
  // bloccando: la porta si stacca dal caveau (o si richiude dalla serratura), va al centro, gira e si ferma; poi scivola al suo posto
  useEffect(() => {
    const d = door.current; if (!closing || !d) return;
    const p = liveCav?.pose(); if (p) d.pose(p.x, p.y, p.px, p.rot); else { d.place(0, .05, 1.05, true); d.pose(innerWidth / 2, innerHeight / 2, innerHeight * .3, undefined, 1); }
    // i tempi partono dal primo fotogramma disegnato: su iPhone preparare la porta puo' richiedere qualche decimo di secondo
    const ts: number[] = []; let gone = false;
    void d.ready.then(() => { if (gone) return; ts.push(window.setTimeout(() => d.place(0, .04, innerWidth < 860 ? .8 : .95), p ? 180 : 0), window.setTimeout(() => d.set("busy"), 700), window.setTimeout(() => d.set("idle"), 1250), window.setTimeout(() => dispatchEvent(new Event("porta-chiusa")), 1500)); });
    return () => { gone = true; ts.forEach(clearTimeout); d.set("idle"); };
  }, [closing]);
  useEffect(() => { if (opening || closing) return; door.current?.place(opening || centered ? 0 : narrow ? 0 : .46, opening ? 0 : centered ? (narrow ? .42 : .36) : narrow ? .62 : 0, opening ? 1.25 : centered ? (narrow ? .6 : .72) : narrow ? .5 : 1.12); }, [centered, narrow, opening, closing]);
  /** Ogni azione lunga fa girare gli anelli; un errore scuote la porta. */
  const work = async (f: () => Promise<unknown>) => { setMood("busy"); try { await f(); } catch (e) { setMood("error"); setTimeout(() => setMood("idle"), 50); throw e; } setMood("idle"); };
  return (
    <div className={`gate${centered ? " gate--center" : ""}${opening ? " is-opening" : ""}${closing ? " is-closing" : ""}`}>
      <canvas ref={cv} className="gate__door" aria-hidden="true" />
      <DotCtx.Provider value={true}><main className="gate__pane" key={s.phase === "open" ? "x" : s.phase} inert={opening}>
        {s.phase === "setup" || s.phase === "register" ? <Register work={work} /> : s.phase === "login" ? <Login work={work} /> : s.phase === "locked" ? <Unlock work={work} /> : null}
      </main></DotCtx.Provider>
    </div>
  );
}
type Work = (f: () => Promise<unknown>) => Promise<void>;
const Head = ({ title, children }: { title: string; children?: ReactNode }) => <header className="gate__head"><span className="gate__logo"><Wordmark size={2.6} /></span><Title>{title}</Title>{children ? <p className="lead">{children}</p> : null}</header>;
const submit = (f: () => void) => (e: FormEvent) => { e.preventDefault(); f(); };

// ---------- sblocco ----------
function Unlock({ work }: { work: Work }) {
  const s = useSafe(), [pw, setPw] = useState(""), { busy, error, run } = useAction(), [pk, setPk] = useState(false), [tid, setTid] = useState(false), asked = useRef(false);
  const touch = () => void run(() => work(() => safe.unlockTouchId()));
  // nell'app l'impronta si chiede subito, una volta: e' il modo normale di aprire
  // Touch ID o Face ID partono da soli solo all'apertura dell'app; dopo un blocco aspettano il tuo clic.
  useEffect(() => {
    if (!APP) { void safe.canUnlockPasskey().then(setPk); return; }
    void safe.touchIdReady().then((r) => { setTid(r); if (r && !autoDone && !asked.current && performance.now() < 20000) { autoDone = true; asked.current = true; touch(); } });
  }, []);
  const go = () => { if (pw) void run(() => work(() => safe.unlock(pw))).then((ok) => { if (!ok) return setPw(""); void guesses(pw).then((g) => { if (g < MASTER_MIN) safe.weakMaster(); }).catch(() => {}); }); };
  return (
    <form className="gate__form" onSubmit={submit(go)}>
      <Title>{t(`Ciao, ${s.device?.name ?? ""}`, `Hello, ${s.device?.name ?? ""}`)}</Title>
      <input type="text" hidden autoComplete="username" value={s.device?.email ?? ""} readOnly />
      {pk ? <Btn kind="primary" icon="finger" className="btn--block" disabled={busy} onClick={() => void run(() => work(() => safe.unlockPasskey()))}>{t("Apri con la passkey", "Open with passkey")}</Btn> : null}
      {tid ? <Btn kind="primary" icon="finger" className="btn--block" disabled={busy} onClick={touch}>{t(`Apri con ${BIO}`, `Open with ${BIO}`)}</Btn> : null}
      <Field label={t("Password principale", "Master password")} type="password" autoComplete="current-password" autoFocus={!pk && !tid} value={pw} onChange={(e) => setPw(e.target.value)} error={error} />
      <Btn kind={pk || tid ? "ghost" : "primary"} type="submit" busy={busy} className="btn--block">{busy ? t("Apertura in corso", "Opening") : t("Sblocca", "Unlock")}</Btn>
      <p className="gate__foot"><span>{LOCAL ? "" : s.device?.email}</span><button type="button" className="textbtn" onClick={safe.signInAgain}>{t("Non riesci a entrare?", "Can't get in?")}</button></p>
    </form>
  );
}

// ---------- accesso ----------
function Login({ work }: { work: Work }) {
  const s = useSafe(), [step, setStep] = useState<"form" | "code" | "half" | "kit">("form"), [email, setEmail] = useState(s.prefill?.email || s.device?.email || ""), [pw, setPw] = useState(""), [key, setKey] = useState(s.prefill?.key ?? ""), [token, setToken] = useState(""), [wrong, setWrong] = useState(0), [backup, setBackup] = useState(""), [useBackup, setUseBackup] = useState(false);
  const { busy, error, setError, run } = useAction(), known = !!s.device && (LOCAL || s.device.email === email.trim().toLowerCase());
  if (step === "kit") return <Kit work={work} back={() => setStep("form")} email={email} />;
  if (LOCAL) return (
    <form className="gate__form" onSubmit={submit(() => void run(() => work(() => safe.loginApp(pw, key || null))))}>
      <Head title={t("Apri il tuo caveau", "Open your vault")}>{known ? t("Scrivi la password principale.", "Enter your master password.") : t(`Su questo ${DEVICE} servono la password principale e la chiave segreta: la trovi nel foglio salvato quando hai creato il caveau.`, `On this ${DEVICE} you need your master password and your secret key: it is on the sheet you saved when you created the vault.`)}</Head>
      <Field label={t("Password principale", "Master password")} type="password" autoComplete="current-password" autoFocus required value={pw} onChange={(e) => setPw(e.target.value)} />
      {known && !key ? null : <Field label={t("Chiave segreta", "Secret key")} className="mono" autoComplete="off" required value={key} onChange={(e) => setKey(e.target.value)} placeholder="XXXXXXX-XXXXXXX-…" />}
      {error ? <Notice>{error}</Notice> : null}
      <Btn kind="primary" type="submit" busy={busy} className="btn--block">{t("Apri", "Open")}</Btn>
      <p className="gate__foot">{s.device ? <button type="button" className="textbtn" onClick={() => safe.patch({ phase: "locked" })}>{t("Torna allo sblocco", "Back to unlock")}</button> : <span />}<button type="button" className="textbtn" onClick={() => setStep("kit")}>{t("Ho dimenticato la password", "I forgot my password")}</button></p>
    </form>
  );
  const go = () => void run(async () => { await work(async () => setToken(await safe.login(email, pw, key || null))); setStep("code"); });
  const code = (c: string) => void run(() => work(() => safe.loginCode(token, c))).then((ok) => { if (!ok) setWrong((n) => n + 1); });
  if (step === "code") return (
    <form className="gate__form" key="code" onSubmit={submit(() => code(backup))}>
      <Head title={t("Il tuo codice", "Your code")}>{useBackup ? t("Scrivi uno dei codici di riserva. Ognuno vale una volta sola.", "Enter one of your backup codes. Each works only once.") : t("Scrivi le 6 cifre che vedi nell'app di autenticazione.", "Enter the 6 digits shown in your authenticator app.")}</Head>
      {useBackup ? <><Field label={t("Codice di riserva", "Backup code")} value={backup} onChange={(e) => setBackup(e.target.value)} className="mono" autoFocus placeholder="XXXX-XXXX-XXXX" /><Btn kind="primary" type="submit" busy={busy} className="btn--block">{t("Entra", "Sign in")}</Btn></> : <OtpInput onDone={code} reset={wrong} disabled={busy} />}
      {error ? <Notice>{error}</Notice> : null}
      <p className="gate__foot"><button type="button" className="textbtn" onClick={() => { setStep("form"); setError(""); }}>{t("Indietro", "Back")}</button><button type="button" className="textbtn" onClick={() => setUseBackup(!useBackup)}>{useBackup ? t("Usa l'app", "Use the app") : t("Non ho il telefono", "I don't have my phone")}</button></p>
    </form>
  );
  const half = step === "half";
  return (
    <form className="gate__form" key={step} onSubmit={submit(half ? () => void run(() => work(() => safe.finishPasskey(pw, key || null))) : go)}>
      <Head title={half ? t("Manca la password", "Password needed") : t("Entra in Safe", "Sign in to Safe")}>{half ? t("Questa passkey ti ha riconosciuto, ma non può decifrare i dati su questo dispositivo.", "This passkey recognised you, but it cannot decrypt your data on this device.") : s.link === "offline" ? t("Il server non risponde. Per il primo accesso su questo dispositivo serve la rete o la VPN.", "The server is not responding. The first sign-in on this device needs the network or your VPN.") : null}</Head>
      {half ? null : <Field label="Email" type="email" autoComplete="username" autoFocus={!email} required value={email} onChange={(e) => setEmail(e.target.value)} />}
      <Field label={t("Password principale", "Master password")} type="password" autoComplete="current-password" autoFocus={!!email} required value={pw} onChange={(e) => setPw(e.target.value)} />
      {known && !key ? null : <Field label={t("Chiave segreta", "Secret key")} className="mono" autoComplete="off" required value={key} onChange={(e) => setKey(e.target.value)} placeholder="XXXXXXX-XXXXXXX-…" hint={s.prefill?.key ? t("Già letta dal codice QR.", "Already read from the QR code.") : t("È nel foglio che hai salvato. Oppure inquadra il QR da un dispositivo già collegato: Impostazioni, Aggiungi dispositivo.", "It is on the sheet you saved. Or scan the QR from a connected device: Settings, Add device.")} />}
      {error ? <Notice>{error}</Notice> : null}
      <Btn kind="primary" type="submit" busy={busy} className="btn--block">{half ? t("Sblocca", "Unlock") : t("Continua", "Continue")}</Btn>
      {half || !supported() ? null : <Btn icon="finger" disabled={busy} className="btn--block" onClick={() => void run(() => work(async () => { if (!(await safe.loginPasskey())) setStep("half"); }))}>{t("Entra con la passkey", "Sign in with passkey")}</Btn>}
      <p className="gate__foot">{s.device ? <button type="button" className="textbtn" onClick={() => safe.patch({ phase: "locked" })}>{t("Torna allo sblocco", "Back to unlock")}</button> : <span />}<button type="button" className="textbtn" onClick={() => setStep("kit")}>{t("Ho un kit di recupero", "I have a recovery kit")}</button></p>
      {s.device && !half ? <p className="gate__tip">{t("Password dimenticata? Un amministratore può reimpostarla con te: basta il tuo codice a 6 cifre.", "Forgot your password? An administrator can reset it with you: all you need is your 6-digit code.")}</p> : null}
    </form>
  );
}
function Kit({ work, back, email: first }: { work: Work; back: () => void; email: string }) {
  const [email, setEmail] = useState(first), [kit, setKit] = useState(""), [code, setCode] = useState(""), [r, setR] = useState<safe.Reset | null>(null), [key, setKey] = useState(""), { busy, error, run } = useAction();
  if (key) return <Saved title={t("Password cambiata", "Password changed")} secretKey={key} codes={null} kit={null} email={LOCAL ? "" : email} />;
  if (r) return <NewPassword title={t("Scegli la password nuova", "Choose a new password")} hints={[r.email, r.name]} busy={busy} error={error} go={(p) => void run(() => work(async () => setKey(await safe.kitFinish(r, p))))} />;
  return (
    <form className="gate__form" onSubmit={submit(() => void run(() => work(async () => setR(await safe.kitBegin(email, kit, code)))))}>
      <Head title={t("Kit di recupero", "Recovery kit")}>{LOCAL ? t("Scrivi il codice del kit che hai salvato quando hai creato il caveau. Poi scegli una password nuova.", "Enter the kit code you saved when you created the vault. Then choose a new password.") : t("Serve il codice stampato al primo avvio e il codice a 6 cifre.", "You need the code printed at first setup and your 6-digit code.")}</Head>
      {LOCAL ? null : <Field label="Email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />}
      <Field label={t("Codice di recupero", "Recovery code")} className="mono" required autoFocus={LOCAL} value={kit} onChange={(e) => setKit(e.target.value)} />
      {LOCAL ? null : <Field label={t("Codice a 6 cifre o di riserva", "6-digit or backup code")} className="mono" autoComplete="one-time-code" required value={code} onChange={(e) => setCode(e.target.value)} />}
      {error ? <Notice>{error}</Notice> : null}
      <Btn kind="primary" type="submit" busy={busy} className="btn--block">{t("Continua", "Continue")}</Btn>
      <p className="gate__foot"><button type="button" className="textbtn" onClick={back}>{t("Indietro", "Back")}</button></p>
    </form>
  );
}
/** Scelta di una password principale: usata all'iscrizione, al reset e al cambio. */
export function NewPassword({ title, hints, busy, error, go, plain }: { title?: string; hints: string[]; busy: boolean; error: string; go: (p: string) => void; plain?: boolean }) {
  const [p, setP] = useState(""), [q, setQ] = useState(""), [err, setErr] = useState("");
  const ok = async () => { if (p.length < 12 || (await guesses(p, hints)) < MASTER_MIN) return setErr(t("Troppo facile da indovinare. Allungala: quattro o cinque parole a caso vanno bene.", "Too easy to guess. Make it longer: four or five random words work well.")); if (p !== q) return setErr(t("Le due password sono diverse.", "The two passwords do not match.")); setErr(""); go(p); };
  return <form className={plain ? "stack" : "gate__form"} onSubmit={submit(ok)}>{title && !plain ? <Head title={title} /> : null}
    <div><Field label={t("Nuova password principale", "New master password")} type="password" autoComplete="new-password" autoFocus value={p} onChange={(e) => setP(e.target.value)} /><Strength value={p} hints={hints} /></div>
    <Field label={t("Ripetila", "Repeat it")} type="password" autoComplete="new-password" value={q} onChange={(e) => setQ(e.target.value)} />
    {err || error ? <Notice>{err || error}</Notice> : null}<Btn kind="primary" type="submit" busy={busy} className="btn--block">{t("Salva la password", "Save password")}</Btn></form>;
}

// ---------- iscrizione ----------
/** Con una cartella sincronizzata, "crea il caveau" compare anche quando il caveau c'e' gia' ma la cartella e' sbagliata o non e' ancora
 *  scaricata (23/12/2026, il PC della mamma di Michele): qui lo si dice, e quando il caveau arriva si passa da soli all'accesso. */
function useFolder(idle: boolean) {
  const [f, setF] = useState<{ path: string; error: string | null; here: boolean } | null>(null), quiet = useRef(idle); quiet.current = idle;
  useEffect(() => {
    if (!LOCAL) return;
    let on = true; const look = async () => { try { const { folder } = await safe.call("GET", "/cartella"), here = !!folder && !(await safe.call("GET", "/stato")).setup; if (!on) return; if (here && quiet.current) return location.reload(); setF(folder ? { path: folder.path, error: folder.error, here } : null); } catch { /* si riprova */ } };
    void look(); const i = setInterval(look, 4000); return () => { on = false; clearInterval(i); };
  }, []);
  return f;
}
function FolderNotice({ f }: { f: { path: string; error: string | null; here: boolean } }) {
  const { busy, run } = useAction(), name = folderName(f.path);
  return <div className="notice notice--info" role="status"><Icon name="folder" size={18} /><div>{f.here ? t(`Il caveau è arrivato in ${name}. Non serve crearne un altro.`, `The vault has arrived in ${name}. No need to create another one.`)
    : f.error === "incompleta" ? t(`In ${name} ci sono le cartelle ma mancano ancora dei file. Tieni aperta Safe sull'altro dispositivo e aspetta. Se non arrivano, controlla che il servizio (Google Drive, iCloud...) abbia ancora spazio libero e, sul telefono, che non carichi solo con il Wi-Fi.`, `${name} has the folders but some files are still missing. Keep Safe open on the other device and wait. If they do not arrive, check that the service (Google Drive, iCloud...) still has free space and, on the phone, that it does not upload over Wi-Fi only.`)
    : f.error ? t(`La cartella ${name} non risponde: ${f.error}`, `The folder ${name} is not responding: ${f.error}`)
    : t(`In ${name} non c'è ancora nessun caveau. Se ne hai già uno su un altro dispositivo non crearne uno nuovo: aspetta che la cartella finisca di scaricarsi, o scegli quella giusta.`, `There is no vault in ${name} yet. If you already have one on another device, do not create a new one: wait for the folder to finish downloading, or choose the right one.`)}
    <div className="row">{f.here ? <Btn sm onClick={() => location.reload()}>{t("Apri", "Open")}</Btn> : <Btn sm icon="folder" busy={busy} onClick={() => void run(() => native("cartella-scegli"))}>{t("Cambia cartella", "Change folder")}</Btn>}</div></div></div>;
}

function Register({ work }: { work: Work }) {
  const s = useSafe(), setup = s.phase === "setup", [f, setF] = useState({ code: "", name: "", email: "", password: "", again: "" }), [reg, setReg] = useState<safe.Registration | null>(s.rebuild?.reg ?? null), [wrong, setWrong] = useState(0);
  const folder = useFolder(!f.name && !f.password);
  const [done, setDone] = useState<{ codes: string[]; secretKey: string; kit: string | null } | null>(null), { busy, error, setError, run } = useAction(), on = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  if (done) return <Saved title={t("Salva questo foglio", "Save this sheet")} {...done} codes={LOCAL ? null : done.codes} email={LOCAL ? "" : reg?.email ?? f.email} />;
  if (reg) return (
    <div className="gate__form" key="2fa">
      <Head title={t("Verifica in due passaggi", "Two-step verification")}>{s.rebuild ? t("Il server nuovo ha un codice suo: quello di prima non vale più. Inquadralo con un'app di autenticazione e scrivi le 6 cifre.", "The new server has its own code: the old one no longer works. Scan it with an authenticator app and enter the 6 digits.") : t("Inquadra il codice con un'app di autenticazione, poi scrivi le 6 cifre che mostra.", "Scan the code with an authenticator app, then enter the 6 digits it shows.")}</Head>
      <div className="qrbox"><Qr text={reg.otpauth} label={t("Codice QR per l'app di autenticazione", "QR code for the authenticator app")} /><div><p className="small muted">{t("Sei già sul telefono? Copia la chiave nell'app.", "Already on your phone? Copy the key into the app.")}</p><code className="mono wrap">{reg.totp.match(/.{4}/g)!.join(" ")}</code><CopyBtn value={reg.totp} secret /></div></div>
      <OtpInput reset={wrong} disabled={busy} onDone={(c) => void run(() => work(async () => setDone(await safe.registerFinish(reg, c)))).then((ok) => { if (!ok) setWrong((n) => n + 1); })} />
      {error ? <Notice>{error}</Notice> : null}
      <p className="gate__foot"><button type="button" className="textbtn" onClick={() => { if (s.rebuild) return safe.rebuildCancel(); setReg(null); setError(""); }}>{t("Indietro", "Back")}</button></p>
    </div>
  );
  const go = async () => {
    if (LOCAL && !f.name.trim()) return setError(t("Scrivi come ti chiami: Safe ti saluta così.", "Enter your name: Safe greets you with it."));
    // si calcola adesso: il numero sotto il campo arriva un attimo dopo, e chi e' veloce vedrebbe rifiutata una password buona
    if (f.password.length < 12 || (await guesses(f.password, LOCAL ? [f.name] : [f.name, f.email])) < MASTER_MIN) return setError(t("Password troppo facile da indovinare. Allungala: quattro o cinque parole a caso vanno bene.", "Password too easy to guess. Make it longer: four or five random words work well."));
    if (f.password !== f.again) return setError(t("Le due password sono diverse.", "The two passwords do not match."));
    // nell'app non c'e' un secondo fattore da impostare: si crea tutto subito
    void run(() => work(async () => { const r = await safe.registerBegin(f); if (LOCAL) { const d = await safe.registerFinish(r, ""); setDone({ ...d, codes: [] }); } else setReg(r); }));
  };
  // un caveau arrivato a meta': niente modulo, crearne un altro sarebbe l'errore
  if (LOCAL && folder?.error === "incompleta") return <div className="gate__form"><Head title={t("Il tuo caveau sta arrivando", "Your vault is on its way")}>{t("Appena i file ci sono tutti, qui compare l'accesso.", "As soon as all the files are here, you can sign in.")}</Head><FolderNotice f={folder} /></div>;
  if (LOCAL) return (
    <form className="gate__form" onSubmit={submit(go)}>
      <Head title={t("Crea il tuo caveau", "Create your vault")}>{t(`Vive su questo ${DEVICE}, cifrato. Lo apri solo tu, con la password principale.`, `It lives on this ${DEVICE}, encrypted. Only you can open it, with your master password.`)}</Head>
      {folder ? <FolderNotice f={folder} /> : null}
      <Field label={t("Come ti chiami", "Your name")} required maxLength={80} autoComplete="name" autoCapitalize="words" autoFocus value={f.name} onChange={on("name")} />
      <div><Field label={t("Password principale", "Master password")} type="password" required autoComplete="new-password" value={f.password} onChange={on("password")} /><Strength value={f.password} hints={[f.name]} /></div>
      <Field label={t("Ripeti la password", "Repeat password")} type="password" required autoComplete="new-password" value={f.again} onChange={on("again")} />
      {error ? <Notice>{error}</Notice> : null}
      <Btn kind="primary" type="submit" busy={busy} className="btn--block">{t("Crea il caveau", "Create the vault")}</Btn>
    </form>
  );
  return (
    <form className="gate__form" onSubmit={submit(go)}>
      <Head title={setup ? t("Crea il tuo caveau", "Create your vault") : t("Sei stato invitato", "You have been invited")}>{setup ? t("Il primo account è l'amministratore. Il codice di avvio è nel registro del server.", "The first account is the administrator. The setup code is in the server log.") : t("Crea il tuo account. Solo tu potrai leggere le tue password.", "Create your account. Only you will be able to read your passwords.")}</Head>
      {setup ? <Field label={t("Codice di avvio", "Setup code")} className="mono" required autoFocus value={f.code} onChange={on("code")} placeholder="XXXX-XXXX" hint={<code className="mono">docker compose logs safe</code>} /> : null}
      <div className="two"><Field label={t("Nome", "Name")} required maxLength={80} autoComplete="name" autoCapitalize="words" value={f.name} onChange={on("name")} /><Field label="Email" type="email" required autoComplete="username" value={f.email} onChange={on("email")} /></div>
      <div><Field label={t("Password principale", "Master password")} type="password" required autoComplete="new-password" value={f.password} onChange={on("password")} /><Strength value={f.password} hints={[f.name, f.email]} /></div>
      <Field label={t("Ripeti la password", "Repeat password")} type="password" required autoComplete="new-password" value={f.again} onChange={on("again")} />
      {error ? <Notice>{error}</Notice> : null}
      <Btn kind="primary" type="submit" busy={busy} className="btn--block">{t("Continua", "Continue")}</Btn>
    </form>
  );
}
/** Le cose da conservare. Si entra solo dopo aver detto di averle salvate. */
function Saved({ title, codes, secretKey, kit, email }: { title: string; codes: string[] | null; secretKey: string; kit: string | null; email: string }) {
  const [ok, setOk] = useState(false), { busy, error, run } = useAction();
  return (
    <div className="gate__form gate__form--wide" key="saved"><Head title={title}>{t("Stampalo o tienilo fuori da questo dispositivo. Non verrà mostrato di nuovo tutto insieme.", "Print it or keep it off this device. It will not be shown together again.")}</Head>
      <Sheet {...{ codes, secretKey, kit, email }} /><label className="check"><input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} /><span>{t("L'ho salvato in un posto sicuro", "I have saved it somewhere safe")}</span></label>
      {error ? <Notice>{error}</Notice> : null}<Btn kind="primary" disabled={!ok} busy={busy} className="btn--block" onClick={() => void run(safe.enter)}>{t("Apri Safe", "Open Safe")}</Btn></div>
  );
}
/** Nelle viste web di Mac e Android print() non fa nulla: li' resta "Scarica". */
const canPrint = !APP || APP.platform === "windows" || APP.platform === "ios";
/** Il foglio da stampare sta direttamente in body: dentro la porta o un dialogo resterebbe prigioniero del loro riquadro. */
export function Sheet({ codes, secretKey, kit, email }: { codes: string[] | null; secretKey: string | null; kit: string | null; email: string }) {
  const text = [`Safe: ${LOCAL ? t(`app per ${DEVICE}`, `${DEVICE} app`) : publicOrigin()}`, email ? `Email: ${email}` : "", secretKey && `\n${t("Chiave segreta (serve per entrare da un dispositivo nuovo)", "Secret key (needed to sign in on a new device)")}:\n${secretKey}`, kit && `\n${t("Kit di recupero (per rientrare se dimentichi la password)", "Recovery kit (to get back in if you forget your password)")}:\n${kit}`, codes && `\n${t("Codici di riserva, se perdi il telefono", "Backup codes, if you lose your phone")}:\n${codes.join("\n")}`].filter(Boolean).join("\n");
  const row = (l: string, h: string, v: string) => <section><div className="sheet__top"><div><h3>{l}</h3><p className="small muted">{h}</p></div><CopyBtn value={v} secret /></div><code className="mono wrap"><Decode text={v} /></code></section>;
  return <div className="sheet">
    {secretKey ? row(t("Chiave segreta", "Secret key"), t("Serve, con la password, per entrare da un dispositivo nuovo.", "Needed with your password to sign in on a new device."), secretKey) : null}
    {kit ? row(t("Kit di recupero", "Recovery kit"), LOCAL ? t("Ti fa rientrare se dimentichi la password.", "Gets you back in if you forget your password.") : t("Fa rientrare te, amministratore, se dimentichi la password.", "Gets you, the administrator, back in if you forget your password."), kit) : null}
    {codes ? <section><div className="sheet__top"><div><h3>{t("Codici di riserva", "Backup codes")}</h3><p className="small muted">{t("Al posto delle 6 cifre se perdi il telefono. Ognuno vale una volta.", "Instead of the 6 digits if you lose your phone. Each works once.")}</p></div><CopyBtn value={codes.join("\n")} secret /></div><ul className="codes mono">{codes.map((c) => <li key={c}>{c}</li>)}</ul></section> : null}
    <div className="row"><Btn sm icon="down" onClick={() => download("safe-kit.txt", text, "text/plain")}>{t("Scarica", "Download")}</Btn>{canPrint ? <Btn sm icon="note" onClick={() => print()}>{t("Stampa", "Print")}</Btn> : null}</div>
    {createPortal(<article className="printonly"><header><Wordmark size={3} /><span>{t("Foglio di recupero", "Recovery sheet")}<br />{new Date().toLocaleDateString(t("it-IT", "en-GB"), { day: "numeric", month: "long", year: "numeric" })}</span></header>
      <p>{t("Tienilo al sicuro e lontano dal computer: serve a entrare nel tuo Safe.", "Keep it safe and away from your computer: it is used to get into your Safe.")}</p>
      {text.split("\n\n").map((b, i) => { const [h, ...v] = b.split("\n"); return <section key={i} className={v.length > 2 ? "is-codes" : ""}><h2>{h + "\n"}</h2>{v.map((x) => <span key={x}>{x + "\n"}</span>)}</section>; })}
    </article>, document.body)}
  </div>;
}
