// Accende e spegne passkey.js. Il browser dimentica gli script registrati quando l'estensione si aggiorna: la scelta sta nello
// storage e lo script si rimette a ogni installazione (bg-chrome.ts).
import { api } from "./msg.ts";

const KEY = "nascondi-passkey", ID = "passkey";
export const siPuo = () => !!api.scripting?.registerContentScripts && location.protocol === "chrome-extension:";
export const nascosti = async (): Promise<boolean> => (await api.storage.local.get(KEY))[KEY] === true;
export async function applica(on?: boolean) {
  if (on !== undefined) await api.storage.local.set({ [KEY]: on });
  const want = on ?? (await nascosti()), has = (await api.scripting.getRegisteredContentScripts({ ids: [ID] })).length > 0;
  if (want && !has) await api.scripting.registerContentScripts([{ id: ID, js: ["passkey.js"], matches: ["http://*/*", "https://*/*"], allFrames: true, runAt: "document_start", world: "MAIN", persistAcrossSessions: true }]);
  if (!want && has) await api.scripting.unregisterContentScripts({ ids: [ID] });
}
