// La pagina di chi riceve un link e non ha Safe. Niente account, niente copia locale: si apre, si legge, si copia.
// La chiave sta dopo il # dell'indirizzo, che il browser non manda mai al server; qui la si toglie subito dalla barra.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import * as safe from "./engine.ts";
import { date, dateTime, t } from "./i18n.ts";
import { host, otpCode, parseOtp, safeLink, TYPES } from "./util.ts";
import type { Item } from "./types.ts";
import { Ambient, Btn, CopyBtn, css, Decode, Field, Icon, IconBtn, Mark, Notice, Title, Toasts, Wordmark } from "./ui.tsx";
import "./send.css";

type Got = { item: Item; expiresAt: number; left: number | null };
type View = { at: "loading" } | { at: "password"; wrong?: string } | { at: "open"; got: Got } | { at: "gone"; code: string; text: string } | { at: "error"; text: string };

export function SendView() {
  // letta una volta sola e poi tolta dall'indirizzo: non resta nella cronologia ne' sullo schermo
  const [fragment] = useState(() => location.hash), [v, setV] = useState<View>({ at: "loading" }), [pw, setPw] = useState(""), [busy, setBusy] = useState(false);
  useEffect(() => { if (location.hash) history.replaceState(null, "", "/"); }, []);
  const go = async (password?: string) => {
    setBusy(true);
    try {
      const r = await safe.openSend(fragment, password);
      if ("needPassword" in r) setV({ at: "password" }); else { setPw(""); setV({ at: "open", got: r }); }
    } catch (e) {
      const code = e instanceof safe.ApiError ? e.code : "";
      if (code === "link_password") setV({ at: "password", wrong: safe.message(e) });
      else if (code === "link_scaduto" || code === "link_esaurito" || code === "link_assente") setV({ at: "gone", code, text: safe.message(e) });
      else setV(password !== undefined && code === "attendi" ? { at: "password", wrong: safe.message(e) } : { at: "error", text: safe.message(e) });
    } finally { setBusy(false); }
  };
  useEffect(() => { void go(); }, []);

  return (
    <>
      <Ambient />
      <main className="send">
        <div className="send__pane">
          <header className="send__head"><Wordmark size={2.2} /></header>
          {v.at === "loading" ? <div className="card send__wait" aria-busy="true"><Mark size={64} live /><p className="muted">{t("Apro il link…", "Opening the link…")}</p></div> : null}
          {v.at === "password" ? (
            <form className="card" onSubmit={(e) => { e.preventDefault(); if (pw) void go(pw); }}>
              <Title as="h2">{t("Serve una password", "A password is needed")}</Title>
              <p className="muted">{t("Chi ti ha mandato questo link l'ha protetto con una password. Chiedigliela a voce o in un altro modo, non nello stesso messaggio del link.", "The sender protected this link with a password. Ask them for it in person or another way, not in the same message as the link.")}</p>
              <Field label="Password" type="password" value={pw} autoFocus autoComplete="off" onChange={(e) => setPw(e.currentTarget.value)} error={v.wrong} />
              <Btn kind="primary" type="submit" busy={busy} disabled={!pw}>{t("Apri", "Open")}</Btn>
              <p className="muted small">{t("Ogni tentativo sbagliato viene contato: dopo troppi errori il contenuto si cancella.", "Every wrong attempt is counted: after too many, the content is deleted.")}</p>
            </form>
          ) : null}
          {v.at === "open" ? <Received got={v.got} /> : null}
          {v.at === "gone" ? (
            <div className="card">
              <Title as="h2">{v.code === "link_esaurito" ? t("Link già usato", "Link already used") : v.code === "link_scaduto" ? t("Link scaduto", "Link expired") : t("Link non valido", "Invalid link")}</Title>
              <p>{v.text}</p>
              <p className="muted small">{t("I link di Safe valgono per un tempo limitato e, se chi li manda lo sceglie, per un numero limitato di aperture. Poi il server cancella il contenuto e nessuno può più recuperarlo. Chiedi a chi te l'ha mandato di crearne uno nuovo.", "Safe links last a limited time and, if the sender chooses, a limited number of openings. Then the server deletes the content and nobody can get it back. Ask the sender to create a new one.")}</p>
            </div>
          ) : null}
          {v.at === "error" ? <div className="card"><Notice>{v.text}</Notice><Btn onClick={() => { setV({ at: "loading" }); void go(); }}>{t("Riprova", "Try again")}</Btn></div> : null}
          <p className="muted small send__foot">{t("Il contenuto è cifrato: la chiave è nel link, e il server che lo conserva non la vede. Chi te l'ha mandato non sa chi lo apre: sa solo quante volte è stato aperto.", "The content is encrypted: the key is in the link, and the server that stores it never sees it. The sender does not know who opens it, only how many times it was opened.")}</p>
        </div>
      </main>
      <Toasts />
    </>
  );
}

const Line = ({ label, children, copy, secret, end }: { label: string; children: ReactNode; copy?: string; secret?: boolean; end?: ReactNode }) =>
  <div className="line"><div className="line__txt"><small>{label}</small><div className="line__v">{children}</div></div><div className="line__end">{end}{copy ? <CopyBtn value={copy} secret={secret} /> : null}</div></div>;
function Secret({ label, value }: { label: string; value: string }) {
  const [on, setOn] = useState(false);
  return <Line label={label} copy={value} secret end={<IconBtn icon={on ? "eyeoff" : "eye"} label={on ? t("Nascondi", "Hide") : t("Mostra", "Show")} onClick={() => setOn(!on)} />}><Decode text={value} on={on} className="mono" /></Line>;
}
function Totp({ value }: { value: string }) {
  const o = useMemo(() => parseOtp(value), [value]), [code, setCode] = useState(""), [left, setLeft] = useState(1);
  useEffect(() => { if (!o) return; let ok = true, step = -1; const f = () => { const now = Date.now() / 1000, st = Math.floor(now / o.period); setLeft(1 - (now % o.period) / o.period); if (st !== step) { step = st; void otpCode(o).then((c) => { if (ok) setCode(c); }); } }; f(); const h = setInterval(f, 500); return () => { ok = false; clearInterval(h); }; }, [o]);
  if (!o) return null;
  return <Line label={t("Codice 2FA", "2FA code")} copy={code} secret end={<svg className={`ring${left * o.period < 6 ? " is-low" : ""}`} viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><circle cx="12" cy="12" r="9" pathLength="1" /><circle cx="12" cy="12" r="9" pathLength="1" style={{ strokeDashoffset: 1 - left }} /></svg>}><span className="mono totp" key={code}>{[...code].map((c, i) => <span key={i} style={css({ "--i": i })}>{c}</span>)}</span></Line>;
}
function Received({ got }: { got: Got }) {
  const d = got.item, def = TYPES[d.type], extra = Object.entries(d.extra ?? {}).filter(([, x]) => x).map(([k, x]) => ({ k, x, f: def?.fields.find((f) => f.k === k) }));
  return (
    <article className="card detail">
      <header className="detail__head"><span className="send__tile" aria-hidden="true"><Icon name={d.type === "card" ? "card" : d.type === "wifi" ? "wifi" : d.type === "note" ? "note" : d.type === "login" ? "login" : "key"} size={24} /></span>
        <div className="detail__title"><h2>{d.title || t("Senza nome", "Untitled")}</h2><p className="small muted">{def?.one ? `${def.one} · ` : ""}{t("condivisa con te in sola lettura", "shared with you, read only")}</p></div></header>
      <div className="lines">
        {d.username ? <Line label={t("Nome utente", "Username")} copy={d.username}>{d.username}</Line> : null}
        {d.wifi?.ssid ? <Line label={t("Rete", "Network")} copy={d.wifi.ssid}>{d.wifi.ssid}</Line> : null}
        {d.password ? <Secret label="Password" value={d.password} /> : null}
        {d.totp ? <Totp value={d.totp} /> : null}
        {d.card?.number ? <Secret label={t("Numero", "Number")} value={d.card.number} /> : null}{d.card?.holder ? <Line label={t("Titolare", "Holder")} copy={d.card.holder}>{d.card.holder}</Line> : null}{d.card?.expiry ? <Line label={t("Scadenza", "Expiry")} copy={d.card.expiry}><span className="mono">{d.card.expiry}</span></Line> : null}{d.card?.cvv ? <Secret label="CVV" value={d.card.cvv} /> : null}{d.card?.pin ? <Secret label="PIN" value={d.card.pin} /> : null}
        {d.urls?.filter(Boolean).map((u, i) => { const l = safeLink(u); return <Line key={i} label={t("Sito", "Website")} copy={u} end={l ? <a className="icobtn" href={l} target="_blank" rel="noopener noreferrer" aria-label={t("Apri il sito", "Open website")} data-tip={t("Apri il sito", "Open website")}><Icon name="open" size={18} /></a> : null}>{host(u)}</Line>; })}
        {extra.map(({ k, x, f }) => (f?.secret ? <Secret key={k} label={f.l} value={x} /> : <Line key={k} label={f?.l ?? k} copy={x}><span className={f?.mono ? "mono" : f?.long ? "notes" : undefined}>{x}</span></Line>))}
        {d.expires ? <Line label={t("Scade il", "Expires on")} copy={d.expires}>{d.expires}</Line> : null}
        {d.fields?.map((f, i) => (f.hidden ? <Secret key={i} label={f.label} value={f.value} /> : <Line key={i} label={f.label} copy={f.value}>{f.value}</Line>))}
        {d.notes ? <Line label={t("Note", "Notes")} copy={d.notes}><p className="notes">{d.notes}</p></Line> : null}
      </div>
      <Notice kind="info">{got.left === 0
        ? t("Era l'ultima apertura: il contenuto è già stato cancellato dal server. Se ti serve, copialo adesso; chiudendo la pagina non potrai riaprirlo.", "This was the last opening: the content has already been deleted from the server. Copy what you need now; once you close this page you cannot open it again.")
        : `${got.left === null ? "" : t(`Si può aprire ancora ${got.left} ${got.left === 1 ? "volta" : "volte"}. `, `It can be opened ${got.left} more ${got.left === 1 ? "time" : "times"}. `)}${t(`Il link scade ${got.expiresAt - Date.now() < 864e5 ? `il ${dateTime(got.expiresAt)}` : `il ${date(got.expiresAt)}`}.`, `The link expires on ${got.expiresAt - Date.now() < 864e5 ? dateTime(got.expiresAt) : date(got.expiresAt)}.`)}`}</Notice>
    </article>
  );
}
