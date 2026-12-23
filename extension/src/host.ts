// Il motore di Safe dentro l'estensione: lo stesso della web app (cifratura, sincronizzazione, blocco automatico), collegato al
// server della persona. Gira nel documento offscreen su Chrome, nella pagina di sfondo su Firefox e Safari. Le password escono
// da qui solo verso il popup, o verso la pagina di un sito che corrisponde alla voce.
import * as safe from "../../web/src/engine.ts";
import { emptyItem, generate, genPrefs, host as hostOf, matches, otpCode, parseOtp } from "../../web/src/util.ts";
import { luogo, stessoSito, vale } from "../../web/src/siti.ts";
import type { Entry, Item, Profile } from "../../web/src/types.ts";
import { apriFinestra } from "./finestra.ts";
import { api, indirizzo, interno, type Contesto, type Proposta, type Riga, type Stato } from "./msg.ts";
import { noticeText } from "../../web/src/notice-text.ts";

// indirizzo del server e sessione: nel localStorage dell'estensione (il documento offscreen di Chrome non ha chrome.storage)
const store = { get: (k: string) => localStorage.getItem(`safe-${k}`), set: (k: string, v: string | null) => (v === null ? localStorage.removeItem(`safe-${k}`) : localStorage.setItem(`safe-${k}`, v)) };
// su Chrome il motore sta nel documento offscreen, che ha solo chrome.runtime: il service worker gli gira le domande con
// to: "host". Su Firefox e Safari sta nella pagina di sfondo (che ha tutte le API) e le pagine chiedono direttamente a "bg".
const role = api.storage ? "bg" : "host";

/** Solo https: su http chi e' nella rete leggerebbe la sessione. Fa eccezione questo stesso computer. */
const secure = (u: string) => { try { const x = new URL(u); return x.protocol === "https:" || (x.protocol === "http:" && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(x.hostname)); } catch { return false; } };

const started = (async () => {
  let server = store.get("server");
  if (server && !secure(server)) { store.set("server", null); store.set("token", null); server = null; }
  safe.remote.keep = (t) => store.set("token", t);
  if (server) { safe.remote.base = server; safe.remote.token = store.get("token"); await safe.boot(); }
})();
// gli avvisi sull'account (accessi, tentativi falliti...) diventano notifiche del sistema anche dall'estensione. Il documento
// offscreen di Chrome non ha l'API delle notifiche: le mostra il service worker.
safe.onNotice((list) => {
  const x = noticeText(list[0]!), more = list.length > 1 ? lang(` (e altri ${list.length - 1})`, ` (and ${list.length - 1} more)`) : "";
  const n = { title: `Safe: ${x.title}${more}`, message: x.body };
  if (role === "host") void api.runtime.sendMessage({ to: "avviso", ...n }).catch(() => {});
  else void Promise.resolve(api.notifications?.create({ type: "basic", iconUrl: api.runtime.getURL("icons/128.png"), ...n })).catch(() => {});
});
// finche' e' aperto si ricontrolla ogni minuto: sul canale in tempo reale arrivano gli avvisi, questo copre le cadute di rete
setInterval(() => { if (safe.getState().phase === "open") void safe.sync().catch(() => {}); }, 60000);

const stato = (): Stato => { const s = safe.getState(); return { server: safe.remote.base || null, phase: safe.remote.base ? s.phase : "server", email: s.device?.email ?? null, name: s.me?.name ?? null, online: s.link === "online" }; };
const open = () => { if (safe.getState().phase !== "open") throw safe.fail(lang("Safe è bloccata.", "Safe is locked.")); };
const lang = (it: string, en: string) => (/^it\b/i.test(navigator.language) ? it : en);

const siteOf = (url?: string) => { try { const u = new URL(url ?? ""); return /^https?:$/.test(u.protocol) ? hostOf(u.href) : ""; } catch { return ""; } };
const logins = () => [...safe.getState().items.values()].filter((e) => !e.data.trashedAt && (e.data.password || e.data.username) && e.data.type === "login");
/** La voce vale per la pagina con questo indirizzo (vedi web/src/siti.ts). */
const fits = (e: Entry, page?: string) => (e.data.urls ?? []).some((u) => vale(u, page));
const row = (e: Entry, page?: string): Riga => ({ id: e.id, title: e.data.title, username: e.data.username ?? "", site: hostOf(e.data.urls?.[0]), totp: !!e.data.totp, match: fits(e, page) });

// proposte di salvataggio: la pagina manda quello che e' stato inviato, la pagina successiva chiede se c'e' qualcosa da proporre
const KEEP = 180000;
const seen = new Map<number, { n: string; site: string; url: string; username: string; password: string; /** quella di prima, se la pagina l'ha chiesta */ old: string; nuova: boolean; at: number }>();
const forgetOld = () => { for (const [t, p] of seen) if (Date.now() - p.at > KEEP) seen.delete(t); };
// una password appena scritta non resta in memoria: scade da sola, e bloccando Safe sparisce subito
setInterval(forgetOld, 30000);
// bloccando spariscono le password in attesa. Fa eccezione solo una registrazione inviata quando Safe era gia' bloccata (vedi "visto")
let wasOpen = false;
safe.subscribe(() => { const now = safe.getState().phase === "open"; if (wasOpen && !now) { seen.clear(); jobs.clear(); once = false; clearTimeout(relock); } wasOpen = now; });

// "ribloccala appena ho finito": scelta nella finestrella di sblocco. Si richiude dopo aver riempito o salvato, e comunque dopo tre minuti
let once = false, relock: ReturnType<typeof setTimeout>;
const closeIn = (ms: number) => { if (!once) return; clearTimeout(relock); relock = setTimeout(() => void shut(), ms); };
async function shut() {
  // una voce appena salvata fa in tempo ad arrivare al server; senza rete resta cifrata qui e parte al prossimo sblocco
  for (let i = 0; i < 20 && once && safe.getState().pending && safe.getState().link === "online"; i++) await new Promise((r) => setTimeout(r, 500));
  if (once) safe.lock();
}
const unlocked = (m: Record<string, any>) => { clearTimeout(relock); if (m.finestra) store.set("subito", m.once ? "1" : null); once = !!m.once; closeIn(KEEP); };

/** Le finestrelle aperte: per quale pagina, e cosa c'era gia' scritto nel modulo. */
const jobs = new Map<string, { what: "sblocca" | "nuova"; impronta: boolean; url: string; tab?: number; frame?: number; username: string; password: string; nuova: boolean; at: number }>();
setInterval(() => { for (const [k, j] of jobs) if (Date.now() - j.at > 20 * 60000) jobs.delete(k); }, 60000);
const job = (id: unknown) => { const j = jobs.get(String(id)); if (!j) throw safe.fail(lang("Questa finestra è scaduta: riaprila dalla pagina.", "This window has expired: open it again from the page.")); return j; };
/** Quello che serve a disegnare la scheda: casseforti in cui si scrive, cartelle e aspetto. Niente chiavi, niente voci. */
const lend = () => { const s = safe.getState(), p = s.profile!, vaults = safe.writable().map((v) => ({ ...v, members: [] })), ids = new Set(vaults.map((v) => v.id)), only = <T,>(x?: Record<string, T>) => Object.fromEntries(Object.entries(x ?? {}).filter(([k]) => ids.has(k)));
  const paths = new Set([...s.items.values()].filter((e) => ids.has(e.vault) && e.data.folder && !e.data.trashedAt).map((e) => `${e.vault}\n${e.data.folder}`));
  const profile: Profile = { n: 0, vaults: {}, pins: {}, recovery: "", prefs: p.prefs, folders: only(p.folders), folderStyle: only(p.folderStyle) };
  return { vaults, profile, items: [...paths].map((x, i) => { const [vault, folder] = x.split("\n") as [string, string]; return { id: `cartella-${i}`, vault, rev: 0, pending: false, data: { type: "note", title: "", folder, createdAt: 0, updatedAt: 0 } } as Entry; }) }; };

/** url: la pagina (o il riquadro) che chiede; top: quella della scheda che la contiene */
/** Quali voci riguarda una password appena inviata. Una sola: si aggiorna quella. Piu' d'una: sceglie la persona. Nessuna: voce nuova. */
function targets(p: { url: string; username: string; password: string; old: string }): Entry[] | "gia" {
  const all = logins().filter((e) => fits(e, p.url)), mine = p.username ? all.filter((e) => e.data.username === p.username) : all;
  if (p.old !== p.password && p.old) { const was = mine.filter((e) => e.data.password === p.old); if (was.length) return was; }
  return mine.some((e) => e.data.password === p.password) ? "gia" : mine;
}

type From = { tab?: number; frame?: number; windowId?: number; url?: string; top?: string; page: boolean };
async function handle(m: Record<string, any>, f: From): Promise<unknown> {
  await started;
  if (!f.page) safe.touch();
  switch (m.op) {
    case "stato": return stato();
    case "collega": {
      if (f.page) throw new Error("no");
      let origin: string;
      try { const u = new URL(/^https?:\/\//i.test(m.server) ? m.server : `https://${m.server}`); origin = u.origin; } catch { throw safe.fail(lang("Indirizzo non valido.", "Invalid address.")); }
      if (!secure(origin)) throw safe.fail(lang("Serve un indirizzo https: su http chi è nella tua rete potrebbe leggere la sessione.", "An https address is needed: over http anyone on your network could read the session."));
      const r = await fetch(`${origin}/api/stato`, { cache: "no-store", credentials: "omit" }).then((x) => x.json()).catch(() => null);
      if (!r || typeof r.setup !== "boolean") throw safe.fail(lang("Lì non risponde un server Safe.", "No Safe server answers there."));
      store.set("server", origin); store.set("token", null); safe.remote.base = origin; safe.remote.token = null;
      await safe.boot(); return stato();
    }
    case "scollega": {
      if (f.page) throw new Error("no");
      await safe.logout(true).catch(() => {}); store.set("server", null); store.set("token", null); setTimeout(() => location.reload(), 50); return null;
    }
    case "accedi": {
      if (f.page) throw new Error("no");
      // la chiave segreta, oppure il link "aggiungi dispositivo" che la contiene
      let key = String(m.key ?? "").trim(), email = String(m.email ?? "").trim();
      const h = key.includes("#") ? new URLSearchParams(key.slice(key.indexOf("#") + 1)) : null;
      if (h?.get("chiave")) { key = h.get("chiave")!; email ||= h.get("email") ?? ""; }
      return { token: await safe.login(email, String(m.password ?? ""), key || null) };
    }
    case "codice": if (f.page) throw new Error("no"); await safe.loginCode(String(m.token), String(m.code)); return stato();
    case "sblocca": if (f.page) throw new Error("no"); await safe.unlock(String(m.password ?? "")); unlocked(m); return stato();
    // l'impronta (impronta.ts): qui arriva solo il segreto del chip, dalla finestra dell'estensione. Mai da una pagina.
    case "impronta": if (f.page) throw new Error("no"); return await safe.bioId();
    case "impronta-prova": if (f.page) throw new Error("no"); open(); await safe.bioCheck(String(m.password ?? "")); return null;
    case "impronta-salva": if (f.page) throw new Error("no"); open(); await safe.bioSave(String(m.password ?? ""), String(m.id), String(m.prf)); return null;
    case "impronta-togli": if (f.page) throw new Error("no"); open(); await safe.bioDrop(); return null;
    case "impronta-apri": if (f.page) throw new Error("no"); await safe.unlockBio(String(m.prf ?? "")); unlocked(m); return stato();
    case "blocca": safe.lock(); return stato();
    // ---------- la finestrella ----------
    case "finestra": {
      const page = f.page, url = page ? f.url : m.url, site = siteOf(url), p = page && m.n && f.tab !== undefined ? seen.get(f.tab) : undefined, what = m.what === "nuova" ? "nuova" : "sblocca";
      if (page && !site) return null;
      const id = crypto.randomUUID(), same = p && p.n === m.n && stessoSito(luogo(p.url), luogo(f.url)) ? p : undefined;
      if (same) seen.delete(f.tab!);
      jobs.set(id, { what, impronta: !!m.impronta && !!(await safe.bioId()), url: site ? new URL(same?.url ?? url!).origin : "", tab: page ? f.tab : typeof m.perTab === "number" ? m.perTab : undefined, frame: page ? f.frame : 0, username: String(same?.username ?? m.username ?? "").slice(0, 300), password: String(same?.password ?? m.password ?? "").slice(0, 1000), nuova: !!m.nuova, at: Date.now() });
      if (role === "bg") await apriFinestra(id, f.windowId, !!m.impronta);
      return id;
    }
    case "contesto": { if (f.page) throw new Error("no"); const j = job(m.id); return { what: j.what, site: siteOf(j.url), url: j.url, nuova: j.nuova, tab: j.tab, frame: j.frame, subito: store.get("subito") === "1", impronta: j.impronta } satisfies Contesto; }
    case "finestra-fine": if (f.page) throw new Error("no"); jobs.delete(String(m.id)); closeIn(1500); return null;
    case "scheda": {
      if (f.page) throw new Error("no");
      open(); const j = job(m.id), view = lend(), vault = view.vaults.find((v) => v.kind === "personal") ?? view.vaults[0];
      if (!vault) throw safe.fail(lang("Nessuna cassaforte in cui scrivere.", "No vault you can write to."));
      closeIn(20 * 60000); // si sta scrivendo: il blocco automatico normale resta
      const password = j.password || (j.nuova ? (await generate(genPrefs())).value : "");
      return { ...view, vault: vault.id, tab: j.tab, frame: j.frame, draft: { ...emptyItem("login"), title: siteOf(j.url), username: j.username, password, urls: [j.url] } };
    }
    case "scheda-salva": {
      if (f.page) throw new Error("no");
      open(); const v = safe.writable().find((x) => x.id === m.vault); if (!v) throw safe.fail(lang("Nessuna cassaforte in cui scrivere.", "No vault you can write to."));
      const id = await safe.save(v.id, null, m.data as Item); closeIn(6000); return id;
    }
    case "scheda-cartelle": if (f.page) throw new Error("no"); open(); await safe.saveProfile({ folders: { ...safe.getState().profile!.folders, ...m.folders }, folderStyle: { ...safe.getState().profile!.folderStyle, ...m.folderStyle } }); return lend().profile;
    case "scheda-icona": { if (f.page) throw new Error("no"); open(); const b = await safe.fetchIcon(String(m.url)), u = new Uint8Array(await b.arrayBuffer()); let s = ""; for (const x of u) s += String.fromCharCode(x); return { type: b.type, data: btoa(s) }; }
    case "voci": {
      if (safe.getState().phase !== "open") return { locked: true, rows: [], impronta: !!(await safe.bioId()) };
      const url = f.page ? f.url : m.url, q = String(m.q ?? "").trim();
      let list = logins();
      // una pagina vede solo le voci del suo sito
      if (f.page || !q) list = list.filter((e) => fits(e, url));
      if (q) list = list.filter((e) => matches(e.data, q));
      return { locked: false, rows: list.map((e) => row(e, url)).sort((a, b) => Number(b.match) - Number(a.match) || a.title.localeCompare(b.title)).slice(0, 50) };
    }
    case "riempi": {
      open(); const e = safe.getState().items.get(String(m.id));
      if (!e) throw safe.fail(lang("Voce non trovata.", "Item not found."));
      // per la pagina di un sito, solo le voci di quel sito
      if (f.page && !fits(e, f.url)) throw new Error("no");
      if (f.page) closeIn(m.solo ? 60000 : 1200); // solo l'email: la password la chiede la pagina dopo
      return { username: e.data.username ?? "", password: e.data.password ?? "" };
    }
    case "valore": {
      if (f.page) throw new Error("no");
      open(); const e = safe.getState().items.get(String(m.id)); if (!e) throw safe.fail(lang("Voce non trovata.", "Item not found."));
      if (m.field === "totp") { const o = parseOtp(e.data.totp ?? ""); if (!o) throw safe.fail("2FA"); return await otpCode(o); }
      return m.field === "username" ? e.data.username ?? "" : e.data.password ?? "";
    }
    case "genera": return (await generate(genPrefs())).value;
    case "visto": {
      if (!f.page || f.tab === undefined) return null;
      // a Safe bloccata si tiene solo una registrazione (una password nuova, che andrebbe persa), per tre minuti e solo in memoria;
      // un riquadro di un altro sito non puo' prendere il posto della pagina
      if ((safe.getState().phase !== "open" && !(safe.getState().phase === "locked" && m.nuova)) || !stessoSito(luogo(f.url), luogo(f.top))) return null;
      const site = siteOf(f.url), pw = String(m.password ?? "");
      if (site && pw) seen.set(f.tab, { n: crypto.randomUUID(), site, url: new URL(f.url!).origin, username: String(m.username ?? "").slice(0, 300), password: pw.slice(0, 1000), old: String(m.old ?? "").slice(0, 1000), nuova: !!m.nuova, at: Date.now() });
      return null;
    }
    case "proposta": {
      if (!f.page || f.tab === undefined) return null;
      forgetOld(); const p = seen.get(f.tab);
      const phase = safe.getState().phase;
      if (!p || !stessoSito(luogo(p.url), luogo(f.url))) return null;
      if (phase === "locked" && p.nuova) return { n: p.n, kind: p.old ? "aggiorna" : "salva", site: p.site, username: p.username, locked: true } satisfies Proposta;
      if (phase !== "open") return null;
      const to = targets(p); if (to === "gia") { seen.delete(f.tab!); return null; }
      if (to.length > 1) return { n: p.n, kind: "scegli", site: p.site, username: p.username, rows: to.slice(0, 20).map((e) => ({ id: e.id, title: e.data.title, username: e.data.username ?? "" })) } satisfies Proposta;
      const old = to[0];
      return (old ? { n: p.n, kind: "aggiorna", site: p.site, username: p.username, title: old.data.title } : { n: p.n, kind: "salva", site: p.site, username: p.username }) satisfies Proposta;
    }
    case "salva": {
      if (!f.page || f.tab === undefined) return null;
      const p = seen.get(f.tab);
      // si salva solo quello che la persona ha visto nella domanda, e solo se la pagina e' ancora di quel sito
      if (!p || p.n !== m.n || !stessoSito(luogo(p.url), luogo(f.url))) { if (m.choice === "no") return null; throw safe.fail(lang("La pagina è cambiata: accedi di nuovo per salvare.", "The page has changed: sign in again to save.")); }
      if (m.choice !== "no") open();
      const to = m.choice === "no" ? [] : targets(p), old = to === "gia" ? undefined : to.length > 1 ? to.find((e) => e.id === m.id) : to[0];
      if (to !== "gia" && to.length > 1 && !old) throw safe.fail(lang("Scegli quale voce aggiornare.", "Choose which item to update."));
      seen.delete(f.tab!); if (m.choice === "no") return null;
      closeIn(1500);
      if (to === "gia") return "aggiornata";
      if (old) { await safe.save(old.vault, old.id, { ...old.data, password: p.password }, old); return "aggiornata"; }
      const vault = safe.writable().find((v) => v.kind === "personal") ?? safe.writable()[0];
      if (!vault) throw safe.fail(lang("Nessuna cassaforte in cui scrivere.", "No vault you can write to."));
      await safe.save(vault.id, null, { ...emptyItem("login"), title: p.site, username: p.username, password: p.password, urls: [p.url] });
      return "salvata";
    }
    default: throw safe.fail("?");
  }
}

api.runtime.onMessage.addListener((m: any, sender: any, reply: (r: unknown) => void) => {
  if (m?.to !== role) return;
  // su Chrome un messaggio "to: host" arriva qui anche da dentro una pagina, saltando il service worker che scrive scheda e indirizzo
  // di chi chiede: vale solo se viene dal service worker, che non ha una scheda (23/12/2026)
  if (role === "host" && (sender.tab || !interno(sender))) return;
  // dal service worker di Chrome arrivano "tab", "url" e "page" di chi ha chiesto; altrove li dice il mittente
  const f: From = role === "host" ? { tab: m.page ? m.tab : undefined, frame: m.frame, url: m.url, top: m.top, page: !!m.page } : (() => { const page = !interno(sender); return { tab: sender.tab?.id, frame: sender.frameId, windowId: sender.tab?.windowId, url: page ? indirizzo(sender) : m.url, top: page ? (sender.frameId === 0 ? sender.url : sender.tab?.url) : undefined, page }; })();
  handle(m, f).then((value) => reply({ value }), (e) => reply({ error: e instanceof Error && e.message === "no" ? "no" : safe.message(e) }));
  return true;
});
