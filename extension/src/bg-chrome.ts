// Chrome, Edge, Brave: il service worker non ha pagina, quindi il motore vive in un documento offscreen (host.html) che resta
// aperto. Qui si apre quando serve e gli si girano le domande, con scheda e indirizzo di chi le ha fatte.
import { apriFinestra } from "./finestra.ts";
import { applica } from "./suggerimenti.ts";

declare const chrome: any;

let opening: Promise<void> | null = null;
async function ensure() {
  const has = await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] });
  if (has.length) return;
  opening ??= chrome.offscreen.createDocument({ url: "host.html", reasons: ["WORKERS", "LOCAL_STORAGE"], justification: "Safe keeps the vault engine (encryption, sync, auto-lock) in one page." }).finally(() => { opening = null; });
  await opening;
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

chrome.runtime.onMessage.addListener((m: any, sender: any, reply: (r: unknown) => void) => {
  if (m?.to === "avviso" && sender.url?.startsWith(chrome.runtime.getURL(""))) {
    chrome.notifications.create({ type: "basic", iconUrl: chrome.runtime.getURL("icons/128.png"), title: String(m.title), message: String(m.message) });
    return;
  }
  if (m?.to !== "bg") return;
  void (async () => {
    await ensure();
    // una pagina dell'estensione (il popup, anche aperto in una scheda) non e' un sito
    const page = !!sender.tab && !String(sender.url ?? "").startsWith(chrome.runtime.getURL(""));
    const msg = { ...m, to: "host", tab: sender.tab?.id, url: page ? sender.url ?? sender.tab.url : m.url, frame: sender.frameId, top: page ? (sender.frameId === 0 ? sender.url : sender.tab.url) : undefined, page };
    // appena aperto, il documento puo' non ascoltare ancora: si riprova per qualche secondo
    for (let i = 0; i < 60; i++) {
      try { const r = await chrome.runtime.sendMessage(msg); if (r !== undefined) { if (m.op === "finestra" && r.value) await apriFinestra(String(r.value), sender.tab?.windowId, !!m.impronta).catch(() => {}); return reply(r); } } catch { /* non ancora pronto */ }
      await wait(100);
    }
    reply({ error: "Safe non risponde." });
  })();
  return true;
});
// all'avvio del browser il motore riparte subito, cosi' il canale con il server e' gia' aperto
chrome.runtime.onStartup.addListener(() => void ensure());
chrome.runtime.onInstalled.addListener(() => { void ensure(); void applica().catch(() => {}); });
