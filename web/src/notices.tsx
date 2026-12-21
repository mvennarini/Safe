// Avvisi sull'account: cosa il server ha visto succedere (accessi, tentativi falliti, dispositivi, cambi di password).
// Li vede ogni dispositivo collegato: in cima all'app finche' non si leggono, nelle impostazioni come elenco, e come
// notifica di sistema dove si puo' (browser col permesso, app per Mac, Windows, Android e iPhone).
import { useState } from "react";
import * as safe from "./engine.ts";
import { APP, native } from "./app.ts";
import { ago, dateTime, t } from "./i18n.ts";
import { noticeText, WARN } from "./notice-text.ts";
import { Btn, Icon, toast, useSafe } from "./ui.tsx";


// ---------- notifiche di sistema ----------
let wired = false;
/** Una volta sola: ogni avviso nuovo diventa una notifica del sistema, oltre al riquadro nell'app. */
export function wireNotices() {
  if (wired) return; wired = true;
  safe.onNotice((list) => {
    const top = list[0]!, txt = noticeText(top), more = list.length > 1 ? t(` (e altri ${list.length - 1})`, ` (and ${list.length - 1} more)`) : "";
    void systemNotify(txt.title + more, txt.body);
    if (WARN.has(top.kind)) toast(txt.title, "err");
  });
}
async function systemNotify(title: string, body: string) {
  if (APP) { await native("avviso", { title, body }).catch(() => {}); return; }
  if (!("Notification" in globalThis) || Notification.permission !== "granted") return;
  // dal service worker funziona anche sui telefoni, dove new Notification() non e' permesso
  const reg = await navigator.serviceWorker?.getRegistration().catch(() => undefined);
  if (reg) await reg.showNotification(title, { body, icon: "/icon-192.png", tag: "safe-avviso" }).catch(() => {}); else new Notification(title, { body, icon: "/icon-192.png" });
}
const canAsk = () => !APP && "Notification" in globalThis && Notification.permission === "default";

// ---------- in cima all'app: quelli non ancora letti ----------
export function NoticeBanner({ devices }: { devices: () => void }) {
  const s = useSafe(), unread = s.notices.list.filter((n) => n.id > s.notices.seen);
  if (!unread.length) return null;
  const warn = unread.some((n) => WARN.has(n.kind)), shown = unread.slice(0, 3);
  return <div className={`notice notice--info notices${warn ? " is-warn" : ""}`} role="status"><Icon name={warn ? "warn" : "shield"} size={18} />
    <div><b>{unread.length === 1 ? t("Novità sul tuo account", "Account activity") : t(`${unread.length} novità sul tuo account`, `${unread.length} account events`)}</b>
      <ul className="notices__list">{shown.map((n) => { const x = noticeText(n); return <li key={n.id}><span>{x.title}</span><small className="muted">{x.body.replace(/\.$/, "")} · {ago(n.at)}</small></li>; })}</ul>
      {unread.length > shown.length ? <p className="muted small">{t(`E altre ${unread.length - shown.length} nelle impostazioni.`, `And ${unread.length - shown.length} more in Settings.`)}</p> : null}
      <div className="row"><Btn sm kind="primary" onClick={() => void safe.seeNotices()}>{t("Ero io, ok", "It was me")}</Btn><Btn sm icon="device" onClick={() => { void safe.seeNotices(); devices(); }}>{t("Controlla i dispositivi", "Check devices")}</Btn></div>
    </div></div>;
}

// ---------- nelle impostazioni: le ultime 30 ----------
export function ActivityCard() {
  const s = useSafe(), [, redraw] = useState(0);
  return <section className="card"><h2>{t("Attività dell'account", "Account activity")}</h2>
    <p className="muted small">{t("Quello che il server ha visto: accessi, tentativi falliti, dispositivi, cambi di password. Arriva a tutti i tuoi dispositivi collegati; quello che fai da qui non te lo segnala.", "What the server saw: sign-ins, failed attempts, devices, password changes. It reaches all your signed-in devices; what you do from this one is not reported back to it.")}</p>
    {canAsk() ? <div className="set"><div><b>{t("Notifiche del sistema", "System notifications")}</b><p className="muted small">{t("Per vederle anche con Safe in un'altra scheda.", "To see them even when Safe is in another tab.")}</p></div><Btn sm onClick={() => void Notification.requestPermission().then(() => redraw((x) => x + 1))}>{t("Attiva", "Turn on")}</Btn></div> : null}
    {s.notices.list.length ? <ul className="lines">{s.notices.list.map((n) => { const x = noticeText(n); return <li key={n.id} className={`line${WARN.has(n.kind) ? " is-warn" : ""}`}><Icon name={x.icon} size={18} /><div className="line__txt"><div className="line__v">{x.title}{n.id > s.notices.seen ? <i className="dot" aria-label={t("Nuovo", "New")} /> : null}</div><small>{x.body.replace(/\.$/, "")} · {dateTime(n.at)}</small></div></li>; })}</ul>
      : <p className="muted small">{t("Ancora niente da segnalare.", "Nothing to report yet.")}</p>}
  </section>;
}
