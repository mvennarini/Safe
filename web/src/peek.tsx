// Anteprima di una voce nella home (21/12/2026, richiesta di Michele: "invece di cambiare pagina un popover con utente e
// password da copiare e Apri scheda"). Nasce dal punto cliccato (puntino del caveau o riga), con il nome che si decifra;
// la password resta coperta finche' non si chiede di vederla. Esc, clic fuori o la x la chiudono.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cipher } from "./cipher.ts";
import { DotRead } from "./dotfield.tsx";
import { t } from "./i18n.ts";
import { touchRecent } from "./library.tsx";
import { CopyBtn, css, Icon, IconBtn, Tile, useSafe } from "./ui.tsx";
import { host, otpCode, parseOtp, safeLink } from "./util.ts";

export type Anchor = { x: number; y: number; w: number; h: number };
export const anchorOf = (el: Element): Anchor => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };

export function Peek({ id, at, close, openFull }: { id: string; at: Anchor; close: () => void; openFull: (id: string) => void }) {
  const s = useSafe(), e = s.items.get(id), box = useRef<HTMLDivElement>(null), [pos, setPos] = useState<{ l: number; t: number; ox: number; oy: number } | null>(null), [show, setShow] = useState(false), [out, setOut] = useState(false);
  const done = () => { setOut(true); setTimeout(close, 170); };
  useEffect(() => { touchRecent(id); const k = (ev: KeyboardEvent) => { if (ev.key === "Escape") { ev.stopPropagation(); done(); } }; addEventListener("keydown", k, true); return () => removeEventListener("keydown", k, true); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  // accanto al punto cliccato: a destra se c'e' posto, se no a sinistra; sempre dentro lo schermo. Sul telefono in basso.
  useLayoutEffect(() => {
    const b = box.current!, W = innerWidth, H = innerHeight, w = b.offsetWidth, h = b.offsetHeight, m = 12;
    if (W < 620) { setPos({ l: (W - w) / 2, t: H - h - m - 76, ox: at.x + at.w / 2 - (W - w) / 2, oy: h }); return; }
    let l = at.x + at.w + m; if (l + w > W - m) l = at.x - w - m; if (l < m) l = Math.min(W - w - m, Math.max(m, at.x + at.w / 2 - w / 2));
    const tt = Math.min(H - h - m, Math.max(m, at.y + at.h / 2 - h / 2));
    setPos({ l, t: tt, ox: at.x + at.w / 2 - l, oy: at.y + at.h / 2 - tt });
  }, [at, id]);
  useEffect(() => { const el = box.current?.querySelector<HTMLElement>(".peek__t"); if (el) return cipher(el, { dur: 480 }); }, [id]);
  const otp = useMemo(() => (e?.data.totp ? parseOtp(e.data.totp) : null), [e?.data.totp]), [code, setCode] = useState("");
  useEffect(() => { if (!otp) return; let ok = true; const f = () => void otpCode(otp).then((c) => { if (ok) setCode(c); }); f(); const h = setInterval(f, 3000); return () => { ok = false; clearInterval(h); }; }, [otp]);
  if (!e) return null;
  const d = e.data, url = d.urls?.find(Boolean), link = url ? safeLink(url) : null;
  return createPortal(<div className={`peekbg${out ? " is-out" : ""}`} onMouseDown={(ev) => { if (ev.target === ev.currentTarget) done(); }}>
    <div ref={box} className="peek" role="dialog" aria-label={d.title} style={pos ? css({ left: `${pos.l}px`, top: `${pos.t}px`, "--ox": `${pos.ox}px`, "--oy": `${pos.oy}px` }) : { visibility: "hidden" }}>
      <header className="peek__head"><Tile e={e} big /><div className="peek__h"><b className="peek__t">{d.title}</b>{url ? <small>{host(url)}</small> : d.folder ? <small>{d.folder}</small> : null}</div><IconBtn icon="x" label={t("Chiudi", "Close")} onClick={done} /></header>
      <div className="peek__rows">
        {d.username ? <div className="peek__row" style={css({ "--i": 0 })}><span><small>{t("Nome utente", "Username")}</small><DotRead value={d.username} /></span><CopyBtn value={d.username} label={t("Copia il nome utente", "Copy username")} /></div> : null}
        {d.password ? <div className="peek__row" style={css({ "--i": 1 })}><span><small>Password</small><DotRead key={String(show)} value={d.password} hidden={!show} label="Password" /></span><span className="peek__acts"><IconBtn icon={show ? "eyeoff" : "eye"} label={show ? t("Nascondi", "Hide") : t("Mostra", "Show")} onClick={() => setShow(!show)} /><CopyBtn value={d.password} secret label={t("Copia la password", "Copy password")} /></span></div> : null}
        {otp ? <div className="peek__row" style={css({ "--i": 2 })}><span><small>{t("Codice 2FA", "2FA code")}</small><b className="mono peek__otp">{code.replace(/(\d{3})(\d{3})/, "$1 $2")}</b></span><CopyBtn value={() => otpCode(otp)} secret label={t("Copia il codice", "Copy code")} /></div> : null}
        {d.card?.number ? <div className="peek__row" style={css({ "--i": 2 })}><span><small>{t("Numero della carta", "Card number")}</small><b className="mono">•••• {d.card.number.replace(/\s/g, "").slice(-4)}</b></span><CopyBtn value={d.card.number.replace(/\s/g, "")} secret label={t("Copia il numero", "Copy number")} /></div> : null}
        {!d.username && !d.password && d.notes ? <div className="peek__row" style={css({ "--i": 0 })}><span><small>{t("Nota", "Note")}</small><b className="peek__note">{d.notes}</b></span><CopyBtn value={d.notes} secret label={t("Copia il testo", "Copy text")} /></div> : null}
      </div>
      <footer className="peek__foot">{link ? <a className="btn btn--ghost btn--sm" href={link} target="_blank" rel="noopener noreferrer"><Icon name="out" size={16} />{t("Vai al sito", "Open site")}</a> : <span />}<button type="button" className="btn btn--primary btn--sm" onClick={() => { done(); openFull(id); }}>{t("Apri scheda", "Open item")}<Icon name="chev" size={16} /></button></footer>
    </div>
  </div>, document.body);
}
