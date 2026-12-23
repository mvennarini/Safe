// Una voce nuova dall'estensione, con la stessa scheda della web app: tipo, campi, cassaforte, cartella, generatore, icona.
// Questa finestra non ha chiavi: il motore (host.ts) le presta i nomi di casseforti e cartelle e salva lui.
import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import * as safe from "../../web/src/engine.ts";
import { lang, t } from "../../web/src/i18n.ts";
import { Editor } from "../../web/src/items.tsx";
import type { Entry, Item, Profile, Vault } from "../../web/src/types.ts";
import { Notice, TipHost, Toasts } from "../../web/src/ui.tsx";
import { api, ask } from "./msg.ts";
import "../../web/src/fonts.css";
import "../../web/src/style.css";
import "./scheda.css";

export interface Prestito { vaults: Vault[]; profile: Profile; items: Entry[]; draft: Item; vault: string; tab?: number; frame?: number }
document.documentElement.lang = lang;
const id = new URLSearchParams(location.search).get("finestra") ?? "";

function Scheda({ p }: { p: Prestito }) {
  const [done, setDone] = useState("");
  const close = async (saved?: string) => {
    if (!saved) { await ask("finestra-fine", { id }).catch(() => {}); return window.close(); }
    setDone(t("Salvata in Safe.", "Saved in Safe."));
    // alla pagina va solo quale voce: la password la chiede al motore, che controlla il sito
    if (p.tab !== undefined) await Promise.race([Promise.resolve(api.tabs.sendMessage(p.tab, { to: "page", op: "riempi", id: saved, tutte: true }, { frameId: p.frame ?? 0 })).catch(() => {}), new Promise((r) => setTimeout(r, 1500))]);
    await ask("finestra-fine", { id }).catch(() => {}); setTimeout(() => window.close(), 700);
  };
  return done ? <p className="scheda__ok" role="status">{done}</p> : <><Editor types start={{ id: null, data: p.draft, vault: p.vault }} close={(x) => void close(x)} /><TipHost /><Toasts /></>;
}
// scrivere qui conta come usare Safe: senza, si bloccherebbe a meta' di una voce lunga
let told = 0; addEventListener("input", () => { if (Date.now() - told > 20000) { told = Date.now(); void ask("stato").catch(() => {}); } }, true);
const root = createRoot(document.getElementById("root")!);
void ask<Prestito>("scheda", { id }).then((p) => {
  safe.borrow({ vaults: p.vaults, profile: p.profile, items: new Map(p.items.map((e) => [e.id, e])) }, {
    save: (vault, data) => ask<string>("scheda-salva", { id, vault, data }),
    profile: (x) => ask<Profile>("scheda-cartelle", { folders: x.folders, folderStyle: x.folderStyle }),
    icon: async (url) => { const r = await ask<{ type: string; data: string }>("scheda-icona", { url }); return new Blob([Uint8Array.from(atob(r.data), (c) => c.charCodeAt(0))], { type: r.type }); },
  });
  root.render(<StrictMode><Scheda p={p} /></StrictMode>);
}).catch((e) => root.render(<div className="scheda__ok"><Notice>{e.message}</Notice></div>));
