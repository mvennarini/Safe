// La finestrella di Safe aperta da una pagina: sbloccare, o creare una voce. E' una finestra del browser, non un riquadro nella
// pagina: il sito non la puo' leggere, coprire o imitare dall'interno, quindi la password principale si scrive solo li'.
import { api } from "./msg.ts";

const mine = (u: unknown) => typeof u === "string" && u.startsWith(api.runtime.getURL("")) && /[?&]finestra=/.test(u);
export async function apriFinestra(id: string, windowId?: number, small = false) {
  // una per volta. Una voce che si sta scrivendo non si butta: la si riporta davanti
  for (const w of (await Promise.resolve(api.windows.getAll({ populate: true })).catch(() => [])) as any[]) {
    const tab = w.tabs?.find((t: any) => mine(t.url ?? t.pendingUrl)); if (!tab) continue;
    if (String(tab.url).includes("scheda.html")) { await api.windows.update(w.id, { focused: true }); return; }
    await Promise.resolve(api.windows.remove(w.id)).catch(() => {});
  }
  const url = api.runtime.getURL(`popup.html?finestra=${id}`), width = small ? 400 : 440, height = small ? 420 : 640, on = windowId === undefined ? null : await Promise.resolve(api.windows.get(windowId)).catch(() => null);
  const at = on && Number.isFinite(on.left) ? { left: Math.round(on.left + Math.max(0, on.width - width - 24)), top: Math.round(on.top + 72) } : {};
  await Promise.resolve(api.windows.create({ url, type: "popup", width, height, focused: true, ...at })).catch(() => api.windows.create({ url, type: "popup", width, height })).catch(() => api.tabs.create({ url }));
}
