// Il motore di Safe dentro l'estensione: lo stesso della web app (cifratura, sincronizzazione, blocco automatico), collegato al
// server della persona. Gira nel documento offscreen su Chrome, nella pagina di sfondo su Firefox e Safari. Le password escono
// da qui solo verso il popup, o verso la pagina di un sito che corrisponde alla voce.
import * as safe from "../../web/src/engine.ts";
import { emptyItem, generate, genPrefs, host as hostOf, matches, otpCode, parseOtp } from "../../web/src/util.ts";
import { luogo, stessoSito, vale } from "../../web/src/siti.ts";
import type { Entry } from "../../web/src/types.ts";
import { api, type Proposta, type Riga, type Stato } from "./msg.ts";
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
const seen = new Map<number, { n: string; site: string; url: string; username: string; password: string; at: number }>();
const forgetOld = () => { for (const [t, p] of seen) if (Date.now() - p.at > KEEP) seen.delete(t); };
// una password appena scritta non resta in memoria: scade da sola, e bloccando Safe sparisce subito
setInterval(forgetOld, 30000);
safe.subscribe(() => { if (safe.getState().phase !== "open") seen.clear(); });

/** url: la pagina (o il riquadro) che chiede; top: quella della scheda che la contiene */
type From = { tab?: number; url?: string; top?: string; page: boolean };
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
    case "sblocca": if (f.page) throw new Error("no"); await safe.unlock(String(m.password ?? "")); return stato();
    // l'impronta (impronta.ts): qui arriva solo il segreto del chip, dalla finestra dell'estensione. Mai da una pagina.
    case "impronta": if (f.page) throw new Error("no"); return await safe.bioId();
    case "impronta-prova": if (f.page) throw new Error("no"); open(); await safe.bioCheck(String(m.password ?? "")); return null;
    case "impronta-salva": if (f.page) throw new Error("no"); open(); await safe.bioSave(String(m.password ?? ""), String(m.id), String(m.prf)); return null;
    case "impronta-togli": if (f.page) throw new Error("no"); open(); await safe.bioDrop(); return null;
    case "impronta-apri": if (f.page) throw new Error("no"); await safe.unlockBio(String(m.prf ?? "")); return stato();
    case "blocca": safe.lock(); return stato();
    case "voci": {
      if (safe.getState().phase !== "open") return { locked: true, rows: [] };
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
      // a Safe bloccata non si tiene niente; un riquadro di un altro sito non puo' prendere il posto della pagina
      if (safe.getState().phase !== "open" || !stessoSito(luogo(f.url), luogo(f.top))) return null;
      const site = siteOf(f.url), pw = String(m.password ?? "");
      if (site && pw) seen.set(f.tab, { n: crypto.randomUUID(), site, url: new URL(f.url!).origin, username: String(m.username ?? "").slice(0, 300), password: pw.slice(0, 1000), at: Date.now() });
      return null;
    }
    case "proposta": {
      if (!f.page || f.tab === undefined) return null;
      forgetOld(); const p = seen.get(f.tab);
      if (!p || safe.getState().phase !== "open" || !stessoSito(luogo(p.url), luogo(f.url))) return null;
      const same = logins().filter((e) => fits(e, p.url));
      if (same.some((e) => e.data.password === p.password && (!p.username || e.data.username === p.username))) { seen.delete(f.tab!); return null; }
      const old = same.find((e) => p.username && e.data.username === p.username) ?? (same.length === 1 && !p.username ? same[0] : undefined);
      return (old ? { n: p.n, kind: "aggiorna", site: p.site, username: p.username, title: old.data.title } : { n: p.n, kind: "salva", site: p.site, username: p.username }) satisfies Proposta;
    }
    case "salva": {
      if (!f.page || f.tab === undefined) return null;
      const p = seen.get(f.tab);
      // si salva solo quello che la persona ha visto nella domanda, e solo se la pagina e' ancora di quel sito
      if (!p || p.n !== m.n || !stessoSito(luogo(p.url), luogo(f.url))) { if (m.choice === "no") return null; throw safe.fail(lang("La pagina è cambiata: accedi di nuovo per salvare.", "The page has changed: sign in again to save.")); }
      seen.delete(f.tab!); if (m.choice === "no") return null;
      open();
      const same = logins().filter((e) => fits(e, p.url)), old = same.find((e) => p.username && e.data.username === p.username) ?? (same.length === 1 && !p.username ? same[0] : undefined);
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
  // dal service worker di Chrome arrivano "tab", "url" e "page" di chi ha chiesto; altrove li dice il mittente
  const f: From = role === "host" ? { tab: m.tab, url: m.url, top: m.top, page: !!m.page } : (() => { const page = !!sender.tab && !String(sender.url ?? "").startsWith(api.runtime.getURL("")); return { tab: sender.tab?.id, url: page ? sender.url ?? sender.tab?.url : m.url, top: page ? (sender.frameId === 0 ? sender.url : sender.tab?.url) : undefined, page }; })();
  handle(m, f).then((value) => reply({ value }), (e) => reply({ error: e instanceof Error && e.message === "no" ? "no" : safe.message(e) }));
  return true;
});
