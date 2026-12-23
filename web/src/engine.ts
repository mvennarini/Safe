// Motore dell'app: chiavi in memoria, copia locale, sincronizzazione. L'interfaccia legge lo stato e chiama le azioni.
import { DEFAULT_DAYS, goesAt, isDue } from "./trash.ts";
import * as c from "../../core/crypto.ts";
import type { Bytes } from "../../core/crypto.ts";
import { follow, readRoster, writeRoster, type Link, type Member } from "../../core/roster.ts";
import ArgonUrl from "./argon.worker.ts?worker&url";
import { scriptUrl } from "./trust.ts";
import * as db from "./local.ts";
import * as pk from "./passkey.ts";
import { t } from "./i18n.ts";
import { APP, LOCAL, native, publicOrigin } from "./app.ts";
import type { Attachment, Entry, Item, Offer, Person, Prefs, Profile, RawItem, RawMe, RawPerson, RawVault, Role, Vault } from "./types.ts";
import { fitSeal } from "./voci.ts";

export type Phase = "boot" | "setup" | "register" | "login" | "locked" | "open";
export interface Invite { token: string; admin: string; adminHash: string; recovery: string }
export interface State {
  phase: Phase; link: "online" | "offline" | "login"; syncing: boolean; pending: number; me: RawMe | null; people: Person[]; vaults: Vault[]; offers: Offer[]; items: Map<string, Entry>; profile: Profile | null;
  alerts: string[]; device: Device | null; invite: Invite | null; prefill: { email: string; key: string } | null; update: boolean;
  /** avvisi sull'account visti dal server (accessi, tentativi falliti, dispositivi); seen: fin dove sono stati letti */
  notices: { seen: number; list: Notice[] };
  /** il server risponde ma non ha nessun account: e' nuovo, o ha perso i dati */
  empty: boolean;
  /** gli allegati tenuti anche qui; null finche' non si e' guardato */
  copy: { files: number; here: number } | null;
  /** ricostruzione del server: iscrizione da finire (reg), poi quante cose restano da caricare */
  rebuild: { reg: Registration | null; left: number; error: string | null } | null;
}
export interface Notice { id: number; at: number; kind: string; ip: string; detail: string | null; device: string | null }
export interface Device { userId: string; email: string; name: string; secretKey: string }
interface Outgoing { id: string; vault: string; baseRev: number; stamp: string; box: string | null; /** l'id era gia' preso sul server */ taken?: boolean }

const PREFS: Prefs = { autoLock: 5, clearClipboard: 30 };
let state: State = { phase: "boot", link: "offline", syncing: false, pending: 0, me: null, people: [], vaults: [], offers: [], items: new Map(), profile: null, alerts: [], device: null, invite: null, prefill: null, update: false, notices: { seen: 0, list: [] }, empty: false, copy: null, rebuild: null };
const subs = new Set<() => void>();
export const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const getState = () => state;
export const patch = (p: Partial<State>) => { state = { ...state, ...p }; for (const f of subs) f(); };

// Le chiavi stanno solo qui, e solo finche' l'app e' aperta e sbloccata.
let keys: { account: Bytes; id: c.Identity; vaults: Map<string, { version: number; key: Bytes }> } | null = null;

// ---------- rete ----------
export class ApiError extends Error { status: number; code: string; data: any; constructor(status: number, data: any) { super(data?.error ?? "rete"); this.status = status; this.code = data?.error ?? "rete"; this.data = data; } }
let confirmer: (() => Promise<boolean>) | null = null;
export const setConfirmer = (f: typeof confirmer) => { confirmer = f; };

// ---------- estensione per i browser ----------
// Il server e' altrove (base) e la sessione viaggia nell'intestazione X-Safe-Sessione invece che in un cookie; keep la conserva.
export const remote: { base: string; token: string | null; keep: (t: string | null) => void } = { base: "", token: null, keep: () => {} };
const net = (headers: Record<string, string> = {}): RequestInit => (remote.base ? { credentials: "omit", headers: { ...headers, ...(remote.token ? { "X-Safe-Sessione": remote.token } : {}) } } : { credentials: "same-origin", headers });
const took = (data: any) => { if (remote.base && data && "sessione" in data) { remote.token = data.sessione; remote.keep(remote.token); } };

/** Un percorso fatto anche con id letti da dati altrui: niente "..", "%2e" o "\\", che il browser risolverebbe in un'altra operazione. */
const plainPath = (path: string) => { if (!/^(\/[\w-]+)+(\?|$)/.test(path)) throw new ApiError(400, { error: "id" }); return path; };
export async function call<T = any>(method: string, path: string, body?: unknown, again = true): Promise<T> {
  plainPath(path);
  let r: Response;
  try {
    r = await fetch(`${remote.base}/api${path}`, { method, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(path.startsWith("/sync") || /\/chiav[ei]$/.test(path) ? 120000 : 15000), ...(method === "GET" ? net() : { ...net({ "Content-Type": "application/json" }), body: JSON.stringify(body ?? {}) }) });
  } catch { throw new ApiError(0, { error: "rete" }); }
  // un proxy o una pagina di accesso Wi-Fi possono rispondere al posto del server: senza JSON e' come essere offline
  if (!(r.headers.get("content-type") ?? "").includes("application/json")) throw new ApiError(0, { error: "rete" });
  const data = await r.json(); took(data);
  if (r.ok) return data;
  if (r.status === 403 && data.error === "conferma" && again && confirmer) { if (await confirmer()) return call(method, path, body, false); throw new ApiError(403, { error: "annullato" }); }
  throw new ApiError(r.status, data);
}
export function message(e: unknown): string {
  if (e instanceof c.CryptoError) return t("Dati o codice non validi.", "Invalid data or code.");
  if (!(e instanceof ApiError)) { if (e instanceof DOMException && (e.name === "NotAllowedError" || e.name === "AbortError")) return t("Operazione annullata.", "Cancelled."); if (e instanceof Error && e.name === "Msg") return e.message; console.error(e); return t("Qualcosa non ha funzionato. Riprova.", "Something went wrong. Try again."); }
  const m: Record<string, string> = {
    rete: t("Il server non risponde. Controlla la rete o la VPN e riprova.", "The server is not responding. Check your network or VPN and try again."),
    credenziali: t("Password o chiave segreta non corretta.", "Wrong password or secret key."), codice: t("Codice non corretto o gia' usato.", "Wrong or already used code.").replace("gia'", "già"),
    attendi: t(`Troppi tentativi. Riprova fra ${e.data?.secondi ?? 60} secondi.`, `Too many attempts. Try again in ${e.data?.secondi ?? 60} seconds.`),
    sospeso: t("Questo account è sospeso. Chiedi all'amministratore.", "This account is suspended. Ask the administrator."), scaduto: t("È passato troppo tempo. Ricomincia da capo.", "This took too long. Start again."),
    invito: t("L'invito è scaduto o già usato. Chiedine uno nuovo.", "The invite has expired or was already used. Ask for a new one."), email_usata: t("C'è già un account con questa email.", "An account with this email already exists."),
    origine: t("L'indirizzo che stai usando non è quello configurato in SAFE_URL.", "The address you are using is not the one set in SAFE_URL."), passkey: t("Passkey non riconosciuta da questo Safe.", "This Safe does not recognise the passkey."),
    ultimo_admin: t("Serve almeno un altro amministratore attivo.", "At least one other active administrator is needed."), permesso: t("Non hai il permesso per farlo.", "You are not allowed to do this."), annullato: t("Operazione annullata.", "Cancelled."),
    chiave: t("La cassaforte si sta aggiornando. Riprova fra poco.", "The vault is updating. Try again shortly."), conflitto: t("Qualcosa è cambiato nel frattempo. Riprova.", "Something changed in the meantime. Try again."), accesso: t("Devi accedere di nuovo.", "You need to sign in again."),
    spazio: t("Lo spazio della cassaforte è finito.", "The vault is out of space."), troppi_inviti: t("Questa persona ha troppe condivisioni in attesa.", "This person has too many pending shares."), occupato: t("Il server è occupato. Riprova fra poco.", "The server is busy. Try again shortly."),
    troppe_passkey: t("Hai già 30 passkey: togline una.", "You already have 30 passkeys: remove one."), troppe_casseforti: t("Hai raggiunto il numero massimo di casseforti.", "You have reached the maximum number of vaults."),
    cartella: t("Prima smetti di usare la cartella sincronizzata.", "Stop using the synced folder first."),
    ultimo_proprietario: t("Prima nomina un altro proprietario.", "Name another owner first."),
    troppo_grande: t("Contenuto troppo grande.", "Content too large."), te_stesso: t("Per la tua password usa le Impostazioni.", "For your own password, use Settings."),
    voce_assente: t("La voce non è ancora arrivata al server. Riprova fra poco.", "The item has not reached the server yet. Try again shortly."), spazio_file: t("Lo spazio per gli allegati è finito.", "There is no more room for attachments."),
    troppi_file: t("Questa voce ha già troppi allegati.", "This item already has too many attachments."), troppi_link: t("Hai già troppi link attivi: revocane qualcuno.", "You already have too many active links: revoke some."),
    link_assente: t("Questo link non esiste o è stato revocato.", "This link does not exist or was revoked."), link_scaduto: t("Questo link è scaduto: il contenuto è stato cancellato.", "This link has expired: its content was deleted."),
    link_esaurito: t("Questo link è già stato aperto il numero massimo di volte: il contenuto è stato cancellato.", "This link has already been opened the maximum number of times: its content was deleted."),
    link_password: t("Password non corretta.", "Wrong password."), link_chiave: t("Il link non è completo o è stato modificato: chiedine uno nuovo a chi te l'ha mandato.", "The link is incomplete or was changed: ask the sender for a new one."),
    viaggio: t("In modalità viaggio non si cambia cosa nascondere: prima disattivala.", "You cannot change what is hidden while in travel mode: turn it off first."), personale: t("La cassaforte Personale non si può nascondere.", "The Personal vault cannot be hidden."),
    servizio_esterno: t("Il servizio delle password violate non risponde. Riprova più tardi.", "The breached passwords service is not responding. Try again later."),
    indirizzo: t("Questo indirizzo non si può usare: solo siti pubblici, su http o https.", "This address cannot be used: public websites only, over http or https."), icona: t("Nessuna icona trovata per questo sito.", "No icon found for this site."),
    immagine: t("Lì non c'è un'immagine utilizzabile.", "There is no usable image there."), byte: t("Contenuto non valido.", "Invalid content."),
  };
  return m[e.code] ?? t("Qualcosa non ha funzionato. Riprova.", "Something went wrong. Try again.");
}
export const fail = (m: string) => Object.assign(new Error(m), { name: "Msg" });

const argon: c.Argon = (password, salt, kdf) => new Promise((ok, no) => {
  const w = new Worker(scriptUrl(ArgonUrl), { type: "module" });
  w.onmessage = (e) => { w.terminate(); if (e.data.out) ok(new Uint8Array(e.data.out)); else no(new Error(e.data.error)); };
  w.onerror = (e) => { w.terminate(); no(new Error(e.message || "argon")); };
  w.postMessage({ password, salt, kdf });
});
const deviceName = () => {
  const u = navigator.userAgent, os = /iPhone/.test(u) ? "iPhone" : /iPad/.test(u) ? "iPad" : /Android/.test(u) ? "Android" : /Mac/.test(u) ? (navigator.maxTouchPoints > 1 ? "iPad" : "Mac") : /Windows/.test(u) ? "Windows" : /Linux/.test(u) ? "Linux" : "?";
  const br = /Edg\//.test(u) ? "Edge" : /Firefox\//.test(u) ? "Firefox" : /Chrome\//.test(u) ? "Chromium" : /Safari\//.test(u) ? "Safari" : "browser";
  return remote.base ? `${os}, ${t(`estensione ${br}`, `${br} extension`)}` : `${os}, ${br}`;
};

// ---------- contesti: ogni blocco vale in un posto solo ----------
const X = {
  account: (u: string, how: "password" | "passkey" | "kit" | "estensione") => `conto|${u}|${how}`, secret: (u: string) => `segreta|${u}`, private: (u: string) => `privato|${u}`, profile: (u: string) => `profilo|${u}`,
  recover: (u: string) => `recupero|${u}`, share: (u: string) => `quota|${u}`, item: (v: string, i: string) => `voce|${v}|${i}`, meta: (v: string) => `cassaforte-meta|${v}`, out: (i: string, v: string) => `uscita|${v}|${i}`, outOld: (i: string) => `uscita|${i}`,
  file: (f: string) => `allegato|${f}`, rescue: (u: string) => `ricostruzione|${u}`, view: (u: string) => `vista|${u}`, link: (l: string) => `link|${l}`, linkLabel: (u: string, l: string) => `link-etichetta|${u}|${l}`,
};
const uuid = () => crypto.randomUUID();
const hashes = new Map<string, Promise<string>>();
const hashOf = (p: c.PublicId) => { const k = p.ecdh + p.kem + p.ecdsa + p.dsa; let h = hashes.get(k); if (!h) hashes.set(k, (h = c.idHash(p))); return h; };
/** Non si cancellano in silenzio modifiche che il server non ha ancora. */
async function guardPending(next?: string) {
  const d = await db.get<Device>("device"), n = (await db.all("outbox")).length;
  if (d && n && d.userId !== next) throw fail(t(`Su questo dispositivo ${d.email} ha ${n} modifiche non ancora sincronizzate. Prima rientra con quell'account, o esci da lì.`, `On this device ${d.email} has ${n} changes not yet synced. Sign in with that account first, or sign out there.`));
}

async function makeCredentials(userId: string, password: string, secret: Bytes, account: Bytes) {
  const salt = c.random(32), k = await c.passwordKeys(argon, password, secret, salt, c.KDF);
  return { salt: c.b64(salt), kdf: c.KDF, auth: c.b64(k.auth), accountBox: c.b64(await c.seal(k.wrap, X.account(userId, "password"), account)), secretBox: c.b64(await c.seal(account, X.secret(userId), secret)) };
}

// ---------- avvio ----------
export async function boot() {
  const h = new URLSearchParams(location.hash.slice(1)), inv = h.get("invito")?.split("."), key = h.get("chiave");
  // i segreti nell'indirizzo si tolgono subito dalla barra e dalla cronologia
  if (inv || key) history.replaceState(null, "", "/");
  const invite = inv?.length === 4 ? { token: inv[0], admin: inv[1], adminHash: inv[2], recovery: inv[3] } : null;
  const prefill = key ? { key, email: h.get("email") ?? "" } : null;
  const device = (await db.get<Device>("device")) ?? null;
  if (device && !invite) { void navigator.storage?.persist?.(); if (await resume()) return; patch({ phase: "locked", device, prefill }); return; }
  let setup = false, link: State["link"] = "offline";
  try { setup = (await call("GET", "/stato")).setup; link = "online"; } catch { /* resta offline */ }
  patch({ phase: setup ? "setup" : invite ? "register" : "login", link, device, invite, prefill });
}

// ---------- iscrizione ----------
/** Nell'app c'e' una persona sola: l'email serve solo al server, che la vuole, e non esce mai dal Mac. */
export const APP_EMAIL = "mac@safe.locale";
export interface Registration { token: string; userId: string; role: "admin" | "user"; totp: string; otpauth: string; recoveryPub: c.PublicId | null; email: string; name: string; password: string }
/** Il resto di una ricostruzione vale solo per l'account che l'ha cominciata. */
async function guardRescue(next?: string) {
  const r = await db.get<{ user: string }>("ricostruzione");
  if (r && r.user !== next) throw fail(t("Su questo dispositivo c'è una ricostruzione del server da finire: rientra con quell'account, altrimenti le voci andrebbero perse.", "This device has a server rebuild to finish: sign in with that account, or its items would be lost."));
}
export async function registerBegin(a: { code?: string; email: string; name: string; password: string }): Promise<Registration> {
  await guardPending(); await guardRescue();
  // un'iscrizione nuova cancella la copia che c'e' qui: se il server si e' rotto potrebbe essere l'unica
  const was = await db.get<Device>("device");
  if (was && !LOCAL && (await db.all("items")).length) throw fail(t(`Su questo dispositivo c'è ancora la copia di ${was.email}. Ricarica la pagina e sblocca Safe: per portare le voci su un server nuovo usa Impostazioni, I tuoi dati, "Ricostruisci il server" (l'invito si incolla lì). Se invece non ti serve più, esci da quell'account.`, `This device still has ${was.email}'s copy. Reload the page and unlock Safe: to bring the items to a new server use Settings, Your data, "Rebuild the server" (paste the invite there). If you no longer need it, sign out of that account.`));
  const email = LOCAL ? APP_EMAIL : a.email;
  const r = await call("POST", "/registrazione", { code: a.code, invite: state.invite?.token, email });
  return { ...r, email: email.trim().toLowerCase(), name: a.name.trim(), password: a.password };
}
let prepared: { token: string; body: any; kit: string | null; account: Bytes } | null = null;
export async function registerFinish(r: Registration, code: string): Promise<{ codes: string[]; secretKey: string; kit: string | null }> {
  if (prepared?.token !== r.token) {
    const account = c.random(32), secret = c.random(32), me = await c.newIdentity(), vault = uuid(), vaultKey = c.random(32);
    let recoveryPub = r.recoveryPub, recovery = null, kit: string | null = null, kitBody = null;
    const pins: Profile["pins"] = {};
    if (!state.invite && r.role === "admin" && !recoveryPub) {
      const rec = await c.newIdentity(); recoveryPub = rec.pub;
      recovery = { publicId: rec.pub, share: await c.sealTo(me.pub, X.share(r.userId), c.utf8(rec.stored)) };
      const k = c.random(32); kit = await c.toCode(k);
      const kk = await c.secretKeys(k, "kit"); kitBody = { auth: c.b64(kk.auth), box: c.b64(await c.seal(kk.wrap, X.account(r.userId, "kit"), account)) };
    } else {
      // la chiave di recupero deve essere quella scritta nell'invito, non una scelta dal server
      if (!state.invite || !recoveryPub || (await c.idHash(recoveryPub)) !== state.invite.recovery) throw fail(t("L'invito non corrisponde a questo server. Non continuare e avvisa chi te l'ha mandato.", "The invite does not match this server. Stop here and tell whoever sent it."));
      pins[state.invite.admin] = state.invite.adminHash;
    }
    const profile: Profile = { ...rescue?.profile(vault), n: 1, vaults: {}, pins, recovery: await c.idHash(recoveryPub!), prefs: rescue?.prefs ?? PREFS };
    prepared = {
      token: r.token, kit, account, body: {
        token: r.token, name: r.name, device: deviceName(), ...(await makeCredentials(r.userId, r.password, secret, account)), publicId: me.pub,
        privateBox: c.b64(await c.seal(account, X.private(r.userId), c.utf8(me.stored))), recoveryBox: await c.sealTo(recoveryPub!, X.recover(r.userId), account), recovery, kit: kitBody,
        profileBox: await c.sealJson(account, X.profile(r.userId), profile),
        vault: { id: vault, meta: await c.sealJson(vaultKey, X.meta(vault), { name: "", color: 0 }), box: await c.grantKey(vault, 1, r.userId, me.pub, vaultKey), roster: await writeRoster(me, r.userId, null, { vault, version: 1, key: await c.keyTag(vault, vaultKey), members: [{ id: r.userId, hash: await c.idHash(me.pub), role: "owner" }] }) },
      },
    };
  }
  const p = prepared, out = await call("POST", "/registrazione/fine", { ...p.body, code });
  const secretBytes = await c.open(p.account, X.secret(out.me.id), c.unb64(out.me.secretBox)), secretKey = await c.toCode(secretBytes);
  if (rescue) {
    // l'account nuovo prende il posto della copia vecchia in un colpo solo, con dentro tutto cio' che resta da caricare:
    // da qui in poi si puo' chiudere l'app in qualsiasi momento e si riprende con la password
    const device: Device = { userId: out.me.id, email: out.me.email, name: out.me.name, secretKey: c.b64(secretBytes) };
    await db.restart({ device, me: out.me, ricostruzione: { user: out.me.id, box: await c.sealJson(p.account, X.rescue(out.me.id), rescue.todo) } });
    rescue = null; patch({ device });
    if (APP) await native("touchid-togli").catch(() => {}); // apriva l'account di prima
  } else await db.wipe();
  pendingOpen = { me: out.me, account: p.account };
  prepared = null;
  return { codes: out.codes, secretKey, kit: p.kit };
}
let pendingOpen: { me: RawMe; account: Bytes } | null = null;
/** Si entra dopo aver salvato i codici: prima, chiudere la pagina vorrebbe dire perderli senza saperlo. */
export async function enter() { if (pendingOpen) { const p = pendingOpen; pendingOpen = null; patch({ invite: null, prefill: null, rebuild: null }); await openWith(p.me, p.account); } }

// ---------- accesso ----------
export async function login(email: string, password: string, secretCode: string | null): Promise<string> {
  const b = await call("POST", "/accesso/inizio", { email });
  const secret = secretCode ? await c.fromCode(secretCode) : state.device?.email === email.trim().toLowerCase() ? c.unb64(state.device.secretKey) : null;
  if (!secret) throw fail(t("Serve la chiave segreta.", "The secret key is needed."));
  const k = await c.passwordKeys(argon, password, secret, c.unb64(b.salt), b.kdf);
  const { token } = await call("POST", "/accesso", { email, auth: c.b64(k.auth) });
  loginWrap = k.wrap;
  return token;
}
let loginWrap: Bytes | null = null;
/** Nell'app (un Mac nuovo della cartella, o dopo essere usciti): niente server da convincere, le scatole si aprono qui. */
export async function loginApp(password: string, secretCode: string | null) {
  const { me } = (await call("GET", "/io")) as { me: RawMe };
  const secret = secretCode ? await c.fromCode(secretCode) : state.device?.userId === me.id ? c.unb64(state.device.secretKey) : null;
  if (!secret) throw fail(t("Serve la chiave segreta.", "The secret key is needed."));
  await openWith(me, await unwrap(me, password, secret));
}
/** Touch ID nell'app: la chiave dell'account la tiene l'app, cifrata con una chiave del Secure Enclave che si usa solo con l'impronta. */
export const touchIdReady = async () => { const me = await db.get<RawMe>("me"); return !!(APP?.touchId && me && (await native<boolean>("touchid-stato", { user: me.id }).catch(() => false))); };
export async function unlockTouchId() {
  const me = await db.get<RawMe>("me"); if (!me) throw new ApiError(401, { error: "accesso" });
  let k: string;
  // annullare non e' un errore: si resta sulla password senza messaggi
  try { k = await native<string>("touchid-apri", { user: me.id }); } catch (e) { const m = e instanceof Error ? e.message : ""; throw fail(/SAFE_ANNULLATO|annullat/i.test(m) ? "" : m || t("Touch ID non ha funzionato.", "Touch ID did not work.")); }
  // la chiave che torna deve aprire davvero questo account: openWith controlla la chiave privata contro quella pubblica
  await openWith(me, c.unb64(k));
}
export async function setTouchId(on: boolean) {
  if (on) { await native("touchid-salva", { user: state.me!.id, key: c.b64(keys!.account) }); localStorage.removeItem("volto-no"); } else { await native("touchid-togli"); localStorage.setItem("volto-no", "1"); } // tolto apposta: non si ripropone (vedi comodo.tsx)
}
export async function loginCode(token: string, code: string) {
  const { me } = await call("POST", "/accesso/codice", { token, code, device: deviceName() });
  const account = await c.open(loginWrap!, X.account(me.id, "password"), c.unb64(me.accountBox)); loginWrap = null;
  await openWith(me, account);
}
/** Torna false se la passkey ha fatto accedere ma non sa aprire: allora serve anche la password. */
export async function loginPasskey(): Promise<boolean> {
  const { options, token } = await call("POST", "/passkey/accesso"), a = await pk.request(options);
  const { me, passkey } = await call("POST", "/passkey/accesso/fine", { token, response: a.response, device: deviceName() });
  const box = (me as RawMe).passkeys.find((p) => p.id === passkey)?.accountBox;
  if (!a.prf || !box) { half = me; return false; }
  await openWith(me, await c.open((await c.secretKeys(a.prf, "passkey")).wrap, X.account(me.id, "passkey"), c.unb64(box)));
  return true;
}
let half: RawMe | null = null;
export async function finishPasskey(password: string, secretCode: string | null) {
  const me = half!, secret = secretCode ? await c.fromCode(secretCode) : state.device?.userId === me.id ? c.unb64(state.device.secretKey) : null;
  if (!secret) throw fail(t("Serve la chiave segreta.", "The secret key is needed."));
  await openWith(me, await unwrap(me, password, secret)); half = null;
}
async function unwrap(me: RawMe, password: string, secret: Bytes) {
  const k = await c.passwordKeys(argon, password, secret, c.unb64(me.salt), me.kdf);
  try { return await c.open(k.wrap, X.account(me.id, "password"), c.unb64(me.accountBox)); } catch { throw new ApiError(403, { error: "credenziali" }); }
}
export async function unlock(password: string) {
  const me = await db.get<RawMe>("me"), d = state.device;
  if (!me || !d) throw new ApiError(401, { error: "accesso" });
  await openWith(me, await unwrap(me, password, c.unb64(d.secretKey)));
}
/** Le regole sono diventate piu' severe: chi ha una password principale che oggi non passerebbe lo viene a sapere. */
export function weakMaster() { care.set("password", t("La tua password principale si può indovinare se qualcuno ruba questo dispositivo. Cambiala in Impostazioni con quattro o cinque parole a caso.", "Your master password could be guessed if someone steals this device. Change it in Settings to four or five random words.")); if (state.phase === "open") patch({ alerts: [...new Set([...state.alerts, care.get("password")!])] }); }
export async function unlockPasskey() {
  const me = await db.get<RawMe>("me");
  const usable = me?.passkeys.filter((p) => p.accountBox) ?? [];
  if (!me || !usable.length) throw fail(t("Nessuna passkey salvata per aprire Safe.", "No passkey saved to open Safe."));
  const a = await pk.local(usable), box = usable.find((p) => p.id === a.id)?.accountBox;
  if (!a.prf || !box) throw fail(t("Questa passkey non può aprire Safe qui. Usa la password.", "This passkey cannot open Safe here. Use your password."));
  await openWith(me, await c.open((await c.secretKeys(a.prf, "passkey")).wrap, X.account(me.id, "passkey"), c.unb64(box)));
}
export const canUnlockPasskey = async () => pk.supported() && !!(await db.get<RawMe>("me"))?.passkeys.some((p) => p.accountBox);

// ---------- impronta nell'estensione (extension/src/impronta.ts) ----------
// Sta in "kv": sparisce con tutto il resto quando si esce, quando il dispositivo viene scollegato e quando si cambiano le chiavi.
interface Bio { id: string; box: string }
export const bioId = async () => (await db.get<Bio>("bio"))?.id ?? null;
/** Attivarla chiede la password: chi trova Safe aperta non deve potersi preparare un ingresso per dopo. */
export async function bioCheck(password: string) {
  const me = await db.get<RawMe>("me"); if (!me || !keys || !state.device) throw new ApiError(401, { error: "accesso" });
  const k = await unwrap(me, password, c.unb64(state.device.secretKey)); if (c.b64(k) !== c.b64(keys.account)) throw new ApiError(403, { error: "credenziali" });
  return { me, account: k };
}
const bioSecret = (prf: string) => { const b = c.unb64(prf); if (b.length !== 32) throw fail(t("Questo dispositivo non può aprire Safe con l'impronta. Usa la password.", "This device cannot open Safe with your fingerprint. Use your password.")); return b; };
export async function bioSave(password: string, id: string, prf: string) {
  const s = bioSecret(prf), { me, account } = await bioCheck(password);
  await db.set("bio", { id, box: c.b64(await c.seal((await c.secretKeys(s, "passkey")).wrap, X.account(me.id, "estensione"), account)) } satisfies Bio);
}
export const bioDrop = () => db.write((s) => { s("kv").delete("bio"); });
export async function unlockBio(prf: string) {
  const s = bioSecret(prf), me = await db.get<RawMe>("me"), b = await db.get<Bio>("bio"); if (!me || !b) throw new ApiError(401, { error: "accesso" });
  let account: Bytes; try { account = await c.open((await c.secretKeys(s, "passkey")).wrap, X.account(me.id, "estensione"), c.unb64(b.box)); } catch { throw fail(t("L'impronta non apre più Safe qui. Usa la password e riattivala.", "Your fingerprint no longer opens Safe here. Use your password and turn it on again.")); }
  await openWith(me, account);
}

async function openWith(me: RawMe, account: Bytes) {
  const id = await c.loadIdentity(c.text(await c.open(account, X.private(me.id), c.unb64(me.privateBox))));
  if ((await c.idHash(id.pub)) !== (await c.idHash(me.publicId))) throw fail(t("Il server mostra una chiave diversa dalla tua. Non continuare e avvisa l'amministratore.", "The server shows a key that is not yours. Stop here and tell the administrator."));
  await guardPending(me.id); await guardRescue(me.id);
  const secretKey = c.b64(await c.open(account, X.secret(me.id), c.unb64(me.secretBox)));
  const prev = await db.get<Device>("device");
  if (prev && prev.userId !== me.id) await db.wipe();
  const device: Device = { userId: me.id, email: me.email, name: me.name, secretKey };
  keys = { account, id, vaults: new Map() };
  await db.write((s) => { s("kv").put(device, "device"); s("kv").put(me, "me"); });
  await load(); await readView(me.id, account);
  touch(); patch({ phase: "open", device, prefill: null }); void keep(account);
  startLive(); void sync();
}

// ---------- fiducia: cosa si accetta dal server ----------
const seqOf = (body?: string) => (body ? readRoster(body).seq : 0);
/** Unisce due copie del profilo: preferenze e chiavi conosciute dalla piu' recente, registri sempre i piu' avanti. */
function merge(a: Profile, b: Profile): Profile {
  const [old, now] = a.n > b.n ? [b, a] : [a, b], vaults = { ...old.vaults };
  for (const [id, body] of Object.entries(now.vaults ?? {})) if (seqOf(body) >= seqOf(vaults[id])) vaults[id] = body;
  return { ...now, pins: { ...old.pins, ...now.pins }, vaults, prefs: { ...PREFS, ...now.prefs } };
}
/** Il profilo del server vale solo se aggiunge: quello tenuto qui impedisce di tornare a uno vecchio. */
async function readProfile(k: NonNullable<typeof keys>, me: RawMe): Promise<Profile> {
  const box = await db.get<string>("profile"), mine = box ? await c.openJson<Profile>(k.account, X.profile(me.id), box) : null;
  let theirs: Profile | null = null; try { theirs = await c.openJson<Profile>(k.account, X.profile(me.id), me.profileBox); } catch (e) { if (!mine) throw e; }
  const p = mine && theirs ? merge(mine, theirs) : (mine ?? theirs)!; return { ...p, vaults: p.vaults ?? {}, prefs: { ...PREFS, ...p.prefs } };
}
async function vaultKey(k: NonNullable<typeof keys>, myId: string, v: RawVault, body: string) {
  const r = readRoster(body), have = k.vaults.get(v.id); if (r.version !== v.keyVersion) throw new c.CryptoError("versione");
  if (have?.version === v.keyVersion) return have.key;
  const key = await c.openGrant(k.id, v.id, v.keyVersion, myId, v.box, r.key); k.vaults.set(v.id, { version: v.keyVersion, key }); return key;
}
interface RawOffer { raw: RawVault; body: string | null }
const tipOf = async (s: string) => c.b64(new Uint8Array(await crypto.subtle.digest("SHA-512", new TextEncoder().encode(s))));
/** Controlla una cassaforte passo per passo, dall'ultima pagina gia' approvata. `mine` = l'ho creata io. */
async function examine(myId: string, myHash: string, v: RawVault, known: string | null) {
  let body = known, mine = false;
  while (seqOf(body ?? undefined) < v.seq) {
    const { links } = (await call("GET", `/casseforti/${v.id}/registro?da=${seqOf(body ?? undefined)}`)) as { links: Link[] }, some = links.slice(0, v.seq - seqOf(body ?? undefined));
    if (!some.length) throw new c.CryptoError("registro incompleto");
    if (!body) mine = readRoster(some[0].body).by === myId && (await hashOf(some[0].pub)) === myHash;
    body = await follow(v.id, body, some);
  }
  const r = readRoster(body!);
  if (r.seq !== v.seq || r.version !== v.keyVersion || !r.members.some((m) => m.id === myId && m.hash === myHash)) throw new c.CryptoError("registro diverso");
  if ((await tipOf(body!)) !== v.tip) throw new c.CryptoError("registro biforcato"); // stessa lunghezza, altra storia: succede dopo un ripristino
  if (v.kind === "personal" && (r.members.length !== 1 || (!known && !mine))) throw new c.CryptoError("personale");
  return { body: body!, mine };
}

/** Ricostruisce lo stato in chiaro dalla copia locale. */
const care = new Map<string, string>();
/** Voci che non si leggono: finche' ce ne sono, i loro allegati non si riconoscono e dalla copia non si toglie niente. */
let unread = 0;
async function load() {
  const k = keys; if (!k) return;
  const me = (await db.get<RawMe>("me"))!, all = (await db.get<RawPerson[]>("people")) ?? [], raw = (await db.get<RawVault[]>("vaults")) ?? [], rawOffers = (await db.get<RawOffer[]>("offers")) ?? [];
  const alerts: string[] = [...((await db.get<string[]>("warnings")) ?? []), ...care.values()];
  let profile = await readProfile(k, me);
  const pins = { ...profile.pins };
  // prima volta che si incontra una persona: la sua chiave si ricorda. Se poi cambia, si avvisa e non ci si fida.
  const everyone: Person[] = await Promise.all(all.map(async (p) => {
    const now = await hashOf(p.publicId), h = p.id === me.id ? await hashOf(k.id.pub) : (pins[p.id] ??= now);
    return { ...p, changed: h !== now, fingerprint: await c.fingerprint(p.publicId) };
  }));
  for (const p of everyone) if (p.changed) alerts.push(t(`La chiave di ${p.name} è cambiata: non condividere nulla con questa persona finché non avete confrontato i numeri di sicurezza.`, `${p.name}'s key has changed: do not share anything with them until you have compared safety numbers.`));
  if ((await hashOf(me.recoveryPub)) !== profile.recovery) alerts.push(t("La chiave di recupero del server è cambiata. Avvisa l'amministratore.", "The server's recovery key has changed. Tell the administrator."));
  const vaults: Vault[] = [];
  for (const v of raw) {
    try {
      const body = v.body ?? profile.vaults[v.id], r = readRoster(body), key = await vaultKey(k, me.id, v, body), here = new Set(v.members.map((m) => m.id));
      const meta = await c.openJson<{ name: string; color: number }>(key, X.meta(v.id), v.meta);
      // persone e ruoli dal registro firmato; dal server si accetta solo che qualcuno non ci sia piu'
      const members = r.members.filter((m) => here.has(m.id)).map(({ id, role }) => ({ id, role }));
      const name = v.kind === "personal" ? t("Personale", "Personal") : meta.name;
      if (!members.some((m) => m.role === "owner")) alerts.push(t(`"${name}" non ha più un proprietario: le voci restano leggibili, ma per condividerle di nuovo spostale in un'altra cassaforte.`, `"${name}" no longer has an owner: its items stay readable, but to share them again move them to another vault.`));
      vaults.push({ id: v.id, kind: v.kind, name, color: meta.color, role: r.members.find((m) => m.id === me.id)!.role, members, keyVersion: v.keyVersion, stale: v.stale || r.members.some((m) => !here.has(m.id)), frozen: !!v.frozen, hide: !!v.hide });
    } catch (e) { console.error(e); alerts.push(t("Una cassaforte non è stata aperta perché i suoi dati non sono autentici.", "A vault was not opened because its data is not authentic.")); }
  }
  vaults.sort((a, b) => Number(b.kind === "personal") - Number(a.kind === "personal") || a.name.localeCompare(b.name));
  const offers: Offer[] = [];
  for (const o of rawOffers) {
    const r = o.body ? readRoster(o.body) : null, owners = (r?.members ?? o.raw.members.map((m) => ({ ...m, hash: "" }))).filter((m) => m.role === "owner" && m.id !== me.id), person = (id: string) => everyone.find((p) => p.id === id);
    let name = t("Cassaforte condivisa", "Shared vault"); if (r) try { name = (await c.openJson<{ name: string }>(await c.openGrant(k.id, o.raw.id, o.raw.keyVersion, me.id, o.raw.box, r.key), X.meta(o.raw.id), o.raw.meta)).name; } catch { /* si puo' comunque rifiutare */ }
    offers.push({ id: o.raw.id, name, from: owners.map((m) => { const p = person(m.id); return p ? `${p.name} (${p.email})` : "?"; }).join(", ") || "?", twin: owners.some((m) => everyone.some((p) => p.id !== m.id && p.name.trim().toLowerCase() === person(m.id)?.name.trim().toLowerCase())), suspicious: !r || owners.some((m) => !person(m.id) || (pins[m.id] ?? m.hash) !== m.hash || person(m.id)!.changed) });
  }
  const items = new Map<string, Entry>(), out = await db.all<Outgoing>("outbox");
  let broken = 0;
  await Promise.all((await db.all<RawItem>("items")).map(async (i) => {
    const vk = k.vaults.get(i.vault); if (!vk || !i.blob || !vaults.some((v) => v.id === i.vault)) return;
    try { items.set(i.id, { id: i.id, vault: i.vault, rev: i.rev, pending: false, data: fit(await c.openJson<Item>(vk.key, X.item(i.vault, i.id), i.blob)) }); } catch { broken++; }
  }));
  unread = broken;
  if (broken) alerts.push(t(`${broken} voci non si possono leggere: dati alterati o cassaforte in aggiornamento.`, `${broken} items cannot be read: altered data or vault being updated.`));
  // in viaggio una modifica rimasta in coda per una cassaforte nascosta (fatta su un altro dispositivo, offline) non si mostra
  const away = (o: Outgoing) => !!me.travel && !vaults.some((v) => v.id === o.vault);
  for (const o of out) if (away(o)) continue; else if (o.box === null) items.delete(o.id); else items.set(o.id, { id: o.id, vault: o.vault, rev: o.baseRev, pending: true, data: await openOut(k.account, o) });
  if (keys !== k) return; // bloccata nel frattempo
  profile = { ...profile, pins }; pubs = new Map(all.map((p) => [p.id, p.publicId]));
  patch({ me, people: everyone.filter((p) => p.active), vaults, offers, items, profile, alerts: [...new Set(alerts)], pending: out.filter((o) => !away(o)).length });
}
let pubs = new Map<string, c.PublicId>();
/** Una modifica in coda e' legata anche alla sua cassaforte: spostarla di nascosto in un'altra la rende illeggibile.
 *  Quelle scritte prima di questa regola (senza cassaforte nel contesto) si leggono ancora, poi si riscrivono. */
async function openOut(account: Bytes, o: { id: string; vault: string; box: string | null }): Promise<Item> {
  try { return await c.openJson<Item>(account, X.out(o.id, o.vault), o.box!); } catch { return await c.openJson<Item>(account, X.outOld(o.id), o.box!); }
}
/** Una voce decifrata e' scritta da chi ha la chiave, non necessariamente da Safe: si mette in forma prima di mostrarla. */
const KINDS = new Set(["login","card","note","wifi","identity","document","bank","server","database","ssh","api","license"]), str = (x: unknown) => (typeof x === "string" ? x : undefined), strs = (x: unknown) => (Array.isArray(x) ? x.filter((y): y is string => typeof y === "string") : undefined);
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
function fit(d: any): Item {
  if (!d || typeof d !== "object" || Array.isArray(d)) throw new c.CryptoError("voce non valida");
  const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : undefined);
  return { ...d, type: KINDS.has(d.type) ? d.type : "note", title: str(d.title) ?? "", username: str(d.username), password: str(d.password), notes: str(d.notes), totp: str(d.totp), folder: str(d.folder), icon: str(d.icon), expires: str(d.expires),
    urls: strs(d.urls), tags: strs(d.tags), fields: Array.isArray(d.fields) ? d.fields.filter((f: any) => f && typeof f === "object").map((f: any) => ({ label: String(f.label ?? ""), value: String(f.value ?? ""), hidden: !!f.hidden })) : undefined,
    extra: d.extra && typeof d.extra === "object" && !Array.isArray(d.extra) ? Object.fromEntries(Object.entries(d.extra).filter(([, v]) => typeof v === "string")) as Record<string, string> : undefined,
    // l'id di un allegato finisce in un indirizzo: solo quelli fatti da Safe (UUID), non qualsiasi testo scritto da chi condivide
    files: Array.isArray(d.files) ? d.files.filter((f: any) => f && typeof f.id === "string" && UUID.test(f.id) && typeof f.key === "string").map((f: any) => ({ id: f.id, key: f.key, name: String(f.name ?? "file").slice(0, 255), type: String(f.type ?? "").slice(0, 120), size: num(f.size) ?? 0 })) : undefined,
    passkeys: Array.isArray(d.passkeys) ? d.passkeys.filter((k: any) => k && [k.id, k.rpId, k.user, k.key].every((x) => typeof x === "string")).map((k: any) => ({ id: k.id, rpId: k.rpId, user: k.user, name: str(k.name) ?? "", key: k.key, createdAt: num(k.createdAt) ?? 0 })) : undefined,
    seal: fitSeal(d.seal),
    history: Array.isArray(d.history) ? d.history.filter((h: any) => h && typeof h.password === "string") : undefined,
    createdAt: num(d.createdAt) ?? 0, updatedAt: num(d.updatedAt) ?? 0, passwordAt: num(d.passwordAt), trashedAt: num(d.trashedAt), rotate: num(d.rotate), n: num(d.n), fav: !!d.fav };
}

// ---------- ricarica senza riaprire (21/12/2026, Michele: "non poter ricaricare la pagina da' sui nervi") ----------
// Dopo un ricaricamento la stessa scheda resta aperta finche' non scade il blocco automatico. La chiave dell'account
// sta nel sessionStorage della scheda e vale solo per un ricaricamento vero (non per una scheda chiusa e riaperta), cifrata con una chiave AES del browser non esportabile
// tenuta in IndexedDB: nessuno dei due da solo basta. Bloccare, uscire o lasciar scadere il tempo cancella entrambi.
const RES = "safe-ripresa";
const span = () => { const m = state.profile?.prefs.autoLock ?? PREFS.autoLock; return (m > 0 ? m : 60) * 60000; };
function mark() { try { if (keys && sessionStorage.getItem(RES)) sessionStorage.setItem(`${RES}-fino`, String(last + span())); } catch { /* niente sessionStorage */ } }
async function keep(account: Bytes) {
  try {
    let k = await db.get<CryptoKey>("ripresa");
    if (!k) { k = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]); await db.set("ripresa", k); }
    const iv = c.random(12), box = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, k, account));
    if (!keys) return; // bloccata nel frattempo
    sessionStorage.setItem(RES, JSON.stringify({ iv: c.b64(iv), box: c.b64(box) })); mark();
  } catch { /* si riaprira' con la password */ }
}
function forget() {
  try { sessionStorage.removeItem(RES); sessionStorage.removeItem(`${RES}-fino`); } catch { /* niente */ }
  void db.write((x) => { x("kv").delete("ripresa"); }).catch(() => {});
}
async function resume(): Promise<boolean> {
  try {
    const raw = sessionStorage.getItem(RES), until = Number(sessionStorage.getItem(`${RES}-fino`) ?? 0);
    if (!raw) { forget(); return false; }
    const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    if (nav?.type !== "reload") { forget(); return false; } // scheda riaperta o ripristinata: si riapre con la password
    if (!(until > Date.now())) { forget(); return false; }
    const { iv, box } = JSON.parse(raw) as { iv: string; box: string }, k = await db.get<CryptoKey>("ripresa"), me = await db.get<RawMe>("me");
    if (!k || !me) { forget(); return false; }
    const account = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: c.unb64(iv) }, k, c.unb64(box)));
    await openWith(me, account); return true;
  } catch { forget(); return false; }
}

// ---------- blocco ----------
const CLOSED = { me: null, people: [], vaults: [], offers: [], items: new Map(), profile: null, alerts: [], notices: { seen: 0, list: [] }, copy: null, rebuild: null };
const tabs = new BroadcastChannel("safe");
/** Vale per tutte le schede, e chiude anche la conferma recente: una console aperta non puo' approfittarne. */
let fx: (() => Promise<void>) | null = null, locking = false;
/** L'interfaccia mette qui l'animazione di chiusura (la porta che si richiude): il blocco vero arriva quando finisce. */
export const onLock = (f: (() => Promise<void>) | null) => { fx = f; };
export function lock() {
  if (locking) return;
  if (fx && state.phase === "open") { locking = true; drop(); void fx().catch(() => {}).finally(() => { locking = false; if (state.phase === "open") shut(); }); return; }
  drop(); shut();
}
/** Toglie subito chiavi, ripresa e sessione: l'animazione della porta e' solo grafica e non tiene aperto niente. */
function drop() { dispatchEvent(new Event("safe-chiusa")); for (const d of document.querySelectorAll("dialog[open]")) (d as HTMLDialogElement).close(); if (keys) void call("POST", "/blocco").catch(() => {}); tabs.postMessage("blocca"); forget(); keys = null; view = {}; prepared = null; pendingOpen = null; newKeys = null; rescue = null; stopLive(); }
function shut() {
  dispatchEvent(new Event("safe-chiusa")); forget(); keys = null; view = {}; pubs.clear(); care.clear(); stopLive(); loginWrap = null; half = null;
  patch({ ...CLOSED, phase: state.device ? "locked" : "login", syncing: false });
}
function left() { dispatchEvent(new Event("safe-chiusa")); forget(); keys = null; view = {}; prepared = null; pendingOpen = null; rescue = null; pubs.clear(); care.clear(); stopLive(); patch({ ...CLOSED, phase: "login", device: null, pending: 0 }); }
tabs.onmessage = (e) => { if (e.data === "tocco") last = Date.now(); else if (e.data === "blocca" && state.phase === "open") shut(); else if (e.data === "esci" && (state.phase === "open" || state.phase === "locked")) left(); };
let last = Date.now(), told = 0;
export const touch = () => { last = Date.now(); mark(); if (state.phase === "open" && last - told > 10000) { told = last; tabs.postMessage("tocco"); } };
const expired = () => { const m = state.profile?.prefs.autoLock ?? PREFS.autoLock; return m > 0 && Date.now() - last > m * 60000; };
for (const e of ["pointerdown", "keydown", "wheel", "touchstart"]) addEventListener(e, (ev) => { if (state.phase === "open" && (expired() || locking)) { ev.preventDefault(); ev.stopImmediatePropagation(); lock(); } else touch(); }, { capture: true, passive: e === "wheel" || e === "touchstart" });
const check = () => { if (state.phase === "open" && expired()) lock(); };
// l'app per Mac blocca quando il Mac va in stop o lo schermo si blocca
addEventListener("safe-blocca", () => { if (state.phase === "open") lock(); });
setInterval(check, 5000); document.addEventListener("visibilitychange", () => { check(); if (!document.hidden && state.phase === "open") void sync(); });
addEventListener("online", () => void sync()); addEventListener("offline", () => patch({ link: "offline" }));

/** Esce e cancella la copia su questo dispositivo. */
export async function logout(force = false) {
  if (state.pending && !force) throw fail(t("Ci sono modifiche non ancora sincronizzate.", "Some changes have not been synced yet."));
  await call("POST", "/uscita").catch(() => {});
  await erase();
}
// Quali cartelle sono aperte su questo dispositivo. Dentro ci sono i nomi delle cartelle, quindi si tiene cifrato come il resto e
// non nel localStorage, dove si leggeva anche a Safe bloccata e restava dopo l'uscita (23/12/2026).
const VIEWS = ["cartelle-aperte", "sezioni"] as const;
type View = (typeof VIEWS)[number];
let view: Partial<Record<View, string[]>> = {};
export const seenAs = (k: View): string[] => view[k] ?? [];
const oldView = (k: View): string[] | undefined => { try { const x = JSON.parse(localStorage.getItem(k) ?? "null"); return Array.isArray(x) ? x.filter((y) => typeof y === "string") : undefined; } catch { return undefined; } };
async function readView(user: string, account: Bytes) {
  const box = await db.get<string>("vista"), kept = box ? await c.openJson<typeof view>(account, X.view(user), box).catch(() => null) : null;
  view = kept ?? {};
  // chi arriva da una versione vecchia le ritrova come le aveva lasciate, e la copia in chiaro sparisce
  const old = VIEWS.map((k) => [k, oldView(k)] as const).filter(([, v]) => v);
  if (old.length) { for (const [k, v] of old) view[k] ??= v; await db.set("vista", await c.sealJson(account, X.view(user), view)); }
  for (const k of VIEWS) try { localStorage.removeItem(k); } catch { /* niente */ }
}
export function rememberView(k: View, list: string[]) {
  view = { ...view, [k]: list }; const ks = keys, me = state.me, now = view; if (!ks || !me) return;
  void c.sealJson(ks.account, X.view(me.id), now).then((box) => (keys === ks && view === now ? db.set("vista", box) : undefined)).catch(() => {});
}
/** Prima si tolgono le chiavi, poi si cancella: una sincronizzazione a meta', qui o in un'altra scheda, non riscrive niente. */
async function erase() {
  left(); newKeys = null; tabs.postMessage("esci"); await db.wipe();
  // anche l'elenco per il riempimento automatico del sistema (vedi autofill.ts)
  if (APP) { await native("touchid-togli").catch(() => {}); await native("riempimento-togli").catch(() => {}); }
  // anche cio' che dice qualcosa delle voci: recenti e cartelle aperte
  for (const k of ["recenti", ...VIEWS, "etichette-ok", "volto-no", "riempi-no"]) try { localStorage.removeItem(k); } catch { /* niente */ }
  void navigator.locks.request("safe-sync", async () => { if (!keys && !(await db.get("device"))) await db.wipe(); });
}
export const signInAgain = () => { forget(); keys = null; stopLive(); patch({ ...CLOSED, phase: "login" }); };

/** La chiave con cui la pagina legge gli arrivi dell'estensione di riempimento. Nasce dalla chiave dell'account, uguale su ogni dispositivo. */
export const arrivalSeed = async () => (state.profile?.mail ? c.unb64(state.profile.mail) : c.mailSeed(keys!.account));

// ---------- voci ----------
export const writable = () => state.vaults.filter((v) => v.role !== "reader");
const conflicting = (d: Item): Item => ({ ...d, title: `${d.title} (${t("copia in conflitto", "conflicting copy")})`, n: 1 });
/** `base` e' la voce com'era quando si e' iniziato a modificarla: se nel frattempo e' cambiata, nessuna delle due versioni si perde. */
/** La finestra dell'estensione che crea una voce usa la scheda della web app ma non ha chiavi: il motore vero le presta quello che
 *  serve a disegnarla (nomi di casseforti e cartelle), e salvataggi, cartelle nuove e icone tornano a lui. */
export interface Lender { save: (vault: string, data: Item) => Promise<string>; profile: (p: Partial<Profile>) => Promise<Profile>; icon: (url: string) => Promise<Blob> }
let lender: Lender | null = null;
export const borrowed = () => lender !== null;
export function borrow(view: Pick<State, "vaults" | "profile" | "items">, l: Lender) { lender = l; patch({ ...view, phase: "open" }); }

export async function save(vault: string, id: string | null, data: Item, base?: Entry): Promise<string> {
  if (lender) return lender.save(vault, data);
  const k = keys!, iid = id ?? uuid(), cur = state.items.get(iid), from = base ?? cur;
  const same = !base || (cur?.data.n === base.data.n && cur?.data.updatedAt === base.data.updatedAt);
  if (!same && cur?.pending) return save(vault, null, conflicting(data));
  const now = Date.now(), old = from?.data, next: Item = { ...data, updatedAt: now, n: (old?.n ?? 0) + 1 };
  if (next.password !== old?.password) { next.passwordAt = now; if (old?.password) next.history = [{ password: old.password, at: old.passwordAt ?? old.updatedAt }, ...(old.history ?? [])].slice(0, 20); }
  const box = await c.sealJson(k.account, X.out(iid, vault), next), stamp = uuid(); let baseRev = from?.rev ?? 0;
  // se nel frattempo la stessa versione e' arrivata al server, si parte dalla revisione che ha preso li'
  if (keys !== k) throw fail(t("Safe si è bloccata prima di salvare.", "Safe locked before saving."));
  await db.write(async (s) => { const prev = await db.done<Outgoing | undefined>(s("outbox").get(iid)); const there = await db.done<RawItem | undefined>(s("items").get(iid)); if (prev && same) baseRev = prev.baseRev; else if (there && from && there.n === from.data.n && there.u === from.data.updatedAt) baseRev = there.rev; s("outbox").put({ id: iid, vault, baseRev, stamp, box } satisfies Outgoing); });
  const pending = (await db.all("outbox")).length; if (keys !== k) return iid;
  const items = new Map(state.items); items.set(iid, { id: iid, vault, rev: baseRev, data: next, pending: true });
  patch({ items, pending }); void sync(); return iid;
}
/** Eliminazione definitiva; il cestino invece e' una voce normale con trashedAt. */
export const remove = (id: string) => removeMany([id]);
/** `quiet`: non tocca le voci con una modifica ancora da mandare (per l'eliminazione automatica). */
export async function removeMany(ids: string[], quiet = false) {
  const k = keys, gone = new Set<string>();
  for (const id of ids) { const cur = state.items.get(id); if (cur) await db.write(async (s) => { const prev = await db.done<Outgoing | undefined>(s("outbox").get(id)); const there = await db.done<RawItem | undefined>(s("items").get(id)); if (quiet && prev) return; gone.add(id); s("outbox").put({ id, vault: cur.vault, baseRev: prev?.baseRev ?? (there && there.n === cur.data.n && there.u === cur.data.updatedAt ? there.rev : cur.rev), stamp: uuid(), box: null } satisfies Outgoing); }); if (keys !== k) return; }
  if (!gone.size) return;
  const pending = (await db.all("outbox")).length; if (keys !== k) return;
  const items = new Map(state.items); for (const id of gone) items.delete(id);
  patch({ items, pending }); void sync();
}
/** Cambiare cassaforte: nasce una voce nuova cifrata con l'altra chiave, e la vecchia si elimina. */
export async function move(id: string, vault: string) {
  const e = state.items.get(id)!; if (e.vault === vault) return id;
  const files = e.data.files ?? [];
  if (!files.length) { const n = await save(vault, null, { ...e.data, n: 0 }); await remove(id); return n; }
  // gli allegati hanno una chiave loro e non si ricifrano: sul server passano alla voce nuova, che per questo deve esserci gia'.
  // Se qualcosa va storto la voce nuova si toglie e la vecchia resta com'era, con i suoi file
  await arrived(e.vault, id);
  const n = await save(vault, null, { ...e.data, n: 0 });
  try { await arrived(vault, n); await call("POST", "/allegati/sposta", { from: e.vault, item: id, to: vault, toItem: n, ids: files.map((f) => f.id) }); }
  catch (x) { await remove(n).catch(() => {}); throw offline(x); }
  await remove(id); return n;
}
export async function importItems(vault: string, list: Item[]) {
  const k = keys!, items = new Map(state.items), outs: Outgoing[] = [];
  for (const d of list) { const id = uuid(), data = { ...d, n: 1, ...(d.trashedAt ? { trashedAt: Date.now() } : {}) }; // nel cestino il tempo riparte da adesso
     outs.push({ id, vault, baseRev: 0, stamp: uuid(), box: await c.sealJson(k.account, X.out(id, vault), data) }); items.set(id, { id, vault, rev: 0, data, pending: true }); }
  if (keys !== k) return;
  await db.write((s) => { for (const o of outs) s("outbox").put(o); });
  const pending = (await db.all("outbox")).length; if (keys !== k) return;
  patch({ items, pending }); void sync();
}
/** Piu' voci insieme (spostare in una cartella, preferite, cestino): una alla volta, con le stesse regole di save(). */
export async function saveMany(list: { e: Entry; data: Item }[]) { for (const { e, data } of list) { const cur = state.items.get(e.id); if (cur) await save(cur.vault, cur.id, data, cur); } }

// ---------- sincronizzazione ----------
let running: Promise<void> | null = null, queued = false;
/** La cassaforte ha cambiato chiave mentre si leggevano le pagine: si ricomincia con quella nuova. */
class Moved extends Error {}
const SAME = (i: Item) => JSON.stringify(Object.entries({ ...i, updatedAt: 0, passwordAt: 0, history: 0, n: 0 }).sort(([a], [b]) => (a < b ? -1 : 1)));
/** Sempre lo stesso id per la stessa copia: se la fanno due dispositivi, ne resta una. */
const copyId = async (...of: (string | number)[]) => { const h = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(of.join("|")))), (b) => b.toString(16).padStart(2, "0")).join(""); return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`; };
export function sync(): Promise<void> {
  if (!keys) return Promise.resolve();
  if (running) { queued = true; return running; }
  running = (async () => {
    patch({ syncing: true }); let ok = false;
    try {
      let round = 0;
      do { queued = false; await navigator.locks.request("safe-sync", async () => { try { await pull(); if (await push()) await pull(); } catch (e) { if (!(e instanceof Moved)) throw e; queued = true; } }); } while (queued && keys && ++round < 5);
      patch({ link: "online", empty: false }); ok = true;
    } catch (e) {
      if (!(e instanceof ApiError)) console.error(e);
      else if (e.status === 401 && e.code === "revocato") { await erase(); }
      else if (e.status === 401) { patch({ link: "login" }); if (!LOCAL && !remote.base) patch({ empty: !!(await call("GET", "/stato").catch(() => null))?.setup }); }
      else patch({ link: "offline" });
    } finally { running = null; patch({ syncing: false }); if (ok) void upkeep().then(restore).then(keepFiles); }
  })();
  return running;
}
async function pull() {
  const k = keys, dev = state.device; if (!k || !dev) return;
  const before = (await db.get<number>("since")) ?? 0, r = await call("GET", `/sync?since=${before}&epoca=${(await db.get<string>("epoch")) ?? ""}`), since = r.full ? 0 : before, rewound = !!r.rewound;
  if (r.me.id !== dev.userId) throw fail(t("Il server ha risposto per un altro account.", "The server answered for another account."));
  serverNow = typeof r.now === "number" ? r.now : null;
  const me = r.me as RawMe, myHash = await hashOf(k.id.pub), profile = await readProfile(k, me), old = (await db.get<RawVault[]>("vaults")) ?? [], oldOffers = (await db.get<RawOffer[]>("offers")) ?? [], loaded = (await db.get<Record<string, boolean>>("loaded")) ?? {};
  const vaults: RawVault[] = [], offers: RawOffer[] = [], warnings: string[] = [], ready = new Set<string>(), accepted: string[] = [];
  for (const v of r.vaults as RawVault[]) {
    const known = profile.vaults[v.id] ?? null, had = old.find((x) => x.id === v.id);
    try {
      const { body, mine } = await examine(me.id, myHash, v, known ?? oldOffers.find((o) => o.raw.id === v.id)?.body ?? null);
      // gia' accettata qui, ma il server e' tornato a prima: vale ancora
      if (!mine && (!known || (!v.accepted && !(rewound && had)))) { offers.push({ raw: v, body }); continue; }
      await vaultKey(k, me.id, v, body); profile.vaults[v.id] = body; vaults.push({ ...v, body, frozen: false }); ready.add(v.id); if (!v.accepted) accepted.push(v.id);
      for (const m of readRoster(body).members) if (profile.pins[m.id] && profile.pins[m.id] !== m.hash) warnings.push(t("In una cassaforte condivisa c'è una persona la cui chiave non è quella che conosci. Chiedi a chi la gestisce.", "A shared vault has a member whose key is not the one you know. Ask its owner."));
    } catch (e) {
      if (e instanceof ApiError) throw e;
      // dati non autentici o piu' vecchi di quelli gia' visti: si resta alla copia buona che c'e' qui
      console.error(e);
      if (!known && v.kind === "shared") { offers.push({ raw: v, body: null }); continue; }
      if (had && known) vaults.push({ ...had, frozen: true });
      warnings.push(t("Il server ha mandato una cassaforte con dati non autentici o più vecchi di quelli già visti. Se non hai appena ripristinato un backup, avvisa chi gestisce il server.", "The server sent a vault whose data is not authentic or is older than what was already seen. Unless a backup was just restored, tell whoever runs the server."));
    }
  }
  const here = new Map((await db.all<RawItem>("items")).map((i) => [i.id, i])), waiting = new Map((await db.all<Outgoing>("outbox")).map((o) => [o.id, o])), seen = new Set<string>();
  const writes = (v: string) => readRoster(profile.vaults[v]).members.find((m) => m.id === me.id)!.role !== "reader";
  /** Quello che il server ha perso o riportato indietro riparte da qui. */
  const again = async (id: string, vault: string, baseRev: number): Promise<Outgoing | null> => { const d = state.items.get(id)?.data; return d && !waiting.has(id) && writes(vault) ? { id, vault, baseRev, stamp: uuid(), box: await c.sealJson(k.account, X.out(id, vault), d) } : null; };
  /** Sotto questo contatore una voce non si accetta: e' gia' stata eliminata o vista piu' avanti. Riparte solo con un ripristino, che si vede. */
  const floor: Record<string, number> = rewound ? {} : ((await db.get<Record<string, number>>("floor")) ?? {});
  /** In coda, ma mai sopra qualcosa che l'utente ha salvato in questo momento. */
  const enqueue = async (s: (n: "outbox") => IDBObjectStore, outs: Outgoing[]) => { for (const o of outs) { const now = await db.done<Outgoing | undefined>(s("outbox").get(o.id)); if (!now || now.stamp === waiting.get(o.id)?.stamp) s("outbox").put(o); } };
  const personalId = vaults.find((v) => v.kind === "personal")?.id;
  const apply = async (items: RawItem[]) => {
    const put: RawItem[] = [], del: string[] = [], outs: Outgoing[] = [];
    await Promise.all(items.map(async (i) => {
      if (!ready.has(i.vault)) return; seen.add(i.id);
      const mine = here.get(i.id), vk = k.vaults.get(i.vault)!, wait = waiting.get(i.id);
      if (i.deleted || !i.blob) { del.push(i.id); if (mine) floor[i.id] = (mine.n ?? 0) + 1; return; }
      if (i.keyVersion > vk.version) throw new Moved();
      let inc: Item | null = null; try { inc = fit(await c.openJson<Item>(vk.key, X.item(i.vault, i.id), i.blob)); } catch { /* illeggibile */ }
      const n = inc ? (inc.n ?? 0) : -1;
      if (!mine && inc && n < (floor[i.id] ?? 0)) { care.set("vecchie", t("Il server ha rimandato una voce già eliminata o una sua versione vecchia. Non è stata accettata.", "The server sent back an item that was already deleted, or an old version of it. It was not accepted.")); return; }
      if (rewound && wait && wait.baseRev === i.rev && mine?.blob !== i.blob) outs.push({ ...wait, baseRev: 0 }); // stesso numero, altra storia: si tratta da conflitto
      const entry = state.items.get(i.id), ours = mine && entry && !entry.pending && entry.data.n === mine.n ? entry.data : null;
      // dopo un ripristino la voce e' stata modificata di nuovo: vale quella, e la nostra resta accanto come copia
      if (rewound && inc && ours && inc.updatedAt > ours.updatedAt) {
        if (SAME(inc) !== SAME(ours)) { const vault = writes(i.vault) ? i.vault : personalId, id = await copyId("copia", i.id, ours.updatedAt); if (vault) outs.push({ id, vault, baseRev: 0, stamp: uuid(), box: await c.sealJson(k.account, X.out(id, vault), conflicting(ours)) }); }
      } else if (mine && n < (mine.n ?? 0)) { const o = await again(i.id, i.vault, i.rev); if (o) outs.push(o); return; }
      put.push({ ...i, n, u: inc?.updatedAt });
    }));
    if (keys !== k) throw new ApiError(0, { error: "rete" });
    await db.write(async (s) => { for (const i of put) s("items").put(i); for (const i of del) s("items").delete(i); s("kv").put(floor, "floor"); await enqueue(s, outs); });
    for (const o of outs) waiting.set(o.id, o);
  };
  const walk = async (first: { items: RawItem[]; next: string | null }, more: (next: string) => string) => { for (let p = first; ; p = await call("GET", more(p.next!))) { await apply(p.items); if (!p.next) return; } };
  await walk(r, (n) => `/sync?since=${since}&epoca=${r.epoch}&dopo=${n}`);
  if (r.notices) gotNotices(r.notices);
  for (const id of accepted) await call("POST", `/casseforti/${id}/accetta`);
  for (const id of ready) if (accepted.includes(id) || (!loaded[id] && !r.full)) { const u = `/casseforti/${id}/voci`; await walk(await call("GET", u), (n) => `${u}?dopo=${n}`); }
  // il database e' tornato indietro (copia ripristinata): le voci nate dopo sono rimaste solo sui dispositivi
  const outs: Outgoing[] = [], drop: string[] = [], keep = new Set(vaults.map((v) => v.id));
  if (rewound) await db.set("restored", Date.now());
  const back = (await db.get<number>("restored")) ?? 0; if (Date.now() - back < 3 * 864e5) warnings.push(t(`Il ${new Date(back).toLocaleDateString()} il server è tornato a una copia precedente. Safe ha rimesso le voci che mancavano: controlla quelle segnate "copia in conflitto".`, `On ${new Date(back).toLocaleDateString()} the server went back to an earlier copy. Safe restored the missing items: check those marked "conflicting copy".`));
  for (const i of here.values()) {
    if (ready.has(i.vault) && r.full && !seen.has(i.id)) { const o = await again(i.id, i.vault, 0); if (o) outs.push(o); else if (!waiting.has(i.id)) drop.push(i.id); }
    else if (!keep.has(i.vault)) {
      const d = state.items.get(i.id)?.data, was = old.find((v) => v.id === i.vault); drop.push(i.id); floor[i.id] = i.n ?? 0;
      // in viaggio le casseforti mancanti sono nascoste, non perse: copiarle nella Personale vorrebbe dire portarle in viaggio
      if (rewound && !me.travel && d && personalId && was && state.vaults.find((v) => v.id === was.id)?.role === "owner") { const id = await copyId("ritrovata", me.id, i.id); outs.push({ id, vault: personalId, baseRev: 0, stamp: uuid(), box: await c.sealJson(k.account, X.out(id, personalId), { ...d, n: 1 }) }); }
    }
  }
  // cartella sincronizzata dell'app: una versione che ha perso contro un altro Mac torna accanto come copia in conflitto
  const gone: string[] = [];
  for (const l of (r.lost ?? []) as { id: string; vault: string; keyVersion: number; blob: string }[]) {
    const vk = k.vaults.get(l.vault), item = l.id.split("_")[0];
    if (vk && vk.version === l.keyVersion && writes(l.vault)) {
      try {
        const d = fit(await c.openJson<Item>(vk.key, X.item(l.vault, item), l.blob)), win = await db.one<RawItem>("items", item);
        let same = false; if (win?.blob) try { same = SAME(fit(await c.openJson<Item>(vk.key, X.item(l.vault, item), win.blob))) === SAME(d); } catch { /* illeggibile: la copia si fa */ }
        if (!same) { const id = await copyId("persa", l.id); outs.push({ id, vault: l.vault, baseRev: 0, stamp: uuid(), box: await c.sealJson(k.account, X.out(id, l.vault), conflicting(d)) }); }
      } catch { /* illeggibile anche per noi: non c'e' niente da recuperare */ }
    }
    gone.push(l.id);
  }
  // le chiavi e gli avvisi di casseforti che non arrivano piu' (tolte, o nascoste per il viaggio) non restano in memoria
  for (const id of [...k.vaults.keys()]) if (!keep.has(id)) k.vaults.delete(id);
  for (const id of [...care.keys()]) if (old.some((v) => v.id === id) && !keep.has(id)) care.delete(id);
  const box = await c.sealJson(k.account, X.profile(me.id), profile);
  if (keys !== k) throw new ApiError(0, { error: "rete" });
  await db.write(async (s) => {
    const kv = s("kv"); kv.put(floor, "floor"); kv.put(me, "me"); kv.put(box, "profile"); kv.put(r.people, "people"); kv.put(vaults, "vaults"); kv.put(offers, "offers"); kv.put(r.rev, "since"); kv.put(r.epoch, "epoch"); kv.put(warnings, "warnings");
    kv.put(Object.fromEntries([...ready].map((v) => [v, true])), "loaded");
    for (const i of drop) s("items").delete(i); await enqueue(s, outs);
  });
  for (const id of gone) await call("DELETE", `/persi/${id}`).catch(() => {});
  await load();
}
// ---------- avvisi sull'account ----------
const fresh: ((n: Notice[]) => void)[] = [];
/** Chi vuole sapere degli avvisi appena arrivati (per la notifica di sistema): una volta sola per avviso e per dispositivo. */
export const onNotice = (f: (n: Notice[]) => void) => { fresh.push(f); };
function gotNotices(n: { seen: number; list: Notice[] }) {
  const key = `avvisi-mostrati-${state.me?.id ?? ""}`, shown = Math.max(Number(localStorage.getItem(key)) || 0, n.seen), news = n.list.filter((x) => x.id > shown);
  patch({ notices: n });
  // il primo giro su un dispositivo nuovo non suona per la storia: si segna solo dove si e' arrivati
  if (localStorage.getItem(key) !== null && news.length) for (const f of fresh) f(news);
  localStorage.setItem(key, String(Math.max(shown, n.list[0]?.id ?? 0)));
}
/** Segna come letti gli avvisi su tutti i dispositivi. */
export async function seeNotices() {
  const top = state.notices.list[0]?.id ?? 0; if (top <= state.notices.seen) return;
  patch({ notices: { ...state.notices, seen: top } }); await call("POST", "/avvisi/visti", { id: top }).catch(() => {});
}

/** Manda le modifiche fatte qui. true se serve rileggere. */
async function push(): Promise<boolean> {
  const out = await db.all<Outgoing>("outbox"); if (!out.length) return false;
  care.delete("invio");
  for (const o of out) {
    const k = keys; if (!k) return false;
    const local = await db.one<RawItem>("items", o.id);
    const vk = k.vaults.get(o.vault), data = o.box === null ? null : await openOut(k.account, o);
    const settle = async (next: Outgoing | null, rev?: number, blob?: string | null) => { if (keys !== k) throw new ApiError(0, { error: "rete" }); await db.write(async (s) => {
      const now = await db.done<Outgoing | undefined>(s("outbox").get(o.id));
      if (rev && blob) s("items").put({ id: o.id, vault: o.vault, blob, keyVersion: vk!.version, rev, deleted: false, at: Date.now(), n: data!.n ?? 0, u: data!.updatedAt } satisfies RawItem);
      else if (rev) { const f = (await db.done<Record<string, number> | undefined>(s("kv").get("floor"))) ?? {}; f[o.id] = (local?.n ?? 0) + 1; s("kv").put(f, "floor"); s("items").delete(o.id); }
      // modificata di nuovo mentre partiva: resta in coda, ma parte dalla versione appena salvata
      if (now?.stamp === o.stamp) { s("outbox").delete(o.id); if (next) s("outbox").put(next); } else if (now && rev) s("outbox").put({ ...now, baseRev: rev });
    }); };
    const copy = async (vault: string, why: string): Promise<Outgoing> => { const id = uuid(), d = { ...data!, title: `${data!.title} (${why})`, n: 1 }; return { id, vault, baseRev: 0, stamp: uuid(), box: await c.sealJson(k.account, X.out(id, vault), d) }; };
    const personal = state.vaults.find((v) => v.kind === "personal")?.id, vault = state.vaults.find((v) => v.id === o.vault), role = vault?.role;
    if (vault?.frozen && data) { care.set("invio", t(`"${vault.name}" è ferma perché il server ne manda una versione non valida: le modifiche restano su questo dispositivo. Sposta le voci in un'altra cassaforte.`, `"${vault.name}" is on hold because the server sends an invalid version of it: changes stay on this device. Move its items to another vault.`)); continue; }
    // l'accesso alla cassaforte e' finito mentre si era offline: quello che e' stato scritto va nella Personale
    // in viaggio una cassaforte che non c'e' e' solo nascosta: la modifica aspetta il ritorno, senza finire nella Personale
    if (!vault && state.me?.travel) continue;
    // chi e' uscito ha ancora la chiave vecchia: le modifiche aspettano che un proprietario la rinnovi
    if (vault?.stale && data && role !== "reader") { queued = true; care.set("invio", t(`Le modifiche a "${vault.name}" partiranno quando un proprietario avrà rinnovato la chiave.`, `Changes to "${vault.name}" will be sent once an owner has renewed the key.`)); continue; }
    if (!vk || !role || role === "reader") { if (data && !personal) continue; await settle(data ? await copy(personal!, t("recuperata", "recovered")) : null); queued = true; continue; }
    const baseRev = !data && !o.baseRev ? (local?.rev ?? 0) : o.baseRev;
    if (!data && !baseRev) { await settle(null); continue; } // nata ed eliminata senza mai arrivare al server
    const blob = data ? await c.sealJson(vk.key, X.item(o.vault, o.id), data) : null;
    try {
      const r = await call("PUT", `/voci/${o.id}`, { vault: o.vault, baseRev, keyVersion: vk.version, blob, deleted: !data });
      await settle(null, r.rev, blob);
    } catch (e) {
      if (!(e instanceof ApiError) || e.status !== 409) {
        if (!(e instanceof ApiError) || ![403, 404, 413, 400].includes(e.status)) throw e;
        care.set("invio", t(`Il server non ha accettato alcune modifiche, che restano su questo dispositivo: ${message(e)}`, `The server refused some changes, which stay on this device: ${message(e)}`)); continue;
      }
      queued = true; if (e.code === "chiave") continue;
      // la stessa voce e' cambiata altrove: vince quella del server e la nostra diventa una copia, niente si perde
      if (!data) { await settle(null); continue; }
      if (local?.blob && local.rev !== o.baseRev) {
        let equal = false; try { equal = SAME(await c.openJson<Item>(vk.key, X.item(o.vault, o.id), local.blob)) === SAME(data); } catch { /* illeggibile: la nostra si salva comunque */ }
        await settle(equal ? null : await copy(o.vault, t("copia in conflitto", "conflicting copy")));
      } else if (!o.baseRev && !o.taken) await db.write(async (s) => { const now = await db.done<Outgoing | undefined>(s("outbox").get(o.id)); if (now?.stamp === o.stamp) s("outbox").put({ ...now, taken: true }); }); // l'ha appena creata un altro dispositivo: si rilegge e si confronta
      else await settle(await copy(o.vault, t("recuperata", "recovered")));
    }
  }
  return true;
}
/** L'ora del server all'ultima sincronizzazione: un orologio sbagliato qui non deve svuotare il cestino. */
let serverNow: number | null = null;
/** Quando la voce si elimina da sola; null = mai o non e' nel cestino. */
export const trashGoes = (e: Entry) => goesAt(e.data, state.vaults.find((v) => v.id === e.vault)?.kind === "shared", state.profile?.trash);
async function purge() {
  const now = Date.now(), server = serverNow, rule = state.profile?.trash;
  if (!rule) { if (server !== null) { const from = Math.max(now, server); await saveProfile({ trash: { days: DEFAULT_DAYS, since: from, shared: from } }); } return; }
  const open = new Set(state.vaults.filter((v) => v.role !== "reader" && !v.frozen && !v.stale).map((v) => v.id));
  const due = [...state.items.values()].filter((e) => e.data.trashedAt && !e.pending && open.has(e.vault) && isDue(trashGoes(e), now, server)).map((e) => e.id);
  if (due.length) await removeMany(due, true);
}
/** Dopo la sincronizzazione: ricorda le chiavi nuove delle persone e rinnova le casseforti da cui e' uscito qualcuno. */
let caring = false;
async function upkeep() {
  if (caring || !keys || !state.me || !state.profile) return; caring = true;
  try {
    let saved: Profile | null = null; try { saved = await c.openJson<Profile>(keys.account, X.profile(state.me.id), state.me.profileBox); } catch { /* si riscrive */ }
    const p = state.profile, differ = (a: Record<string, string>, b: Record<string, string> = {}) => Object.keys(a).some((i) => a[i] !== b[i]);
    if (!saved || saved.n < p.n || differ(p.pins, saved.pins) || differ(p.vaults, saved.vaults)) await saveProfile({});
    // ogni cassaforte per conto suo: se una non si riesce a rinnovare, le altre si' e chi la gestisce lo sa
    for (const v of state.vaults) if (v.stale && !v.frozen && v.role === "owner" && v.kind === "shared") {
      try { await rotate(v.id); care.delete(v.id); } catch (e) { if (e instanceof ApiError && (e.status === 0 || e.status === 409)) continue; console.error(e); care.set(v.id, t(`La chiave di "${v.name}" non si è potuta rinnovare: chi ne è uscito potrebbe ancora leggerla.`, `The key of "${v.name}" could not be renewed: people who left may still be able to read it.`)); await load(); }
    }
    await purge();
  } catch (e) { if (!(e instanceof ApiError)) console.error(e); } finally { caring = false; }
}
/** Chiavi conosciute e registri si aggiungono a quelli di adesso, anche se nel frattempo un altro dispositivo ne ha salvati. */
export async function saveProfile(p: Partial<Profile>) {
  if (lender) { patch({ profile: await lender.profile(p) }); return; }
  for (let i = 0; ; i++) {
    const k = keys!, me = state.me!, now = state.profile!, next: Profile = { ...now, ...p, pins: { ...now.pins, ...p.pins }, vaults: { ...now.vaults, ...p.vaults }, n: now.n + 1 }, profileBox = await c.sealJson(k.account, X.profile(me.id), next);
    let rev: number;
    try { rev = (await call("PUT", "/profilo", { profileBox, rev: me.profileRev })).rev; } catch (e) { if (e instanceof ApiError && e.status === 409 && i < 3) { await sync(); if (keys !== k) throw e; continue; } throw e; }
    if (keys !== k) return;
    const m = { ...me, profileBox, profileRev: rev }; await db.write((s) => { s("kv").put(m, "me"); s("kv").put(profileBox, "profile"); }); patch({ me: m, profile: next }); return;
  }
}

let live: EventSource | null = null, retry = 0, stream: AbortController | null = null;
function startLive() {
  stopLive();
  if (remote.base) { liveFetch(); return; }
  const es = (live = new EventSource("/api/live"));
  es.onmessage = (e) => { if (e.data === "novita") void sync(); };
  es.onerror = () => { if (es.readyState === EventSource.CLOSED && live === es) { clearTimeout(retry); void sync(); /* se la sessione e' stata revocata si scopre subito */ retry = window.setTimeout(() => { if (keys) { startLive(); void sync(); } }, 30000); } };
}
function stopLive() { live?.close(); live = null; stream?.abort(); stream = null; clearTimeout(retry); }
/** Nell'estensione: EventSource non manda intestazioni, quindi lo stesso canale letto con fetch. */
function liveFetch() {
  const ac = (stream = new AbortController());
  void (async () => {
    try {
      const r = await fetch(`${remote.base}/api/live`, { ...net(), cache: "no-store", signal: ac.signal });
      const rd = r.body!.getReader(), dec = new TextDecoder();
      for (;;) { const { done, value } = await rd.read(); if (done) break; if (dec.decode(value).includes("novita")) void sync(); }
    } catch { /* chiuso o rete assente */ }
    if (stream === ac) { void sync(); retry = window.setTimeout(() => { if (keys && stream === ac) startLive(); }, 30000); }
  })();
}

// ---------- casseforti e persone ----------
const person = (id: string) => { const p = state.people.find((x) => x.id === id); if (!p) throw new ApiError(404, { error: "non_trovato" }); if (p.changed) throw fail(t(`La chiave di ${p.name} è cambiata: prima confrontate i numeri di sicurezza.`, `${p.name}'s key has changed: compare safety numbers first.`)); return p; };
const member = async (id: string, role: Role): Promise<Member> => ({ id, role, hash: await hashOf(id === state.me!.id ? keys!.id.pub : person(id).publicId) });
export async function createVault(name: string, color: number, members: { id: string; role: Role }[], id: string = uuid()): Promise<string> {
  const k = keys!, key = c.random(32), me = state.me!, all = [await member(me.id, "owner"), ...(await Promise.all(members.map((m) => member(m.id, m.role))))];
  await call("POST", "/casseforti", {
    id, meta: await c.sealJson(key, X.meta(id), { name, color }), box: await c.grantKey(id, 1, me.id, k.id.pub, key),
    members: await Promise.all(members.map(async (m) => ({ ...m, box: await c.grantKey(id, 1, m.id, person(m.id).publicId, key) }))),
    roster: await writeRoster(k.id, me.id, null, { vault: id, version: 1, key: await c.keyTag(id, key), members: all }),
  });
  await sync(); return id;
}
export async function renameVault(id: string, name: string, color: number) {
  const v = keys!.vaults.get(id)!; await call("PUT", `/casseforti/${id}`, { keyVersion: v.version, meta: await c.sealJson(v.key, X.meta(id), { name, color }) }); await sync();
}
export async function setMember(vault: string, user: string, role: Role) {
  const k = keys!, v = k.vaults.get(vault)!, body = state.profile!.vaults[vault], r = readRoster(body), had = r.members.some((m) => m.id === user);
  const members = had ? r.members.map((m) => (m.id === user ? { ...m, role } : m)) : [...r.members, await member(user, role)];
  await call("POST", `/casseforti/${vault}/persone`, { user, role, keyVersion: v.version, box: had ? undefined : await c.grantKey(vault, v.version, user, person(user).publicId, v.key), roster: await writeRoster(k.id, state.me!.id, body, { ...r, members }) }); await sync();
}
export async function removeMember(vault: string, user: string) { await call("DELETE", `/casseforti/${vault}/persone/${user}`); await sync(); }
/** Da qui in poi ci si fida di questo registro e dei suoi proprietari. */
export async function acceptOffer(id: string) {
  const o = ((await db.get<RawOffer[]>("offers")) ?? []).find((x) => x.raw.id === id); if (!o?.body || state.offers.find((x) => x.id === id)?.suspicious !== false) throw new ApiError(404, { error: "non_trovato" });
  await saveProfile({ vaults: { [id]: o.body } }); await call("POST", `/casseforti/${id}/accetta`); await sync();
}
export async function deleteVault(id: string) { await call("DELETE", `/casseforti/${id}`); await sync(); }
async function rotate(id: string) {
  await sync(); const k = keys, v = state.vaults.find((x) => x.id === id), cur = k?.vaults.get(id); if (!k || !v || !cur || !v.stale || v.frozen) return;
  await call("POST", `/casseforti/${id}/chiave`, await renewal(id, k.id.pub)); await sync();
}
/** Una cassaforte con la chiave nuova: voci ricifrate, chiave chiusa per ogni membro, pagina del registro firmata da me adesso.
 *  `pub` e' la mia chiave pubblica da qui in poi: di solito la stessa, diversa quando cambio identita' (changeKeys). */
async function renewal(id: string, pub: c.PublicId) {
  const k = keys!, v = state.vaults.find((x) => x.id === id)!, cur = k.vaults.get(id)!, me = state.me!.id;
  const body = state.profile!.vaults[id], r = readRoster(body), key = c.random(32), next = cur.version + 1, raw = (await db.all<RawItem>("items")).filter((i) => i.vault === id && i.blob), here = new Set(v.members.map((m) => m.id)), myHash = await hashOf(pub);
  // solo persone gia' nel registro firmato, con la chiave che il registro dice: un nome aggiunto dal server non riceve niente
  const members = r.members.filter((m) => here.has(m.id)).map((m) => (m.id === me ? { ...m, hash: myHash } : m));
  return {
    keyVersion: cur.version, meta: await c.sealJson(key, X.meta(id), { name: v.name, color: v.color }),
    members: await Promise.all(members.map(async (m) => { const p = m.id === me ? pub : pubs.get(m.id); if (!p || (await hashOf(p)) !== m.hash) throw new c.CryptoError("chiave di un membro"); return { id: m.id, box: await c.grantKey(id, next, m.id, p, key) }; })),
    roster: await writeRoster(k.id, me, body, { vault: id, version: next, key: await c.keyTag(id, key), members }),
    items: await Promise.all(raw.map(async (i) => { let blob: string | null = null; try { blob = c.b64(await c.seal(key, X.item(id, i.id), await c.open(cur.key, X.item(id, i.id), c.unb64(i.blob!)))); } catch { /* illeggibile da tutti: resta com'e' */ } return { id: i.id, rev: i.rev, blob }; })),
  };
}

// ---------- account ----------
export async function confirmPassword(password: string) {
  if (LOCAL) { await unwrap(state.me!, password, c.unb64(state.device!.secretKey)); return; }
  const me = state.me!, k = await c.passwordKeys(argon, password, c.unb64(state.device!.secretKey), c.unb64(me.salt), me.kdf);
  await call("POST", "/conferma", { auth: c.b64(k.auth) }, false);
}
export async function confirmPasskey() { const { options, token } = await call("POST", "/conferma/passkey", {}, false), a = await pk.request(options); await call("POST", "/conferma/passkey/fine", { token, response: a.response }, false); }
export async function changePassword(password: string) { care.delete("password"); await call("POST", "/password", await makeCredentials(state.me!.id, password, c.unb64(state.device!.secretKey), keys!.account)); await sync(); }
// Chiavi nuove per tutto l'account: serve quando un dispositivo sbloccato puo' essere finito in mano ad altri. Cambiare la
// password cambia solo la serratura; qui cambiano anche la chiave dell'account, l'identita' e le chiavi delle casseforti.
// Prima si mostra il foglio con la chiave segreta e il kit nuovi, poi si cambia: se la rete cade a meta' nessuno resta fuori.
interface NewKeys { account: Bytes; id: c.Identity; creds: Awaited<ReturnType<typeof makeCredentials>>; kit: { auth: string; box: string }; rec: c.Identity | null }
let newKeys: NewKeys | null = null;
/** Le casseforti da cui si esce cambiando le chiavi: solo un proprietario puo' firmare la propria chiave nuova. */
export const leaving = () => state.vaults.filter((v) => v.role !== "owner");
export async function prepareKeys(password: string): Promise<{ secretKey: string; kit: string }> {
  const me = state.me!, account = c.random(32), secret = c.random(32), kit = c.random(32), k = await c.secretKeys(kit, "kit");
  newKeys = {
    account, id: await c.newIdentity(), creds: await makeCredentials(me.id, password, secret, account),
    kit: { auth: c.b64(k.auth), box: c.b64(await c.seal(k.wrap, X.account(me.id, "kit"), account)) },
    // la chiave di recupero apre gli account di tutti: si rifa' solo se non c'e' nessun altro
    rec: me.recoveryShare && ((await db.get<RawPerson[]>("people")) ?? []).length <= 1 ? await c.newIdentity() : null,
  };
  return { secretKey: await c.toCode(secret), kit: await c.toCode(kit) };
}
export const forgetKeys = () => { newKeys = null; };
/** Torna i codici di riserva nuovi (null nell'app, che non li ha). */
export async function changeKeys(): Promise<string[] | null> {
  const f = newKeys; if (!f) throw new ApiError(410, { error: "scaduto" });
  if (await db.get("ricostruzione")) throw fail(t("Prima lascia finire la ricostruzione del server.", "Let the server rebuild finish first."));
  await sync();
  if (state.link !== "online") throw new ApiError(0, { error: "rete" });
    const done = await navigator.locks.request("safe-sync", async () => {
    const k = keys, me = state.me, profile = state.profile; if (!k || !me || !profile) throw new ApiError(401, { error: "accesso" });
    if ((await db.all("outbox")).length) throw fail(t("Ci sono modifiche non ancora sincronizzate. Aspetta che arrivino al server e riprova.", "Some changes have not been synced yet. Wait for them to reach the server and try again."));
    const raw = (await db.get<RawVault[]>("vaults")) ?? [];
    if (raw.length !== state.vaults.length || state.vaults.some((v) => v.frozen)) throw fail(t("Una cassaforte non si apre o non è aggiornata: prima va sistemata, altrimenti le sue voci andrebbero perse.", "A vault does not open or is not up to date: fix that first, or its items would be lost."));
    const own = state.vaults.filter((v) => v.role === "owner"), vaults = [];
    for (const v of own) vaults.push({ id: v.id, ...(await renewal(v.id, f.id.pub)) });
    const rec = me.recoveryShare ? (f.rec ?? (await recoveryIdentity())) : null, recPub = f.rec?.pub ?? me.recoveryPub;
    if (!f.rec && (await hashOf(recPub)) !== profile.recovery) throw fail(t("La chiave di recupero del server è cambiata. Avvisa l'amministratore.", "The server's recovery key has changed. Tell the administrator."));
    const next: Profile = { ...profile, n: profile.n + 1, recovery: await hashOf(recPub), mail: c.b64(await arrivalSeed()), vaults: Object.fromEntries(vaults.map((v) => [v.id, v.roster.body])) };
    const links = LOCAL ? [] : (await call("GET", "/link")).sends as { id: string; label: string }[];
    const body = {
      ...f.creds, profileRev: me.profileRev, vaults, publicId: f.id.pub, kit: f.kit,
      privateBox: c.b64(await c.seal(f.account, X.private(me.id), c.utf8(f.id.stored))), recoveryBox: await c.sealTo(recPub, X.recover(me.id), f.account),
      profileBox: await c.sealJson(f.account, X.profile(me.id), next), recovery: f.rec?.pub ?? null, share: rec ? await c.sealTo(f.id.pub, X.share(me.id), c.utf8(rec.stored)) : null,
      links: (await Promise.all(links.map(async (l) => { try { return [{ id: l.id, label: await c.sealJson(f.account, X.linkLabel(me.id, l.id), await c.openJson<string>(k.account, X.linkLabel(me.id, l.id), l.label)) }]; } catch { return []; } }))).flat(),
    };
    let r: { me: RawMe; codes: string[] | null };
    try { r = await call("POST", "/chiavi", body); } catch (e) {
      if (!(e instanceof ApiError) || e.status) throw e;
      // la risposta si e' persa: il cambio puo' essere riuscito. Lo dice la chiave pubblica che il server ha adesso
      const now = await call("GET", "/sync?since=0&epoca=").catch(() => null);
      if (!now) throw fail(t("La rete è caduta durante il cambio e non so se è riuscito. Tieni sia il foglio nuovo sia quello vecchio, poi riprova: se non funziona, esci e rientra con il foglio nuovo.", "The network dropped during the change and I cannot tell if it worked. Keep both the new sheet and the old one, then try again: if that fails, sign out and back in with the new sheet."));
      if ((await hashOf(now.me.publicId)) !== (await hashOf(f.id.pub))) throw e;
      r = { me: now.me, codes: null };
    }
    // cio' che c'e' qui e' chiuso con le chiavi vecchie: si riparte da vuoto, come su un dispositivo nuovo
    // (le chiavi vecchie si tolgono prima di lasciare il posto a una sincronizzazione in attesa, che le userebbe sui dati nuovi)
    keys = null; tabs.postMessage("esci"); stopLive(); care.clear(); forget(); await db.wipe();
    if (APP) await native("touchid-togli").catch(() => {});
    newKeys = null; return r;
  });
  try { await openWith(done.me, f.account); } catch (e) { left(); throw e; } // le chiavi sono cambiate: si rientra con il foglio nuovo
  await sync(); return done.codes;
}
export async function addPasskey(): Promise<boolean> {
  const k = keys!, me = state.me!, { options, token } = await call("POST", "/passkey"), a = await pk.create(options);
  const accountBox = a.prf ? c.b64(await c.seal((await c.secretKeys(a.prf, "passkey")).wrap, X.account(me.id, "passkey"), k.account)) : null;
  await call("POST", "/passkey/fine", { token, response: a.response, name: deviceName(), accountBox }); await sync(); return !!accountBox;
}
export async function newKit(): Promise<string> {
  const me = state.me!, s = c.random(32), k = await c.secretKeys(s, "kit");
  await call("POST", "/kit/nuovo", { auth: c.b64(k.auth), box: c.b64(await c.seal(k.wrap, X.account(me.id, "kit"), keys!.account)) }); await sync(); return c.toCode(s);
}
export const secretKeyCode = () => c.toCode(c.unb64(state.device!.secretKey));
export const deviceLink = (email: string, key: string) => `${publicOrigin()}/#chiave=${key}&email=${encodeURIComponent(email)}`;

// ---------- amministrazione ----------
export async function invite(label: string): Promise<string> {
  const { invite: tk } = await call("POST", "/admin/inviti", { label }), me = state.me!;
  return `${publicOrigin()}/#invito=${tk}.${me.id}.${await c.idHash(keys!.id.pub)}.${state.profile!.recovery}`;
}
async function recoveryIdentity(): Promise<c.Identity> {
  // l'autenticita' sta nell'impronta ricordata dal primo giorno, non in chi ha consegnato la copia
  const me = state.me!, id = await c.loadIdentity(c.text(await c.openFrom(keys!.id, X.share(me.id), me.recoveryShare!)));
  if ((await hashOf(id.pub)) !== state.profile!.recovery) throw fail(t("La chiave di recupero non corrisponde.", "The recovery key does not match."));
  return id;
}
export async function setUserRole(user: string, role: "admin" | "user") {
  const share = role === "admin" ? await c.sealTo(person(user).publicId, X.share(user), c.utf8((await recoveryIdentity()).stored)) : undefined;
  await call("POST", `/admin/persone/${user}/ruolo`, { role, share });
}
export interface Reset { token: string; userId: string; email: string; name: string; account: Bytes }
async function checkAccount(r: any, account: Bytes): Promise<Reset> {
  const id = await c.loadIdentity(c.text(await c.open(account, X.private(r.userId), c.unb64(r.privateBox))));
  if ((await c.idHash(id.pub)) !== (await c.idHash(r.publicId))) throw new c.CryptoError("identita'");
  return { token: r.token, userId: r.userId, email: r.email, name: r.name, account };
}
export async function resetBegin(user: string, code: string): Promise<Reset> {
  // tutto quello che puo' andare storto qui si controlla prima di consumare il codice della persona
  const rec = await recoveryIdentity(), who = person(user), r = await call("POST", `/admin/persone/${user}/reset`, { code });
  if (r.userId !== user || (await hashOf(r.publicId)) !== (await hashOf(who.publicId))) throw fail(t("Il server ha mandato i dati di un'altra persona. Reset fermato.", "The server sent another person's data. Reset stopped."));
  return checkAccount(r, await c.openFrom(rec, X.recover(user), r.recoveryBox));
}
/** Password nuova e chiave segreta nuova; torna quella nuova, da consegnare alla persona. */
export async function resetFinish(r: Reset, password: string): Promise<string> {
  const secret = c.random(32); await call("POST", "/admin/reset", { token: r.token, ...(await makeCredentials(r.userId, password, secret, r.account)) }); return c.toCode(secret);
}
export async function kitBegin(email: string, kit: string, code: string): Promise<Reset> {
  if (LOCAL) {
    const { me } = (await call("GET", "/io")) as { me: RawMe & { kitBox?: string } }, k = await c.secretKeys(await c.fromCode(kit), "kit");
    if (!me.kitBox) throw fail(t("Questo caveau non ha un kit di recupero.", "This vault has no recovery kit."));
    let account: Bytes; try { account = await c.open(k.wrap, X.account(me.id, "kit"), c.unb64(me.kitBox)); } catch { throw new ApiError(403, { error: "credenziali" }); }
    return checkAccount({ token: "", userId: me.id, email: me.email, name: me.name, publicId: me.publicId, privateBox: me.privateBox }, account);
  }
  const k = await c.secretKeys(await c.fromCode(kit), "kit"), r = await call("POST", "/kit", { email, auth: c.b64(k.auth), code });
  return checkAccount(r, await c.open(k.wrap, X.account(r.userId, "kit"), c.unb64(r.kitBox)));
}
export async function kitFinish(r: Reset, password: string): Promise<string> {
  if (LOCAL) {
    const secret = c.random(32); await call("POST", "/password", await makeCredentials(r.userId, password, secret, r.account));
    pendingOpen = { me: ((await call("GET", "/io")) as { me: RawMe }).me, account: r.account }; return c.toCode(secret);
  }
  const secret = c.random(32), { me } = await call("POST", "/kit/fine", { token: r.token, device: deviceName(), ...(await makeCredentials(r.userId, password, secret, r.account)) });
  pendingOpen = { me, account: r.account }; return c.toCode(secret);
}

// ---------- allegati ----------
const FILE_MAX = 25 * 1024 * 1024;
/** Byte verso e dal server, fuori da JSON (25 MB in base64 sarebbero un terzo in piu'). Gli errori arrivano comunque in JSON. */
async function bytes(method: string, path: string, body?: Bytes): Promise<Response> {
  plainPath(path);
  let r: Response;
  try { r = await fetch(`${remote.base}/api${path}`, { method, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(300000), ...(body ? { ...net({ "Content-Type": "application/octet-stream" }), body } : net()) }); }
  catch { throw new ApiError(0, { error: "rete" }); }
  if (r.ok) return r;
  if (!(r.headers.get("content-type") ?? "").includes("application/json")) throw new ApiError(0, { error: "rete" });
  throw new ApiError(r.status, await r.json());
}
/** Link e icone vivono solo sul server, e gli allegati finche' non sono arrivati anche qui: senza rete si dice chiaro, invece del generico "non risponde". */
const offline = (e: unknown) => (e instanceof ApiError && e.status === 0 ? fail(t("Per allegati, link e icone serve la rete: ora il server non si raggiunge. Riprova quando sei collegato.", "Attachments, links and icons need the network: the server cannot be reached right now. Try again when you are online.")) : e);
/** La voce deve essere gia' sul server: un file si lega solo a una voce che esiste, cosi' se ne va con lei e non resta orfano. */
async function arrived(vault: string, item: string) {
  for (let i = 0; ; i++) {
    const there = await db.one<RawItem>("items", item), wait = await db.one<Outgoing>("outbox", item);
    if (wait?.box === null) throw new ApiError(409, { error: "voce_assente" }); // sta per essere eliminata
    if (there?.vault === vault && there.blob && !there.deleted) return;
    if (i === 2) throw new ApiError(409, { error: "voce_assente" });
    await sync();
    if (state.link !== "online") throw offline(new ApiError(0, { error: "rete" }));
  }
}
/** Si cifra qui con una chiave nuova a 256 bit, legata all'id del file; la chiave torna dentro l'Attachment, che vive cifrato nella voce. */
export async function uploadFile(vault: string, item: string, file: Blob, name: string): Promise<Attachment> {
  if (!keys) throw new ApiError(401, { error: "accesso" });
  if (file.size > FILE_MAX) throw fail(t("Il file supera i 25 MB.", "The file is larger than 25 MB."));
  if (!state.vaults.some((v) => v.id === vault && v.role !== "reader")) throw new ApiError(403, { error: "permesso" });
  try {
    await arrived(vault, item);
    const id = uuid(), key = c.random(32), box = await c.seal(key, X.file(id), new Uint8Array(await file.arrayBuffer()));
    await bytes("PUT", `/allegati/${id}?vault=${vault}&item=${item}`, box);
    if (mirror()) await db.files.put(id, box).catch(() => {}); // senza spazio qui, resta comunque sul server
    return { id, name: name.trim().slice(0, 255) || "file", size: file.size, type: file.type.slice(0, 120) || "application/octet-stream", key: c.b64(key) };
  } catch (e) { throw offline(e); }
}
/** Tipi che il browser mostra senza eseguire niente; il resto (HTML, SVG, script) torna come byte qualsiasi, da scaricare. */
const SHOWN = /^(image\/(png|jpeg|gif|webp|avif|bmp)|application\/pdf|text\/plain|audio\/[\w.+-]+|video\/[\w.+-]+)$/;
export async function openFile(vault: string, a: Attachment): Promise<Blob> {
  const open = (b: Bytes) => c.open(c.unb64(a.key), X.file(a.id), b), here = await db.files.get(a.id).catch(() => null);
  let plain: Bytes | null = here ? await open(here).catch(() => null) : null; // rovinato qui: si riprende dal server
  if (!plain) { let r: Response; try { r = await bytes("GET", `/allegati/${a.id}?vault=${vault}`); } catch (e) { throw offline(e); } plain = await open(new Uint8Array(await r.arrayBuffer())); }
  return new Blob([plain], { type: SHOWN.test(a.type) ? a.type : "application/octet-stream" });
}
/** Da chiamare dopo aver salvato la voce senza quel file: se si chiama prima e il salvataggio non va, la voce punta a un file che non c'e' piu'. */
export async function dropFile(id: string): Promise<void> { try { await call("DELETE", `/allegati/${id}`); } catch (e) { throw offline(e); } await db.files.drop(id).catch(() => {}); }

/** Quanto spazio possono prendere gli allegati su un dispositivo. */
const COPY_MAX = 1024 ** 3;
/** Nell'app senza server gli allegati sono gia' qui; l'estensione del browser tiene solo le voci. */
const mirror = () => !LOCAL && !remote.base;
let copying = false;
/** Dopo ogni sincronizzazione: scarica gli allegati che mancano e toglie quelli che nessuna voce usa piu'. */
async function keepFiles() {
  const k = keys; if (copying || !k || !mirror() || state.link !== "online" || (await db.get("ricostruzione"))) return; copying = true;
  try {
    const list = [...state.items.values()].flatMap((e) => (e.data.files ?? []).map((f) => ({ f, vault: e.vault }))), want = new Set(list.map((x) => x.f.id)), here = await db.files.ids();
    if (keys !== k || state.phase !== "open") return;
    if (!unread) for (const id of here) if (!want.has(id)) { await db.files.drop(id); here.delete(id); }
    const count = () => patch({ copy: { files: want.size, here: [...want].filter((id) => here.has(id)).length } }); count();
    let used = list.reduce((n, x) => n + (here.has(x.f.id) ? x.f.size : 0), 0);
    for (const { f, vault } of list) {
      if (here.has(f.id) || used + f.size > COPY_MAX) continue;
      let box: Bytes;
      try { box = new Uint8Array(await (await bytes("GET", `/allegati/${f.id}?vault=${vault}`)).arrayBuffer()); }
      catch (e) { if (e instanceof ApiError && e.status === 404) continue; return; } // rete o troppe richieste: al prossimo giro
      try { await c.open(c.unb64(f.key), X.file(f.id), box); } catch { continue; } // non e' quello giusto: non si tiene
      if (keys !== k) return;
      await db.files.put(f.id, box); here.add(f.id); used += f.size;
      if (keys !== k) { if (!(await db.get("device"))) await db.files.clear(); return; } // usciti nel frattempo
      count();
    }
  } catch (e) { console.error(e); /* spazio finito: le voci non ne risentono */ } finally { copying = false; }
}

// ---------- ricostruire il server da questo dispositivo ----------
// Il server si e' rotto e ne parte uno vuoto: si crea un account nuovo (chiavi nuove, stessa password) e ci si ricarica tutto
// quello che c'e' qui. Il server non sa niente di particolare: vede un'iscrizione e dei salvataggi normali.
interface Todo {
  vaults: { id: string; name: string; color: number }[];
  items: { id: string; /** null = Personale */ vault: string | null; data: Item }[];
  /** ogni allegato si ricifra con una chiave nuova: gli id di prima possono essere gia' presi da un'altra persona */
  files: { from: string; fromKey: string; id: string; key: string; item: string; vault: string | null }[];
}
let rescue: { todo: Todo; prefs: Prefs; profile: (personal: string) => Partial<Profile> } | null = null;
/** Cosa si puo' ricaricare da qui; missing: allegati che questo dispositivo non ha. */
export async function rebuildInfo() {
  const files = [...state.items.values()].flatMap((e) => (e.data.files ?? []).map((f) => ({ id: f.id, name: f.name, item: e.data.title }))), here = await db.files.ids();
  return { items: state.items.size, files: files.length, missing: files.filter((f) => !here.has(f.id)), unread, travel: !!state.me?.travel };
}
/** `code`: il codice di avvio del server nuovo, oppure l'invito di chi l'ha gia' ricostruito. */
export async function rebuildBegin(code: string, password: string): Promise<void> {
  const k = keys, me = state.me, d = state.device; if (!k || !me || !d) throw new ApiError(401, { error: "accesso" });
  if (await db.get("ricostruzione")) throw fail(t("C'è già una ricostruzione in corso.", "A rebuild is already in progress."));
  await unwrap(me, password, c.unb64(d.secretKey));
  const inv = /#(?:.*&)?invito=([^&\s]+)/.exec(code)?.[1].split("."), invite: Invite | null = inv?.length === 4 ? { token: inv[0], admin: inv[1], adminHash: inv[2], recovery: inv[3] } : null;
  if (!invite && !(await call("GET", "/stato")).setup) throw fail(t("Questo server ha già degli account: si può ricostruire solo un server vuoto. Se l'ha già ricostruito qualcun altro, fatti mandare un invito e incollalo qui.", "This server already has accounts: only an empty server can be rebuilt. If someone else has already rebuilt it, ask them for an invite and paste it here."));
  const r = await call("POST", "/registrazione", { code: invite ? undefined : code.trim(), invite: invite?.token, email: d.email });
  const here = await db.files.ids(), shared = state.vaults.filter((v) => v.kind === "shared"), ids = new Map<string, string | null>(shared.map((v) => [v.id, uuid()])), files: Todo["files"] = [], items: Todo["items"] = [];
  for (const v of state.vaults) if (v.kind === "personal") ids.set(v.id, null);
  for (const e of state.items.values()) {
    const id = uuid(), vault = ids.get(e.vault) ?? null, keep = (e.data.files ?? []).filter((f) => here.has(f.id)).map((f) => { const n = { ...f, id: uuid(), key: c.b64(c.random(32)) }; files.push({ from: f.id, fromKey: f.key, id: n.id, key: n.key, item: id, vault }); return n; });
    items.push({ id, vault, data: { ...e.data, files: keep.length ? keep : undefined, n: 1, ...(e.data.trashedAt ? { trashedAt: Date.now() } : {}) } });
  }
  // chi non era proprietario tiene una copia sua: quella vera la ricrea il proprietario
  const todo: Todo = { vaults: shared.map((v) => ({ id: ids.get(v.id)!, name: v.role === "owner" ? v.name : t(`${v.name} (copia)`, `${v.name} (copy)`), color: v.color })), items, files };
  const p = state.profile!, mail = c.b64(await arrivalSeed()), move = <T,>(m: Record<string, T> | undefined, personal: string) => (m ? Object.fromEntries(Object.entries(m).filter(([v]) => ids.has(v)).map(([v, x]) => [ids.get(v) ?? personal, x])) : undefined);
  if (keys !== k) throw new ApiError(401, { error: "accesso" });
  drop();
  rescue = { todo, prefs: p.prefs, profile: (personal) => ({ folders: move(p.folders, personal), folderStyle: move(p.folderStyle, personal), mail, ...(p.trash ? { trash: { ...p.trash, since: Date.now(), shared: Date.now() } } : {}) }) };
  patch({ ...CLOSED, phase: "register", invite, syncing: false, rebuild: { reg: { ...r, email: d.email, name: me.name, password }, left: 0, error: null } });
}
/** Ci si ripensa prima di aver finito l'iscrizione: qui non e' cambiato niente. */
export function rebuildCancel() { rescue = null; prepared = null; patch({ phase: "locked", invite: null, rebuild: null }); }
let restoring = false;
/** Carica quello che resta. Ogni passo si puo' ripetere senza doppioni: gli id sono gia' decisi. */
async function restore(): Promise<void> {
  const k = keys, me = state.me; if (restoring || !k || !me || state.link !== "online") return;
  const raw = await db.get<{ user: string; box: string }>("ricostruzione"); if (!raw || raw.user !== me.id) { if (state.rebuild && !state.rebuild.reg) patch({ rebuild: null }); return; }
  restoring = true; let left = 0;
  const show = (error: string | null = null) => { if (keys === k) patch({ rebuild: { reg: null, left, error } }); };
  try {
    await navigator.locks.request("safe-ricostruzione", async () => {
      const now = await db.get<{ user: string; box: string }>("ricostruzione"); if (!now) return;
      const todo = await c.openJson<Todo>(k.account, X.rescue(me.id), now.box), personal = state.vaults.find((v) => v.kind === "personal")!.id, box = (x: Todo) => c.sealJson(k.account, X.rescue(me.id), x);
      const same = () => { if (keys !== k) throw new ApiError(0, { error: "rete" }); };
      left = todo.items.length + todo.files.length; show();
      for (const v of todo.vaults) if (!state.vaults.some((x) => x.id === v.id)) { await createVault(v.name, v.color, [], v.id); same(); }
      if (todo.items.length) {
        const outs: Outgoing[] = await Promise.all(todo.items.map(async (i) => { const vault = i.vault ?? personal; return { id: i.id, vault, baseRev: 0, stamp: uuid(), box: await c.sealJson(k.account, X.out(i.id, vault), i.data) }; }));
        todo.items = []; const next = { user: me.id, box: await box(todo) }; same();
        await db.write((s) => { for (const o of outs) s("outbox").put(o); s("kv").put(next, "ricostruzione"); }); await load();
      }
      await sync(); same();
      const waiting = (await db.all("outbox")).length; left = waiting + todo.files.length; show();
      if (waiting) return; // un'altra sincronizzazione riprende da qui
      while (todo.files.length) {
        const f = todo.files[0], vault = f.vault ?? personal, old = await db.files.get(f.from);
        if (old && state.items.get(f.item)?.data.files?.some((x) => x.id === f.id)) {
          const data = await c.seal(c.unb64(f.key), X.file(f.id), await c.open(c.unb64(f.fromKey), X.file(f.from), old)); same();
          try { await arrived(vault, f.item); await bytes("PUT", `/allegati/${f.id}?vault=${vault}&item=${f.item}`, data); } catch (e) { if (!(e instanceof ApiError) || e.status !== 409 || e.code !== "conflitto") throw e; } // gia' arrivato, si era persa la risposta
          same(); await db.files.put(f.id, data);
        }
        todo.files.shift(); const next = { user: me.id, box: await box(todo) }; same(); await db.set("ricostruzione", next); left = todo.files.length; show();
      }
      same(); await db.write((s) => { s("kv").delete("ricostruzione"); });
      patch({ rebuild: null });
    });
  } catch (e) { if (!(e instanceof ApiError && e.status === 0)) { console.error(e); show(message(e)); } } finally { restoring = false; }
}

// ---------- link per chi non ha Safe ----------
/** Solo cio' che serve a chi riceve: niente passkey (la chiave privata non esce mai), cronologia, allegati, cartelle, preferiti, contatore. */
const snapshot = (d: Item): Item => { const { history: _h, files: _f, n: _n, folder: _d, fav: _v, trashedAt: _t, tags: _g, rotate: _r, passwordAt: _p, passkeys: _k, seal: _s, ...rest } = d; return rest; };
const LINK = /^#?(?:s=)?([A-Za-z0-9_-]{16,64})\.([A-Za-z0-9_-]{43})$/;
export async function createSend(data: Item, o: { expires: number; views: number | null; password?: string }): Promise<{ id: string; url: string }> {
  const k = keys!, me = state.me!, id = c.b64(c.random(16)), link = c.random(32), pw = o.password ? o.password : null, salt = pw ? c.random(32) : undefined;
  const lk = await c.linkKeys(pw ? argon : null, link, pw, salt, pw ? c.KDF : undefined);
  try {
    await call("POST", "/link", {
      id, expires: Math.round(o.expires), views: o.views, gate: c.b64(lk.gate), salt: salt ? c.b64(salt) : null, kdf: pw ? c.KDF : undefined,
      blob: await c.sealJson(lk.content, X.link(id), { item: snapshot(data) }), label: await c.sealJson(k.account, X.linkLabel(me.id, id), data.title || ""),
    });
  } catch (e) { throw offline(e); }
  // la chiave sta dopo il #: il browser non la manda mai al server, nemmeno a chi apre il link
  return { id, url: `${publicOrigin()}/#s=${id}.${c.b64(link)}` };
}
export async function listSends(): Promise<{ id: string; label: string; createdAt: number; expiresAt: number; views: number; maxViews: number | null; locked: boolean }[]> {
  const k = keys!, me = state.me!; let sends: any[];
  try { ({ sends } = await call("GET", "/link")); } catch (e) { throw offline(e); }
  return Promise.all(sends.map(async (x) => {
    let label = "?"; try { label = await c.openJson<string>(k.account, X.linkLabel(me.id, x.id), x.label); } catch { /* etichetta illeggibile: il link si puo' comunque revocare */ }
    return { id: x.id, label, createdAt: x.createdAt, expiresAt: x.expiresAt, views: x.views, maxViews: x.maxViews, locked: !!x.locked };
  }));
}
export async function revokeSend(id: string): Promise<void> { try { await call("DELETE", `/link/${id}`); } catch (e) { throw offline(e); } }
/** Funziona senza sessione. Prima si chiede solo se serve la password (non consuma niente), poi si apre con la prova giusta. */
export async function openSend(fragment: string, password?: string): Promise<{ item: Item; expiresAt: number; left: number | null } | { needPassword: true }> {
  const m = LINK.exec(fragment.trim());
  if (!m) throw fail(t("Il link è incompleto: controlla di averlo copiato tutto.", "The link is incomplete: check that you copied all of it."));
  const [, id, k] = m, info = await call("GET", `/link/${id}`);
  if (info.locked && !password) return { needPassword: true };
  const lk = await c.linkKeys(info.locked ? argon : null, c.unb64(k), info.locked ? password! : null, info.locked ? c.unb64(info.salt) : undefined, info.locked ? info.kdf : undefined);
  const r = await call("POST", `/link/${id}/apri`, { gate: c.b64(lk.gate) });
  return { item: fit((await c.openJson<{ item: Item }>(lk.content, X.link(id), r.blob)).item), expiresAt: r.expiresAt, left: r.maxViews === null ? null : Math.max(0, r.maxViews - r.views) };
}

// ---------- password violate ----------
/** k-anonimato: dal dispositivo escono solo i primi 5 caratteri dello SHA-1, e passano dal server di casa. Il confronto si fa qui. */
export async function breached(passwords: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>(), by = new Map<string, { rest: string; pw: string }[]>();
  for (const pw of new Set(passwords)) {
    if (!pw) continue;
    const h = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-1", new TextEncoder().encode(pw))), (b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
    const l = by.get(h.slice(0, 5)) ?? []; l.push({ rest: h.slice(5), pw }); by.set(h.slice(0, 5), l);
  }
  const prefixes = [...by.keys()];
  try {
    for (let i = 0; i < prefixes.length; i += 4) await Promise.all(prefixes.slice(i, i + 4).map(async (p) => {
      const { range } = (await call("GET", `/violate/${p}`)) as { range: string }, seen = new Map<string, number>();
      for (const line of range.split(/\r?\n/)) { const [rest, n] = line.split(":"); if (rest && n) seen.set(rest, Number(n)); }
      for (const x of by.get(p)!) out.set(x.pw, seen.get(x.rest) ?? 0); // le righe di riempimento hanno 0: e' giusto cosi'
    }));
  } catch (e) { throw offline(e); }
  return out;
}

// ---------- icone ----------
/** Il server scarica l'immagine per noi (con i controlli contro gli indirizzi interni) e la manda come file da non interpretare. */
export async function fetchIcon(url: string): Promise<Blob> {
  if (lender) return lender.icon(url);
  let r: Response; try { r = await bytes("GET", `/icona?url=${encodeURIComponent(url)}`); } catch (e) { throw offline(e); }
  const type = r.headers.get("content-type") ?? "";
  if (!/^image\/(png|jpeg|gif|webp|x-icon|avif|bmp)$/.test(type)) throw new ApiError(415, { error: "immagine" });
  return new Blob([await r.arrayBuffer()], { type });
}

// ---------- modalita' viaggio ----------
/** Attivandola, le casseforti segnate spariscono da tutti i dispositivi alla prossima sincronizzazione; disattivandola tornano intere.
 * Serve la conferma recente in entrambi i casi. Una modifica in coda per una di quelle casseforti andrebbe persa o fuori posto: prima si aspetta che parta. */
export async function setTravel(on: boolean): Promise<void> {
  if (on) {
    const away = new Set(state.vaults.filter((v) => v.hide).map((v) => v.id)), n = (await db.all<Outgoing>("outbox")).filter((o) => away.has(o.vault)).length;
    if (n) throw fail(t(`Ci sono ${n} modifiche non ancora sincronizzate nelle casseforti da nascondere. Aspetta che partano (serve la rete) e riprova.`, `There are ${n} unsynced changes in the vaults to hide. Wait for them to sync (you need the network) and try again.`));
  }
  try { await call("PUT", "/viaggio", { on }); } catch (e) { throw offline(e); }
  await sync();
}
export async function setHidden(vault: string, hide: boolean): Promise<void> {
  try { await call("PUT", `/casseforti/${vault}/nascosta`, { hide }); } catch (e) { throw offline(e); }
  await sync();
}

// ---------- copie ----------
export interface ExportFile { app: "Safe"; v: 1; salt: string; kdf: c.Kdf; box: string }
const exportKey = async (password: string, salt: Bytes, kdf: c.Kdf) => (await c.passwordKeys(argon, password, new Uint8Array(32), salt, kdf)).wrap;
export async function exportFile(password: string): Promise<string> {
  const salt = c.random(32), items = [...state.items.values()].map((e) => ({ ...e.data, vault: state.vaults.find((v) => v.id === e.vault)?.name }));
  return JSON.stringify({ app: "Safe", v: 1, salt: c.b64(salt), kdf: c.KDF, box: await c.sealJson(await exportKey(password, salt, c.KDF), "esportazione", { items }) } satisfies ExportFile);
}
export async function readExport(f: ExportFile, password: string): Promise<Item[]> {
  try { return (await c.openJson<{ items: (Item & { vault?: string })[] }>(await exportKey(password, c.unb64(f.salt), f.kdf), "esportazione", f.box)).items.map(({ vault: _, files: _f, ...i }) => fit(i)); } catch { throw fail(t("Password del file non corretta.", "Wrong file password.")); }
}
