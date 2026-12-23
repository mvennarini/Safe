// Le operazioni di Safe. Il server controlla chi puo' fare cosa e custodisce blocchi cifrati; non vede mai password,
// chiavi o nomi delle voci. Ogni lettura e scrittura e' limitata alle casseforti di chi la chiede.
import crypto from "node:crypto";
import {
  generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse,
} from "@simplewebauthn/server";
import type { Row, Store } from "./db.ts";
import { checkTotp, decrypt, encrypt, keyed, Limits, newTotp, same, sha, token } from "./secure.ts";
import { Err, Raw, type Handler, type Limit, type Req, type Route } from "./http.ts";
import { fetchIcon, pwnedRange, releases, type Net } from "./fuori.ts";
import { updateRoute } from "./versioni.ts";

const MIN = 60e3, DAY = 24 * 3600e3;
const IDLE = 30 * DAY, ABSOLUTE = 90 * DAY, REAUTH = 5 * MIN;

// ---------- controlli sui dati in ingresso ----------
const bad = (what: string): never => { throw new Err(400, "dati", { campo: what }); };
const str = (v: unknown, what: string, max = 200, min = 1): string => (typeof v === "string" && v.trim().length >= min && v.length <= max ? v.trim() : bad(what));
/** Un testo da confrontare: qualsiasi altra cosa vale vuoto. `String()` su un oggetto preparato apposta da' un errore interno, e una riga nel registro. */
const word = (v: unknown): string => (typeof v === "string" ? v : "");
const blob = (v: unknown, what: string, max = 40_000, min = 40): string => (typeof v === "string" && v.length >= min && v.length <= max && /^[A-Za-z0-9_-]+$/.test(v) ? v : bad(what));
const id = (v: unknown, what = "id"): string => (typeof v === "string" && /^[A-Za-z0-9_-]{16,64}$/.test(v) ? v : bad(what));
const int = (v: unknown, what: string): number => (Number.isSafeInteger(v) && (v as number) >= 0 ? (v as number) : bad(what));
const one = <T extends string>(v: unknown, of: readonly T[], what: string): T => (of.includes(v as T) ? (v as T) : bad(what));
const list = (v: unknown, what: string, max: number): any[] => (Array.isArray(v) && v.length <= max && v.every((x) => x && typeof x === "object") ? v : bad(what));
const email = (v: unknown): string => { const e = str(v, "email", 200, 3).toLowerCase(); return /^[^\s@]+@[^\s@]+$/.test(e) ? e : bad("email"); };
function publicId(v: any): string {
  if (!v || typeof v !== "object") return bad("publicId");
  const p = { ecdh: blob(v.ecdh, "ecdh", 130, 130), kem: blob(v.kem, "kem", 2091, 2091), ecdsa: blob(v.ecdsa, "ecdsa", 130, 130), dsa: blob(v.dsa, "dsa", 3456, 3456) };
  return JSON.stringify(p);
}
const credentials = (b: any) => {
  const k = b.kdf ?? {};
  return { salt: blob(b.salt, "salt", 43, 43), kdf: JSON.stringify({ m: int(k.m, "kdf"), t: int(k.t, "kdf"), p: int(k.p, "kdf") }), auth: blob(b.auth, "auth", 43, 43), accountBox: blob(b.accountBox, "accountBox"), secretBox: blob(b.secretBox, "secretBox") };
};

export interface Quota { vault: number; user: number; page: number; /** allegati per proprietario (e per cassaforte) */ files?: number; /** un allegato, gia' cifrato */ file?: number }
/** `app`: dentro l'app per Mac, con una persona sola. Il server ascolta solo sul Mac e risponde solo all'app (vedi http.ts):
 *  niente codice di avvio, niente secondo fattore, niente sessioni. Le chiavi restano dove sono sempre state: password e chiave segreta.
 *  `bus` lo usa la cartella sincronizzata (cartella.ts) per dire ai dispositivi aperti che e' arrivato qualcosa. */
export interface Options { store: Store; url: URL; setupCode?: string; version: string; quota?: Quota; app?: boolean; bus?: { notify?: () => void; folder?: () => unknown; again?: () => void }; /** solo per le prove */ net?: Net; fetch?: typeof fetch }
/** Byte cifrati al massimo: per cassaforte (deve stare in un solo rinnovo di chiave), per proprietario, per pagina di sincronizzazione.
 * Gli allegati stanno a parte: 1 GiB per proprietario, 25 MiB l'uno (piu' il poco che aggiunge la cifratura). */
const QUOTA = { vault: 16e6, user: 64e6, page: 2e6 }, FILES = 1024 ** 3, FILE = 25 * 1024 ** 2 + 4096;

export function api(o: Options): Route[] {
  const s = o.store, limits = new Limits(s), rp = { id: o.url.hostname, origin: o.url.origin };
  // versioni di una voce che hanno perso contro un altro Mac della cartella: il dispositivo ne fa una copia in conflitto e le toglie
  if (o.app) s.run("CREATE TABLE IF NOT EXISTS lost (id TEXT PRIMARY KEY, vault_id TEXT NOT NULL, key_version INTEGER NOT NULL, blob TEXT NOT NULL, at INTEGER NOT NULL) STRICT");
  const quota: Quota = o.quota ?? QUOTA, filesQuota = quota.files ?? FILES, fileMax = quota.file ?? FILE;
  // Nuova a ogni avvio. Un dispositivo dice fin dove era arrivato e in quale epoca: se qui quel punto non esiste,
  // il database e' stato ripristinato da una copia piu' vecchia, anche se nel frattempo il contatore e' gia' risalito.
  const epoch = token().slice(0, 16);
  s.run("INSERT INTO epochs (id, first) VALUES (?, ?)", epoch, s.rev() + 1);
  const reached = (of: string | null, rev: number) => {
    const e = of ? s.get("SELECT n FROM epochs WHERE id = ?", of) : undefined; if (!e) return false;
    const next = s.get("SELECT first FROM epochs WHERE n > ? ORDER BY n LIMIT 1", e.n); return rev <= (next ? next.first - 1 : s.rev());
  };
  /** Le risposte grandi restano in memoria finche' non vengono lette: poche alla volta per persona. */
  const open = new Map<string, number>();
  const heavy = (r: Req, u: string) => {
    const n = open.get(u) ?? 0; if (n >= 8) throw new Err(429, "occupato");
    open.set(u, n + 1); r.res.once("close", () => { const k = open.get(u)! - 1; if (k) open.set(u, k); else open.delete(u); });
  };
  /** Rileggere tutto un caveau tiene occupato il server: una lettura alla volta, e fra una e l'altra passano le richieste di tutti. */
  let line: Promise<void> = Promise.resolve();
  const turn = () => (line = line.then(() => new Promise<void>((ok) => { setImmediate(ok); })));
  const users = () => Number(s.get("SELECT count(*) n FROM users")!.n);
  const hashAuth = (userId: string, auth: string) => keyed(s.key, `auth|${userId}`, auth);

  // cose brevi tenute in memoria: un riavvio le annulla e basta
  const pending = new Map<string, { kind: string; who: string; until: number; data: any }>();
  /** `who` e' chi ha gia' dimostrato qualcosa (invito, password, sessione): ognuno occupa al massimo 8 posti, i piu' vecchi cadono. */
  const hold = (kind: string, who: string, data: any, ms = 10 * MIN) => {
    const mine: string[] = [];
    for (const [k, v] of pending) if (v.until < Date.now()) pending.delete(k); else if (v.who === who) mine.push(k);
    for (const k of mine.slice(0, -7)) pending.delete(k);
    const t = token(); pending.set(sha(t), { kind, who, until: Date.now() + ms, data }); return t;
  };
  const peek = (t: unknown, kind: string) => { const p = typeof t === "string" ? pending.get(sha(t)) : undefined; if (!p || p.kind !== kind || p.until < Date.now()) throw new Err(410, "scaduto"); return p.data; };
  const take = (t: unknown, kind: string) => { const d = peek(t, kind); pending.delete(sha(t as string)); return d; };

  // Gettoni senza memoria, per chi non si e' ancora presentato: non occupano posto. Valgono una volta sola.
  const spent = new Map<string, number>();
  const ticket = (kind: string, data: object, ms: number) => { const b = Buffer.from(JSON.stringify({ ...data, kind, until: Date.now() + ms })).toString("base64url"); return `${b}.${keyed(s.key, "gettone", b)}`; };
  const redeem = (t: unknown, kind: string): any => {
    const [b, mac] = word(t).split(".");
    if (!b || !mac || !same(keyed(s.key, "gettone", b), mac)) throw new Err(410, "scaduto");
    const d = JSON.parse(Buffer.from(b, "base64url").toString("utf8")), now = Date.now();
    if (d.kind !== kind || d.until < now || spent.has(b)) throw new Err(410, "scaduto");
    return { ...d, spend: () => { for (const [k, u] of spent) if (u < now) spent.delete(k); spent.set(b, d.until); } };
  };

  const audit = (r: Req, action: string, actor: string | null, target: string | null = null, detail: string | null = null) =>
    s.run("INSERT INTO audit (at, actor, target, action, ip, detail, session) VALUES (?, ?, ?, ?, ?, ?, ?)", Date.now(), actor, target, action, r.ip, detail, r.sid ?? null);

  // ---------- sessioni ----------
  interface Me { user: Row; session: Row }
  function me(r: Req): Me {
    if (o.app) {
      // nell'app c'e' una persona sola, e arrivare fin qui vuol dire essere l'app: le chiavi servono comunque per leggere
      const all = s.all("SELECT * FROM users LIMIT 2"); if (all.length !== 1) throw new Err(401, "accesso");
      return { user: all[0], session: { id: "app", user_id: all[0].id, reauth_until: Infinity } };
    }
    const ss = r.cookie ? s.get("SELECT * FROM sessions WHERE hash = ?", sha(r.cookie)) : undefined;
    if (!ss) throw new Err(401, "accesso");
    if (ss.ended) throw new Err(401, ss.ended);
    const now = Date.now();
    if (now - ss.seen_at > IDLE || now - ss.created_at > ABSOLUTE) throw new Err(401, "accesso");
    const user = s.get("SELECT * FROM users WHERE id = ?", ss.user_id)!;
    if (user.status !== "active") throw new Err(401, "revocato");
    if (now - ss.seen_at > MIN) s.run("UPDATE sessions SET seen_at = ?, ip = ? WHERE id = ?", now, r.ip, ss.id);
    r.sid = ss.id;
    return { user, session: ss };
  }
  /** Le operazioni delicate vogliono la password o la passkey negli ultimi 5 minuti. */
  const fresh = (r: Req): Me => { const m = me(r); if (m.session.reauth_until < Date.now()) throw new Err(403, "conferma"); return m; };
  const admin = (r: Req, recent = false): Me => { const m = recent ? fresh(r) : me(r); if (m.user.role !== "admin") throw new Err(403, "permesso"); return m; };
  function startSession(r: Req, user: Row, device: unknown) {
    const t = token(), now = Date.now();
    // quelle chiuse si ricordano due anni: un dispositivo revocato deve saperlo anche se torna in rete dopo mesi
    s.run("DELETE FROM sessions WHERE (ended IS NULL AND seen_at < ?) OR seen_at < ?", now - ABSOLUTE, now - 730 * DAY);
    if (r.cookie) s.run("UPDATE sessions SET ended = 'uscito' WHERE hash = ? AND (ended IS NULL OR ended = 'password')", sha(r.cookie));
    r.sid = crypto.randomUUID();
    s.run("INSERT INTO sessions VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)", r.sid, sha(t), user.id, typeof device === "string" ? device.slice(0, 80) : "", r.ip, now, now, now + REAUTH);
    r.setCookie = t;
  }
  /** "revocato" fa anche cancellare la copia locale al dispositivo; "password" chiede solo di rientrare. */
  const endSessions = (userId: string, why: "revocato" | "password" | "uscito", except?: string) => {
    // un dispositivo che aspettava solo la password nuova ha ancora i dati: se viene revocato deve cancellarli
    s.run("UPDATE sessions SET ended = ? WHERE user_id = ? AND (ended IS NULL OR (ended = 'password' AND ? = 'revocato')) AND id <> ?", why, userId, why, except ?? "");
    hangUp(userId, (l) => l !== except);
  };

  // ---------- avvisi in tempo reale: solo "c'e' qualcosa di nuovo", mai contenuti ----------
  const live = new Map<string, Set<{ res: Req["res"]; session: string }>>();
  /** Chiude le connessioni e le toglie subito dall'elenco: scrivere su una gia' chiusa fermerebbe il server. */
  const hangUp = (userId: string, which: (session: string) => boolean) => { const set = live.get(userId); for (const l of [...(set ?? [])]) if (which(l.session)) { set!.delete(l); l.res.end(); } };
  const ping = (ids: Iterable<string>) => { for (const u of new Set(ids)) for (const l of live.get(u) ?? []) tell(l.res, "data: novita\n\n"); };
  /** Chi non legge piu' non deve far crescere la memoria: si stacca, e quando torna riparte da solo. */
  const tell = (res: Req["res"], m: string) => { if (res.writableLength > 16384) res.destroy(); else res.write(m); };
  if (o.bus) o.bus.notify = () => ping(s.all("SELECT id FROM users").map((u) => u.id as string));
  const everyone = () => s.all("SELECT id FROM users").map((u) => u.id as string);

  // ---------- avvisi alla persona: cosa e' successo al suo account, visto dal server (quindi anche quello che un intruso non puo' nascondere) ----------
  // le sue azioni che contano per la sicurezza, se fatte da un altro dispositivo; e quelle su di lei: tentativi falliti, interventi dell'amministratore
  const OWN = ["accesso", "kit_usato", "password_cambiata", "2fa_cambiata", "codici_nuovi", "kit_nuovo", "chiavi_cambiate", "passkey_aggiunta", "passkey_tolta", "dispositivo_revocato"];
  const ABOUT = ["accesso_fallito", "codice_errato", "password_reimpostata", "sospensione", "riattivazione", "ruolo"];
  const IN = (l: string[]) => `(${l.map(() => "?").join(", ")})`;
  // i tentativi falliti li puo' fare chiunque: hanno pochi posti loro, cosi' tanti insieme non nascondono un accesso riuscito
  const notices = (userId: string, session: string) => [...noticesOf(userId, session, ABOUT.slice(1), 25), ...noticesOf(userId, session, ["accesso_fallito"], 5, [])].sort((a, b) => Number(b.id) - Number(a.id));
  const noticesOf = (userId: string, session: string, about: string[], max: number, own = OWN) => s.all(
    `SELECT a.id, a.at, a.action kind, a.ip, a.detail, se.device FROM audit a LEFT JOIN sessions se ON se.id = a.session
     WHERE ((a.actor = ? AND a.action IN ${IN(own)}) OR (a.target = ? AND a.action IN ${IN(about)})) AND coalesce(a.session, '') <> ? ORDER BY a.id DESC LIMIT ${max}`,
    userId, ...own, userId, ...about, session);
  // chi e' in viaggio con questa cassaforte nascosta non riceve nemmeno l'avviso che e' cambiata
  const membersOf = (v: string) => s.all("SELECT m.user_id FROM members m JOIN users u ON u.id = m.user_id WHERE m.vault_id = ? AND NOT (m.hide AND u.travel)", v).map((m) => m.user_id as string);
  setInterval(() => { for (const set of live.values()) for (const l of set) tell(l.res, ": ok\n\n"); }, 25e3).unref();

  // ---------- secondo fattore ----------
  function secondFactor(user: Row, code: unknown): boolean {
    const key = `2fa|${user.id}`, w = limits.wait(key);
    if (w) throw new Err(429, "attendi", { secondi: w });
    const c = word(code).toUpperCase().replace(/[\s-]/g, "");
    const step = checkTotp(decrypt(s.key, `totp|${user.id}`, user.totp_box), c, user.totp_step);
    const ok = step !== null
      ? s.run("UPDATE users SET totp_step = ? WHERE id = ? AND totp_step < ?", step, user.id, step) === 1
      : c.length === 12 && s.run("DELETE FROM recovery_codes WHERE user_id = ? AND hash = ?", user.id, keyed(s.key, `codice|${user.id}`, c)) === 1;
    if (ok) limits.clear(key); else limits.fail(key);
    return ok;
  }
  function newCodes(userId: string): string[] {
    s.run("DELETE FROM recovery_codes WHERE user_id = ?", userId);
    const A = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"; // 32 simboli: nessuna preferenza nel resto della divisione
    return Array.from({ length: 10 }, () => {
      const c = Array.from(crypto.randomBytes(12), (b) => A[b & 31]).join("");
      s.run("INSERT INTO recovery_codes VALUES (?, ?)", userId, keyed(s.key, `codice|${userId}`, c));
      return c.match(/.{4}/g)!.join("-");
    });
  }
  const otpauth = (secret: string, mail: string) => `otpauth://totp/${encodeURIComponent(`Safe:${mail}`)}?secret=${secret}&issuer=Safe`;

  // ---------- quello che serve al dispositivo ----------
  function bundle(u: Row) {
    const share = s.get("SELECT box FROM recovery_shares WHERE user_id = ?", u.id);
    return {
      id: u.id, email: u.email, name: u.name, role: u.role, salt: u.salt, kdf: JSON.parse(u.kdf), accountBox: u.account_box, secretBox: u.secret_box, publicId: JSON.parse(u.public_id), privateBox: u.private_box,
      profileBox: u.profile_box, profileRev: u.profile_rev, travel: !!u.travel, kit: !!u.kit_hash, codes: Number(s.get("SELECT count(*) n FROM recovery_codes WHERE user_id = ?", u.id)!.n), resetAt: u.reset_at, resetBy: u.reset_by,
      passkeys: s.all("SELECT id, name, transports, account_box, created_at, used_at FROM passkeys WHERE user_id = ? ORDER BY created_at", u.id)
        .map((p) => ({ id: p.id, name: p.name, transports: JSON.parse(p.transports), accountBox: p.account_box, createdAt: p.created_at, usedAt: p.used_at })),
      recoveryPub: JSON.parse(s.get("SELECT public_id FROM recovery")!.public_id),
      recoveryShare: share?.box ?? null,
      // nell'app il kit si apre sul Mac stesso: la scatola serve qui (e' chiusa con il codice del kit)
      ...(o.app ? { kitBox: u.kit_box } : {}),
    };
  }

  // ---------- casseforti ----------
  const roleIn = (u: string, v: string) => s.get("SELECT role FROM members WHERE vault_id = ? AND user_id = ?", v, u)?.role as string | undefined;
  /** Chi non ha ancora accettato puo' solo guardare la proposta, accettarla o rifiutarla.
   * Una cassaforte nascosta mentre si e' in viaggio, per quella persona, non esiste: stessa risposta di una mai vista. */
  function needRole(u: string, v: string, ...roles: string[]) {
    const m = s.get("SELECT m.role, m.accepted, m.hide AND x.travel AS away FROM members m JOIN users x ON x.id = m.user_id WHERE m.vault_id = ? AND m.user_id = ?", v, u);
    if (!m || m.away) throw new Err(404, "non_trovato"); if (!roles.includes(m.role) || (roles.length < 3 && !m.accepted)) throw new Err(403, "permesso");
  }
  /** Lettura vera (allegati): qualsiasi ruolo, ma solo dopo aver accettato. */
  function needReader(u: string, v: string) {
    needRole(u, v, "owner", "editor", "reader");
    if (!s.get("SELECT 1 FROM members WHERE vault_id = ? AND user_id = ? AND accepted = 1", v, u)) throw new Err(403, "permesso");
  }
  /** Pagina nuova del registro dei membri. Il server controlla che dica il vero su cio' che sta per salvare; la firma la verificano i client. */
  function addRoster(vault: string, by: Row, b: any, members: { id: string; role: string }[]) {
    const body = str(b?.body, "registro", 120_000), cur = s.get("SELECT seq, key_version FROM vaults WHERE id = ?", vault)!;
    let r: any; try { r = JSON.parse(body); } catch { return bad("registro"); }
    if (r?.vault !== vault || r.by !== by.id || !Array.isArray(r.members) || body.length > 600 + r.members.length * 260) return bad("registro");
    if (Number(s.get("SELECT coalesce(sum(length(body) + length(sig) + length(pub)), 0) n FROM rosters WHERE vault_id = ?", vault)!.n) > 16e6) throw new Err(413, "spazio");
    if (r.seq !== cur.seq + 1 || r.version !== cur.key_version) throw new Err(409, "conflitto");
    const want = new Map(members.map((m) => [m.id, m.role]));
    if (r.members.length !== want.size || r.members.some((m: any) => want.get(m?.id) !== m.role)) throw new Err(409, "conflitto");
    s.run("INSERT INTO rosters VALUES (?, ?, ?, ?, ?)", vault, r.seq, body, blob(b.sig, "sig", 6500), by.public_id);
    s.run("UPDATE vaults SET seq = ? WHERE id = ?", r.seq, vault);
  }
  const membersNow = (v: string) => s.all("SELECT user_id id, role FROM members WHERE vault_id = ?", v).map((m) => ({ id: m.id as string, role: m.role as string }));
  function addMember(vault: string, userId: string, role: string, box: unknown, accepted: boolean, by = "") {
    if (!accepted) {
      // al massimo dieci proposte in attesa dalla stessa persona: una sola non deve poter occupare tutti i posti di un'altra
      const n = (sql: string, ...a: string[]) => Number(s.get(`SELECT count(*) n FROM members m WHERE m.user_id = ? AND m.accepted = 0${sql}`, userId, ...a)!.n);
      if (n("") >= 100 || n(" AND EXISTS (SELECT 1 FROM members o WHERE o.vault_id = m.vault_id AND o.user_id = ? AND o.role = 'owner' AND o.accepted = 1)", by) >= 10) throw new Err(413, "troppi_inviti");
    }
    s.run("INSERT INTO members (vault_id, user_id, role, box, accepted) VALUES (?, ?, ?, ?, ?)", vault, userId, role, blob(box, "box", 4096), accepted ? 1 : 0);
  }
  /** Togliere una persona: le voci restano agli altri, e un proprietario ricifrera' tutto con una chiave nuova. */
  function dropMember(v: string, u: string) {
    s.run("DELETE FROM members WHERE vault_id = ? AND user_id = ?", v, u);
    if (!membersNow(v).length) s.run("DELETE FROM vaults WHERE id = ?", v); else s.run("UPDATE vaults SET stale = 1 WHERE id = ?", v);
    s.nextRev();
  }

  // ---------- registrazione (primo avvio e inviti) ----------
  const registerBegin: Handler = (r) => {
    const key = `invito|${r.net}`, w = limits.wait(key);
    if (w) throw new Err(429, "attendi", { secondi: w });
    let invite: Row | null = null;
    if (users() === 0) {
      if (o.app) { /* il primo avvio dell'app: chi arriva qui e' l'app stessa */ }
      else if (!o.setupCode || !same(sha(word(r.body.code).trim().toUpperCase()), sha(o.setupCode))) { limits.fail(key); throw new Err(403, "codice"); }
    } else {
      invite = s.get("SELECT i.* FROM invites i JOIN users u ON u.id = i.created_by WHERE i.hash = ? AND i.expires_at > ? AND u.role = 'admin' AND u.status = 'active'", sha(word(r.body.invite)), Date.now()) ?? null;
      if (!invite) { limits.fail(key); throw new Err(403, "invito"); }
    }
    const mail = email(r.body.email);
    if (s.get("SELECT 1 FROM users WHERE email = ?", mail)) throw new Err(409, "email_usata");
    const userId = crypto.randomUUID(), totp = newTotp();
    return {
      token: hold("registrazione", invite?.hash ?? "avvio", { userId, totp, mail, invite: invite?.hash ?? null, role: invite?.role ?? "admin" }, 30 * MIN), userId, role: invite?.role ?? "admin",
      totp, otpauth: otpauth(totp, mail), recoveryPub: invite ? JSON.parse(s.get("SELECT public_id FROM recovery")!.public_id) : null,
    };
  };
  const registerFinish: Handler = (r) => {
    const p = peek(r.body.token, "registrazione"), b = r.body, c = credentials(b);
    p.tries = (p.tries ?? 0) + 1;
    if (p.tries > 10) { pending.delete(sha(b.token)); throw new Err(410, "scaduto"); }
    const step = o.app ? 0 : checkTotp(p.totp, word(b.code), 0);
    if (step === null) throw new Err(403, "codice");
    const pub = publicId(b.publicId), now = Date.now();
    const codes = s.tx(() => {
      if (p.invite) { if (s.run("DELETE FROM invites WHERE hash = ? AND expires_at > ? AND created_by IN (SELECT id FROM users WHERE role = 'admin' AND status = 'active')", p.invite, now) !== 1) throw new Err(403, "invito"); }
      else if (users() !== 0) throw new Err(409, "gia_configurato");
      if (s.get("SELECT 1 FROM users WHERE email = ?", p.mail)) throw new Err(409, "email_usata");
      s.run(`INSERT INTO users (id, email, name, role, salt, kdf, auth_hash, account_box, secret_box, public_id, private_box, recovery_box, profile_box, totp_box, totp_step, kit_hash, kit_box, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        p.userId, p.mail, str(b.name, "name", 80), p.role, c.salt, c.kdf, hashAuth(p.userId, c.auth), c.accountBox, c.secretBox, pub, blob(b.privateBox, "privateBox"), blob(b.recoveryBox, "recoveryBox"), blob(b.profileBox, "profileBox", 380_000),
        encrypt(s.key, `totp|${p.userId}`, p.totp), step, b.kit ? hashAuth(p.userId, blob(b.kit.auth, "kit", 43, 43)) : null, b.kit ? blob(b.kit.box, "kit") : null, now);
      const u = s.get("SELECT * FROM users WHERE id = ?", p.userId)!;
      if (!p.invite) {
        s.run("INSERT INTO recovery VALUES (1, ?)", publicId(b.recovery?.publicId));
        s.run("INSERT INTO recovery_shares VALUES (?, ?)", u.id, blob(b.recovery.share, "recovery"));
      }
      const v = b.vault ?? {};
      s.run("INSERT INTO vaults (id, kind, meta, created_at) VALUES (?, 'personal', ?, ?)", id(v.id), blob(v.meta, "meta", 4096), now);
      addMember(v.id, u.id, "owner", v.box, true); addRoster(v.id, u, v.roster, membersNow(v.id)); s.nextRev();
      return newCodes(u.id);
    });
    pending.delete(sha(b.token));
    if (!p.invite) o.setupCode = undefined;
    const u = s.get("SELECT * FROM users WHERE id = ?", p.userId)!;
    startSession(r, u, b.device);
    audit(r, p.invite ? "iscrizione" : "primo_avvio", u.id);
    ping(everyone());
    return { me: bundle(u), codes };
  };

  // ---------- accesso ----------
  const loginBegin: Handler = (r) => {
    const mail = email(r.body.email), u = s.get("SELECT salt, kdf FROM users WHERE email = ?", mail);
    // per un'email sconosciuta si risponde con un sale finto ma sempre uguale: non si scopre chi ha un account
    return u ? { salt: u.salt, kdf: JSON.parse(u.kdf) } : { salt: Buffer.from(keyed(s.key, "sale", mail), "base64url").subarray(0, 32).toString("base64url"), kdf: { m: 131072, t: 4, p: 1 } };
  };
  function checkAuth(r: Req, mail: string, auth: unknown, field: "auth_hash" | "kit_hash"): Row {
    const keys = [`login|${mail}|${r.net}`, `ip|${r.net}`], w = limits.wait(...keys);
    if (w) throw new Err(429, "attendi", { secondi: w });
    const u = s.get("SELECT * FROM users WHERE email = ?", mail);
    const ok = same(hashAuth(u?.id ?? "nessuno", blob(auth, "auth", 43, 43)), u?.[field] ?? keyed(s.key, "finto", mail));
    if (!u || !ok) { limits.fail(keys[0]); limits.fail(keys[1], 20); if (u && few(`falliti|${u.id}`, 10, 3600e3)) { audit(r, "accesso_fallito", null, u.id); ping([u.id]); } throw new Err(403, "credenziali"); }
    if (u.status !== "active") throw new Err(403, "sospeso");
    limits.clear(...keys);
    return u;
  }
  const login: Handler = (r) => { const u = checkAuth(r, email(r.body.email), r.body.auth, "auth_hash"); return { token: hold("accesso", u.id, { userId: u.id }, 5 * MIN) }; };
  const loginCode: Handler = (r) => {
    const p = peek(r.body.token, "accesso"), u = s.get("SELECT * FROM users WHERE id = ? AND status = 'active'", p.userId);
    if (!u) throw new Err(410, "scaduto");
    if (!secondFactor(u, r.body.code)) { audit(r, "codice_errato", null, u.id); ping([u.id]); throw new Err(403, "codice"); }
    pending.delete(sha(r.body.token));
    startSession(r, u, r.body.device); audit(r, "accesso", u.id, null, "password"); ping([u.id]);
    return { me: bundle(u) };
  };

  // ---------- passkey ----------
  async function passkeyOptions(kind: string, userId?: string) {
    const allow = userId ? s.all("SELECT id, transports FROM passkeys WHERE user_id = ?", userId) : [];
    const options = await generateAuthenticationOptions({ rpID: rp.id, userVerification: "required", allowCredentials: allow.map((k) => ({ id: k.id, transports: JSON.parse(k.transports) })) });
    return { options, token: ticket(kind, { challenge: options.challenge, userId }, 5 * MIN) };
  }
  async function passkeyCheck(r: Req, kind: string): Promise<{ u: Row; k: Row }> {
    const p = redeem(r.body.token, kind), res = r.body.response;
    const w = limits.wait(`ip|${r.net}`); if (w) throw new Err(429, "attendi", { secondi: w });
    const k = typeof res?.id === "string" ? s.get("SELECT * FROM passkeys WHERE id = ?", res.id) : undefined;
    const u = k && (!p.userId || p.userId === k.user_id) ? s.get("SELECT * FROM users WHERE id = ? AND status = 'active'", k.user_id) : undefined;
    const v = k && u ? await verifyAuthenticationResponse({
      response: res, expectedChallenge: p.challenge, expectedOrigin: rp.origin, expectedRPID: rp.id, requireUserVerification: true,
      credential: { id: k.id, publicKey: new Uint8Array(k.public_key), counter: Number(k.counter), transports: JSON.parse(k.transports) },
    }).catch(() => null) : null;
    if (!v?.verified) { limits.fail(`ip|${r.net}`, 20); throw new Err(403, "passkey"); }
    if (spent.has(word(r.body.token).split(".")[0])) throw new Err(410, "scaduto"); // due richieste insieme con lo stesso gettone
    p.spend();
    s.run("UPDATE passkeys SET counter = ?, used_at = ? WHERE id = ?", v.authenticationInfo.newCounter, Date.now(), k!.id);
    return { u: u!, k: k! };
  }
  const passkeyLogin: Handler = async (r) => {
    const { u, k } = await passkeyCheck(r, "passkey-accesso");
    startSession(r, u, r.body.device); audit(r, "accesso", u.id, null, "passkey"); ping([u.id]);
    return { me: bundle(u), passkey: k.id };
  };
  const passkeyAddBegin: Handler = async (r) => {
    const { user } = fresh(r);
    if (Number(s.get("SELECT count(*) n FROM passkeys WHERE user_id = ?", user.id)!.n) >= 30) throw new Err(413, "troppe_passkey");
    const options = await generateRegistrationOptions({
      rpName: "Safe", rpID: rp.id, userName: user.email, userDisplayName: user.name, userID: new TextEncoder().encode(user.id), attestationType: "none",
      excludeCredentials: s.all("SELECT id, transports FROM passkeys WHERE user_id = ?", user.id).map((k) => ({ id: k.id, transports: JSON.parse(k.transports) })),
      authenticatorSelection: { residentKey: "required", userVerification: "required" },
    });
    return { options, token: hold("passkey-nuova", user.id, { challenge: options.challenge, userId: user.id }, 5 * MIN) };
  };
  const passkeyAdd: Handler = async (r) => {
    const { user } = fresh(r), p = take(r.body.token, "passkey-nuova");
    if (p.userId !== user.id) throw new Err(410, "scaduto");
    const v = await verifyRegistrationResponse({ response: r.body.response, expectedChallenge: p.challenge, expectedOrigin: rp.origin, expectedRPID: rp.id, requireUserVerification: true }).catch(() => null);
    if (!v?.verified) throw new Err(403, "passkey");
    const c = v.registrationInfo.credential;
    s.run("INSERT INTO passkeys VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)", c.id, user.id, Buffer.from(c.publicKey), c.counter, JSON.stringify(c.transports ?? []),
      str(r.body.name, "name", 60), r.body.accountBox ? blob(r.body.accountBox, "accountBox", 4096) : null, Date.now());
    audit(r, "passkey_aggiunta", user.id); ping([user.id]);
    return {};
  };

  // ---------- sincronizzazione ----------
  const itemOut = (i: Row) => ({ id: i.id, vault: i.vault_id, blob: i.blob, keyVersion: i.key_version, rev: i.rev, deleted: !!i.deleted, at: i.updated_at });
  /** Voci a pagine: ci si ferma quando la risposta e' abbastanza grande e si dice da dove riprendere. */
  function page(rows: Iterable<Row>) {
    const items: object[] = []; let n = 0, last: Row | null = null;
    for (const i of rows) { if (n > quota.page) return { items, next: `${last!.rev}.${last!.id}` }; items.push(itemOut(i)); n += 300 + i.size; last = i; }
    return { items, next: null };
  }
  const cursor = (v: string | null): [number, string] => { const m = /^(\d{1,15})\.([A-Za-z0-9_-]{16,64})$/.exec(v ?? ""); return v === null ? [-1, ""] : m ? [Number(m[1]), m[2]] : bad("dopo"); };
  const sync: Handler = async (r) => {
    const who = me(r).user.id, after = r.query.get("dopo"), [cr, ci] = cursor(after), was = Number(r.query.get("since") ?? 0) || 0, known = reached(r.query.get("epoca"), was), since = known ? was : 0;
    // rileggere tutto da capo costa: 32 pagine bastano al caveau piu' grande, 300 al minuto lasciano spazio a ogni dispositivo
    if (!since || after !== null) rate(`tutto|${who}`, 300, MIN);
    heavy(r, who); if (!since || after !== null) await turn();
    const { user, session } = me(r), rev = s.rev(); // si rilegge dopo l'attesa: la sessione puo' essere finita intanto
    const out = page(s.each(`SELECT i.* FROM items i WHERE i.vault_id IN (SELECT vault_id FROM members WHERE user_id = ? AND accepted = 1 AND NOT (hide AND ?)) AND i.rev > ? AND (i.rev, i.id) > (?, ?) ORDER BY i.rev, i.id`, user.id, user.travel, since, cr, ci));
    if (after !== null) return out;
    return {
      ...out, rev, epoch, now: Date.now(), full: !known, rewound: !known && was > 0, me: bundle(user), ...(o.app ? {} : { notices: { seen: Number(user.notices_seen), list: notices(user.id, session.id) } }), ...(o.app ? { lost: s.all("SELECT id, vault_id vault, key_version keyVersion, blob FROM lost ORDER BY at LIMIT 200") } : {}),
      people: s.all("SELECT id, name, email, role, status, public_id FROM users ORDER BY name").map((p) => ({ id: p.id, name: p.name, email: p.email, role: p.role, active: p.status === "active", publicId: JSON.parse(p.public_id) })),
      vaults: s.all("SELECT v.*, m.role, m.box, m.accepted, m.hide FROM members m JOIN vaults v ON v.id = m.vault_id WHERE m.user_id = ? AND NOT (m.hide AND ?)", user.id, user.travel).map((v) => ({ id: v.id, kind: v.kind, meta: v.meta, keyVersion: v.key_version, seq: v.seq, tip: sha(s.get("SELECT body FROM rosters WHERE vault_id = ? AND seq = ?", v.id, v.seq)!.body), role: v.role, box: v.box, accepted: !!v.accepted, stale: !!v.stale, hide: !!v.hide, members: membersNow(v.id) })),
    };
  };
  const anyRole = ["owner", "editor", "reader"];
  const vaultItems: Handler = async (r, [v]) => { const [cr, ci] = cursor(r.query.get("dopo")); needReader(me(r).user.id, v); heavy(r, me(r).user.id); await turn(); needReader(me(r).user.id, v); return page(s.each("SELECT * FROM items WHERE vault_id = ? AND (rev, id) > (?, ?) ORDER BY rev, id", v, cr, ci)); };
  const roster: Handler = (r, [v]) => {
    const { user } = me(r); needRole(user.id, v, ...anyRole); heavy(r, user.id);
    return { links: s.all("SELECT body, sig, pub FROM rosters WHERE vault_id = ? AND seq > ? ORDER BY seq LIMIT 50", v, Number(r.query.get("da") ?? 0) || 0).map((l) => ({ body: l.body, sig: l.sig, pub: JSON.parse(l.pub) })) };
  };
  const accept: Handler = (r, [v]) => { const { user } = me(r); needRole(user.id, v, ...anyRole); s.run("UPDATE members SET accepted = 1 WHERE vault_id = ? AND user_id = ?", v, user.id); ping([user.id]); return {}; };
  const bytesIn = (v: string) => Number(s.get("SELECT coalesce(sum(size), 0) n FROM items WHERE vault_id = ?", v)!.n);
  const putItem: Handler = (r, [itemId]) => {
    const { user } = me(r), b = r.body, v = id(b.vault, "vault"), base = int(b.baseRev, "baseRev"), del = b.deleted === true, data = del ? null : blob(b.blob, "blob", 300_000);
    id(itemId);
    const out = s.tx(() => {
      needRole(user.id, v, "owner", "editor");
      const cur = s.get("SELECT * FROM items WHERE id = ?", itemId);
      if (cur && cur.vault_id !== v) throw new Err(404, "non_trovato");
      if ((cur?.rev ?? 0) !== base) throw new Err(409, "conflitto");
      const vault = s.get("SELECT key_version, stale FROM vaults WHERE id = ?", v)!;
      // dopo l'uscita di qualcuno si scrive solo con la chiave nuova: la vecchia la conosce anche chi e' uscito
      if (!del && (vault.key_version !== b.keyVersion || vault.stale)) throw new Err(409, "chiave");
      if (!cur && Number(s.get("SELECT count(*) n FROM items WHERE vault_id = ?", v)!.n) >= 20000) throw new Err(413, "troppe_voci");
      const more = (data?.length ?? 0) - (cur?.size ?? 0);
      if (more > 0) {
        if (bytesIn(v) + more > quota.vault) throw new Err(413, "spazio");
        for (const own of s.all("SELECT user_id FROM members WHERE vault_id = ? AND role = 'owner' AND accepted = 1", v))
          if (Number(s.get("SELECT coalesce(sum(i.size), 0) n FROM items i JOIN members m ON m.vault_id = i.vault_id WHERE m.user_id = ? AND m.role = 'owner' AND m.accepted = 1", own.user_id)!.n) + more > quota.user) throw new Err(413, "spazio");
      }
      const rev = s.nextRev();
      s.run("INSERT INTO items VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET size = excluded.size, blob = excluded.blob, key_version = excluded.key_version, rev = excluded.rev, deleted = excluded.deleted, updated_at = excluded.updated_at",
        itemId, v, vault.key_version, rev, del ? 1 : 0, Date.now(), data?.length ?? 0, data);
      // eliminata per sempre (il cestino e' un'altra cosa): i suoi allegati non servono piu' a nessuno
      if (del) s.run("DELETE FROM files WHERE vault_id = ? AND item_id = ?", v, itemId);
      return { rev };
    });
    ping(membersOf(v));
    return out;
  };
  const addVault: Handler = (r) => {
    const { user } = me(r), b = r.body;
    s.tx(() => {
      if (Number(s.get("SELECT count(*) n FROM members WHERE user_id = ? AND role = 'owner' AND accepted = 1", user.id)!.n) >= 100) throw new Err(413, "troppe_casseforti");
      s.run("INSERT INTO vaults (id, kind, meta, created_at) VALUES (?, 'shared', ?, ?)", id(b.id), blob(b.meta, "meta", 4096), Date.now());
      addMember(b.id, user.id, "owner", b.box, true);
      for (const m of list(b.members ?? [], "members", 200)) {
        if (m.id === user.id || !s.get("SELECT 1 FROM users WHERE id = ? AND status = 'active'", id(m.id))) bad("members");
        addMember(b.id, m.id, one(m.role, ["owner", "editor", "reader"], "role"), m.box, false, user.id);
      }
      addRoster(b.id, user, b.roster, membersNow(b.id)); s.nextRev();
    });
    audit(r, "cassaforte_creata", user.id); ping(membersOf(b.id));
    return {};
  };
  const editVault: Handler = (r, [v]) => {
    const { user } = me(r);
    s.tx(() => {
      needRole(user.id, v, "owner");
      if (s.run("UPDATE vaults SET meta = ? WHERE id = ? AND key_version = ?", blob(r.body.meta, "meta", 4096), v, int(r.body.keyVersion, "keyVersion")) !== 1) throw new Err(409, "chiave");
      s.nextRev();
    });
    ping(membersOf(v)); return {};
  };
  const deleteVault: Handler = (r, [v]) => {
    const { user } = fresh(r); needRole(user.id, v, "owner");
    if (s.get("SELECT kind FROM vaults WHERE id = ?", v)!.kind === "personal") throw new Err(403, "permesso");
    const who = membersOf(v);
    s.tx(() => { s.run("DELETE FROM vaults WHERE id = ?", v); s.nextRev(); });
    audit(r, "cassaforte_eliminata", user.id); ping(who); return {};
  };
  const setMember: Handler = (r, [v]) => {
    const { user } = me(r), b = r.body, who = id(b.user, "user"), role = one(b.role, ["owner", "editor", "reader"], "role");
    s.tx(() => {
      needRole(user.id, v, "owner");
      const vault = s.get("SELECT * FROM vaults WHERE id = ?", v)!;
      if (vault.kind === "personal") throw new Err(403, "permesso");
      if (vault.key_version !== b.keyVersion || vault.stale) throw new Err(409, "chiave");
      if (roleIn(who, v)) {
        if (who === user.id) throw new Err(403, "permesso");
        s.run("UPDATE members SET role = ? WHERE vault_id = ? AND user_id = ?", role, v, who);
      } else {
        if (!s.get("SELECT 1 FROM users WHERE id = ? AND status = 'active'", who)) throw new Err(404, "non_trovato");
        addMember(v, who, role, b.box, false, user.id);
      }
      addRoster(v, user, b.roster, membersNow(v)); s.nextRev();
    });
    audit(r, "condivisione", user.id, who, role); ping(membersOf(v)); return {};
  };
  const removeMember: Handler = (r, [v, who]) => {
    // togliere un altro, o uscire per ultimi (la cassaforte sparisce), distrugge dati come eliminarla: serve la stessa conferma
    const last = !s.get("SELECT 1 FROM members WHERE vault_id = ? AND user_id <> ?", v, who), { user } = who !== me(r).user.id || last ? fresh(r) : me(r);
    if (who !== user.id) needRole(user.id, v, "owner"); else needRole(user.id, v, "owner", "editor", "reader");
    if (!roleIn(who, v)) throw new Err(404, "non_trovato");
    if (s.get("SELECT kind FROM vaults WHERE id = ?", v)!.kind === "personal") throw new Err(403, "permesso");
    // l'ultimo proprietario che ha accettato non lascia gli altri senza nessuno che firmi il registro; gli altri escono sempre
    const ms = s.all("SELECT user_id, role = 'owner' AND accepted = 1 AS owns FROM members WHERE vault_id = ?", v), rest = ms.filter((m) => m.user_id !== who);
    if (rest.length && ms.some((m) => m.user_id === who && m.owns) && !rest.some((m) => m.owns)) throw new Err(409, "ultimo_proprietario");
    const all = membersOf(v);
    s.tx(() => dropMember(v, who));
    audit(r, "condivisione_tolta", user.id, who); ping(all); return {};
  };
  /** Chiave nuova per tutta la cassaforte: si accetta solo se copre esattamente le persone e le voci di adesso. */
  const rotate: Handler = (r, [v]) => {
    const { user } = me(r);
    s.tx(() => rotateIn(user, v, r.body));
    audit(r, "chiave_rinnovata", user.id); ping(membersOf(v)); return {};
  };
  function rotateIn(user: Row, v: string, b: any) {
    const ms = list(b.members, "members", 200), its = list(b.items, "items", 20000);
      needRole(user.id, v, "owner");
      const vault = s.get("SELECT * FROM vaults WHERE id = ?", v)!;
      if (vault.key_version !== int(b.keyVersion, "keyVersion")) throw new Err(409, "chiave");
      const people = s.all("SELECT user_id, role FROM members WHERE vault_id = ?", v), items = s.all("SELECT id, rev FROM items WHERE vault_id = ? AND deleted = 0", v);
      const given = new Map(its.map((i) => [i.id, i])), keys = new Map(ms.map((m) => [m.id, m]));
      if (people.length !== keys.size || ms.length !== keys.size || people.some((p) => !keys.has(p.user_id))) throw new Err(409, "conflitto");
      if (items.length !== given.size || its.length !== given.size || items.some((i) => given.get(i.id)?.rev !== i.rev)) throw new Err(409, "conflitto");
      const rev = s.nextRev(), next = vault.key_version + 1;
      s.run("UPDATE vaults SET key_version = ?, meta = ?, stale = 0 WHERE id = ?", next, blob(b.meta, "meta", 4096), v);
      for (const p of people) s.run("UPDATE members SET box = ? WHERE vault_id = ? AND user_id = ?", blob(keys.get(p.user_id).box, "box", 4096), v, p.user_id);
      addRoster(v, user, b.roster, membersNow(v));
      // una voce che nessuno sa leggere non deve impedire di cambiare la chiave: resta com'e'
      for (const i of its) if (i.blob !== null) { const d = blob(i.blob, "blob", 300_000); s.run("UPDATE items SET blob = ?, size = ?, key_version = ?, rev = ? WHERE id = ?", d, d.length, next, rev, i.id); }
      // le stesse quote delle scritture normali: il rinnovo non e' un modo per far crescere le voci
      if (bytesIn(v) > quota.vault) throw new Err(413, "spazio");
      for (const own of s.all("SELECT user_id FROM members WHERE vault_id = ? AND role = 'owner' AND accepted = 1", v))
        if (Number(s.get("SELECT coalesce(sum(i.size), 0) n FROM items i JOIN members m ON m.vault_id = i.vault_id WHERE m.user_id = ? AND m.role = 'owner' AND m.accepted = 1", own.user_id)!.n) > quota.user) throw new Err(413, "spazio");
  }

  // ---------- il proprio account ----------
  /** Dopo un reset o il kit: le passkey e i codici di riserva di prima non devono piu' aprire l'account (chi li aveva rubati resta fuori). */
  const dropFactors = (userId: string) => { s.run("DELETE FROM passkeys WHERE user_id = ?", userId); s.run("DELETE FROM recovery_codes WHERE user_id = ?", userId); };
  const setCredentials = (userId: string, b: any, reset?: string) => {
    const c = credentials(b);
    s.run("UPDATE users SET salt = ?, kdf = ?, auth_hash = ?, account_box = ?, secret_box = ? WHERE id = ?", c.salt, c.kdf, hashAuth(userId, c.auth), c.accountBox, c.secretBox, userId);
    if (reset) s.run("UPDATE users SET reset_at = ?, reset_by = ? WHERE id = ?", Date.now(), reset, userId);
  };
  const changePassword: Handler = (r) => {
    const { user, session } = fresh(r);
    s.tx(() => { setCredentials(user.id, r.body); endSessions(user.id, "password", session.id); });
    audit(r, "password_cambiata", user.id); ping([user.id]);
    return {};
  };
  /** Chiavi nuove per tutto l'account, quando le vecchie possono essere state rubate da un dispositivo sbloccato: password, chiave
   *  segreta, chiave dell'account, identita', kit, codici, e la chiave di ogni cassaforte di cui e' proprietario. Tutto o niente.
   *  Le pagine del registro le firma ancora l'identita' vecchia, che nella pagina prima e' proprietaria: per questo le casseforti
   *  si rinnovano prima di cambiare `public_id`. Dove non e' proprietario non puo' firmare: esce, e un proprietario rinnova la
   *  chiave (che chi ha rubato l'identita' conosce) e lo invita di nuovo. */
  const changeKeys: Handler = (r) => {
    const { user, session } = fresh(r), b = r.body, given = list(b.vaults, "vaults", 200), pub = publicId(b.publicId);
    // nella cartella persona e casseforti viaggiano in file separati: un dispositivo rimasto indietro rimetterebbe le chiavi vecchie
    if (o.bus?.folder?.()) throw new Err(409, "cartella");
    if (user.travel) throw new Err(409, "viaggio");
    if (JSON.stringify(JSON.parse(pub)) === JSON.stringify(JSON.parse(user.public_id))) bad("publicId");
    const touched = new Set(everyone());
    const codes = s.tx(() => {
      if (user.profile_rev !== int(b.profileRev, "profileRev")) throw new Err(409, "conflitto");
      const all = s.all("SELECT vault_id v, role = 'owner' AND accepted = 1 AS owns FROM members WHERE user_id = ?", user.id), mine = new Set(all.filter((m) => m.owns).map((m) => m.v));
      if (given.length !== mine.size || new Set(given.map((x) => x?.id)).size !== mine.size || given.some((x) => !mine.has(x?.id))) throw new Err(409, "conflitto");
      for (const x of given) rotateIn(user, x.id, x);
      for (const m of all) if (!m.owns) dropMember(m.v, user.id);
      setCredentials(user.id, b);
      // la chiave di recupero si cambia solo se non serve a nessun altro: le scatole degli altri sono chiuse con quella di adesso
      if (b.recovery) { if (users() !== 1) throw new Err(409, "conflitto"); s.run("UPDATE recovery SET public_id = ?", publicId(b.recovery)); }
      if (s.get("SELECT 1 FROM recovery_shares WHERE user_id = ?", user.id)) s.run("UPDATE recovery_shares SET box = ? WHERE user_id = ?", blob(b.share, "share"), user.id);
      s.run("UPDATE users SET public_id = ?, private_box = ?, recovery_box = ?, profile_box = ?, profile_rev = profile_rev + 1, kit_hash = ?, kit_box = ? WHERE id = ?",
        pub, blob(b.privateBox, "privateBox"), blob(b.recoveryBox, "recoveryBox"), blob(b.profileBox, "profileBox", 380_000), b.kit ? hashAuth(user.id, blob(b.kit.auth, "auth", 43, 43)) : null, b.kit ? blob(b.kit.box, "box") : null, user.id);
      for (const l of list(b.links ?? [], "links", 200)) s.run("UPDATE sends SET label = ? WHERE id = ? AND user_id = ?", blob(l.label, "label", 4096), id(l.id), user.id);
      // gli inviti in giro portano l'impronta dell'identita' vecchia
      s.run("DELETE FROM invites WHERE created_by = ?", user.id);
      dropFactors(user.id); endSessions(user.id, "revocato", session.id); s.nextRev();
      return o.app ? null : newCodes(user.id);
    });
    audit(r, "chiavi_cambiate", user.id); ping(touched);
    return { me: bundle(target(user.id)), codes };
  };
  const recoveryData = (u: Row) => ({ userId: u.id, email: u.email, name: u.name, publicId: JSON.parse(u.public_id), privateBox: u.private_box });

  // ---------- amministrazione ----------
  const target = (uid: string) => s.get("SELECT * FROM users WHERE id = ?", uid) ?? (() => { throw new Err(404, "non_trovato"); })();
  const lastAdmin = (u: Row) => u.role === "admin" && Number(s.get("SELECT count(*) n FROM users WHERE role = 'admin' AND status = 'active' AND id <> ?", u.id)!.n) === 0;
  const adminView: Handler = (r) => {
    admin(r);
    const size = Number(s.get("SELECT page_count * page_size n FROM pragma_page_count(), pragma_page_size()")!.n);
    return {
      version: o.version, size, items: Number(s.get("SELECT count(*) n FROM items WHERE deleted = 0")!.n),
      users: s.all(`SELECT u.id, u.name, u.email, u.role, u.status, u.created_at createdAt, (SELECT max(seen_at) FROM sessions WHERE user_id = u.id) seenAt, (SELECT count(*) FROM passkeys WHERE user_id = u.id) passkeys FROM users u ORDER BY u.created_at`),
      invites: s.all("SELECT id, label, role, expires_at expiresAt FROM invites WHERE expires_at > ? ORDER BY expires_at", Date.now()),
      audit: s.all("SELECT a.id, a.at, a.action, a.ip, a.detail, x.name actor, y.name target FROM audit a LEFT JOIN users x ON x.id = a.actor LEFT JOIN users y ON y.id = a.target ORDER BY a.id DESC LIMIT 200"),
    };
  };
  const addInvite: Handler = (r) => {
    const { user } = admin(r, true), t = token(), iid = crypto.randomUUID();
    s.run("INSERT INTO invites VALUES (?, ?, 'user', ?, ?, ?)", sha(t), iid, str(r.body.label, "label", 80), user.id, Date.now() + 7 * DAY);
    audit(r, "invito", user.id, null, r.body.label.slice(0, 80));
    return { invite: t };
  };
  const setRole: Handler = (r, [uid]) => {
    const { user } = admin(r, true), u = target(uid), role = one(r.body.role, ["admin", "user"], "role");
    if (role === "user" && lastAdmin(u)) throw new Err(409, "ultimo_admin");
    s.tx(() => {
      if (role === "admin") s.run("INSERT OR REPLACE INTO recovery_shares VALUES (?, ?)", u.id, blob(r.body.share, "share"));
      else s.run("DELETE FROM recovery_shares WHERE user_id = ?", u.id);
      s.run("UPDATE users SET role = ? WHERE id = ?", role, u.id); s.nextRev();
    });
    audit(r, "ruolo", user.id, u.id, role); ping(everyone()); return {};
  };
  const setStatus: Handler = (r, [uid]) => {
    const { user } = admin(r, true), u = target(uid), status = one(r.body.status, ["active", "suspended"], "status");
    if (u.id === user.id || (status === "suspended" && lastAdmin(u))) throw new Err(409, "ultimo_admin");
    s.tx(() => { s.run("UPDATE users SET status = ? WHERE id = ?", status, u.id); if (status === "suspended") endSessions(u.id, "revocato"); s.nextRev(); });
    audit(r, status === "suspended" ? "sospensione" : "riattivazione", user.id, u.id); ping(everyone()); return {};
  };
  /** Via la persona, le sue casseforti personali e il suo posto in quelle condivise (che restano agli altri). */
  const removeUser = (u: Row) => s.tx(() => {
    endSessions(u.id, "revocato");
    for (const m of s.all("SELECT m.vault_id, v.kind FROM members m JOIN vaults v ON v.id = m.vault_id WHERE m.user_id = ?", u.id))
      if (m.kind === "personal") s.run("DELETE FROM vaults WHERE id = ?", m.vault_id); else dropMember(m.vault_id, u.id);
    s.run("DELETE FROM users WHERE id = ?", u.id); s.nextRev();
  });
  const deleteUser: Handler = (r, [uid]) => {
    const { user } = admin(r, true), u = target(uid);
    if (u.id === user.id || lastAdmin(u)) throw new Err(409, "ultimo_admin");
    removeUser(u);
    audit(r, "eliminazione", user.id, null, u.name); ping(everyone()); return {};
  };
  /** La persona elimina il proprio account (lo chiede anche l'App Store): password recente, e se e' l'ultimo amministratore
   *  solo quando non resta nessun altro. Le casseforti condivise restano a chi ne fa parte. */
  const deleteSelf: Handler = (r) => {
    const { user } = fresh(r);
    if (lastAdmin(user) && Number(s.get("SELECT count(*) n FROM users WHERE id <> ?", user.id)!.n) > 0) throw new Err(409, "ultimo_admin");
    removeUser(user); r.setCookie = "";
    audit(r, "eliminazione", null, null, user.name); ping(everyone()); return {};
  };
  /** Reset con la persona presente: password (o passkey) recente dell'amministratore e codice 2FA di chi ha dimenticato la password. */
  const resetBegin: Handler = (r, [uid]) => {
    const { user } = admin(r, true), u = target(uid);
    if (u.id === user.id) throw new Err(409, "te_stesso");
    if (!secondFactor(u, r.body.code)) { audit(r, "reset_negato", user.id, u.id); throw new Err(403, "codice"); }
    return { token: hold("reset", user.id, { userId: u.id, by: user.id, session: r.cookie ? sha(r.cookie) : "" }), recoveryBox: u.recovery_box, ...recoveryData(u) };
  };
  const resetFinish: Handler = (r) => {
    const { user } = admin(r), p = take(r.body.token, "reset");
    if (p.by !== user.id || p.session !== sha(r.cookie!)) throw new Err(410, "scaduto");
    s.tx(() => { setCredentials(p.userId, r.body, user.name); dropFactors(p.userId); endSessions(p.userId, "revocato"); });
    audit(r, "password_reimpostata", user.id, p.userId); ping(everyone());
    return {};
  };
  const kitBegin: Handler = (r) => {
    const u = checkAuth(r, email(r.body.email), r.body.auth, "kit_hash");
    if (!secondFactor(u, r.body.code)) { audit(r, "codice_errato", null, u.id); ping([u.id]); throw new Err(403, "codice"); }
    return { token: hold("kit", u.id, { userId: u.id }), kitBox: u.kit_box, ...recoveryData(u) };
  };
  const kitFinish: Handler = (r) => {
    const p = take(r.body.token, "kit");
    s.tx(() => { setCredentials(p.userId, r.body); dropFactors(p.userId); endSessions(p.userId, "revocato"); });
    const u = target(p.userId);
    startSession(r, u, r.body.device); audit(r, "kit_usato", u.id); ping([u.id]);
    return { me: bundle(u) };
  };

  // ---------- limiti di frequenza in memoria: per le cose che costano (file, rete esterna), non per le password ----------
  const windows = new Map<string, { n: number; until: number }>(); let tidy = 0;
  const rate = (key: string, n: number, ms: number) => {
    const now = Date.now(); let w = windows.get(key);
    if (!w || w.until < now) { if (now > tidy) { tidy = now + MIN; for (const [k, x] of windows) if (x.until < now) windows.delete(k); } w = { n: 0, until: now + ms }; windows.set(key, w); }
    if (++w.n > n) throw new Err(429, "attendi", { secondi: Math.ceil((w.until - now) / 1000) });
  };
  /** Come `rate`, ma risponde soltanto: per scrivere nel registro i primi e non riempirlo con gli altri. */
  const few = (key: string, n: number, ms: number) => { try { rate(key, n, ms); return true; } catch { return false; } };
  /** Pochi lavori pesanti insieme: per tutti e per persona. */
  const busy = new Map<string, number>();
  const slot = (key: string, max: number) => { const n = busy.get(key) ?? 0; if (n >= max) throw new Err(503, "occupato"); busy.set(key, n + 1); return () => { const k = (busy.get(key) ?? 1) - 1; if (k) busy.set(key, k); else busy.delete(key); }; };

  // ---------- allegati ----------
  // Il server vede: quanti file ha una voce, quanto pesano (arrotondato a 256 byte), quando arrivano. Non il nome, il tipo o la chiave.
  /** Spazio per gli allegati: ogni proprietario che ha accettato paga per tutti i file delle sue casseforti, e una cassaforte non supera la quota. */
  function fileRoom(v: string, more: number) {
    if (Number(s.get("SELECT coalesce(sum(size), 0) n FROM files WHERE vault_id = ?", v)!.n) + more > filesQuota) throw new Err(413, "spazio_file");
    for (const own of s.all("SELECT user_id FROM members WHERE vault_id = ? AND role = 'owner' AND accepted = 1", v))
      if (Number(s.get("SELECT coalesce(sum(f.size), 0) n FROM files f JOIN members m ON m.vault_id = f.vault_id WHERE m.user_id = ? AND m.role = 'owner' AND m.accepted = 1", own.user_id)!.n) + more > filesQuota) throw new Err(413, "spazio_file");
  }
  /** La voce deve essere gia' sul server, viva e in quella cassaforte: cosi' un file ha sempre un padrone, e se ne va con lui. */
  const liveItem = (v: string, item: string) => { const it = s.get("SELECT vault_id, deleted FROM items WHERE id = ?", item); if (!it || it.vault_id !== v || it.deleted) throw new Err(409, "voce_assente"); };
  const putFile: Handler = (r, [fid]) => {
    const { user } = me(r), v = id(r.query.get("vault"), "vault"), item = id(r.query.get("item"), "item"), data = r.body as Buffer;
    id(fid); if (!Buffer.isBuffer(data) || data.length < 81 || data.length > fileMax) bad("file");
    s.tx(() => {
      needRole(user.id, v, "owner", "editor"); liveItem(v, item);
      if (s.get("SELECT 1 FROM files WHERE id = ?", fid)) throw new Err(409, "conflitto");
      if (Number(s.get("SELECT count(*) n FROM files WHERE vault_id = ? AND item_id = ?", v, item)!.n) >= 100) throw new Err(413, "troppi_file");
      fileRoom(v, data.length);
      s.run("INSERT INTO files (id, vault_id, item_id, size, created_at, data) VALUES (?, ?, ?, ?, ?, ?)", fid, v, item, data.length, Date.now(), data);
    });
    return {};
  };
  const getFile: Handler = (r, [fid]) => {
    const { user } = me(r), f = s.get("SELECT vault_id FROM files WHERE id = ?", fid);
    if (!f) throw new Err(404, "non_trovato");
    needReader(user.id, f.vault_id);
    const want = r.query.get("vault"); if (want && want !== f.vault_id) throw new Err(404, "non_trovato");
    rate(`scarica|${user.id}`, 600, 3600e3); heavy(r, user.id);
    return new Raw(Buffer.from(s.get("SELECT data FROM files WHERE id = ?", fid)!.data as Uint8Array));
  };
  const dropFile: Handler = (r, [fid]) => {
    const { user } = me(r), f = s.get("SELECT vault_id FROM files WHERE id = ?", fid);
    if (!f) return {}; // gia' andato: chi lo chiede due volte non sbaglia
    needRole(user.id, f.vault_id, "owner", "editor"); s.run("DELETE FROM files WHERE id = ?", fid); return {};
  };
  /** Spostare una voce in un'altra cassaforte: i file non si ricifrano (la chiave sta nella voce), cambiano solo padrone. Scrittura su entrambe. */
  const moveFiles: Handler = (r) => {
    const { user } = me(r), b = r.body, from = id(b.from, "from"), item = id(b.item, "item"), to = id(b.to, "to"), toItem = id(b.toItem, "toItem");
    const ids = Array.isArray(b.ids) && b.ids.length <= 100 ? b.ids.map((x: unknown) => id(x, "ids")) : bad("ids");
    const moved = s.tx(() => {
      needRole(user.id, from, "owner", "editor"); needRole(user.id, to, "owner", "editor"); liveItem(to, toItem);
      const fs = ids.length ? s.all(`SELECT id, size FROM files WHERE vault_id = ? AND item_id = ? AND id IN (${ids.map(() => "?").join(",")})`, from, item, ...ids) : [];
      if (from !== to) fileRoom(to, fs.reduce((n, f) => n + Number(f.size), 0));
      for (const f of fs) s.run("UPDATE files SET vault_id = ?, item_id = ? WHERE id = ?", to, toItem, f.id);
      return fs.length;
    });
    return { moved };
  };

  // ---------- link per chi non ha Safe ----------
  // Il server tiene: contenuto cifrato (la chiave e' nel frammento dell'indirizzo, che il browser non manda), scadenza, aperture,
  // e l'impronta di una prova che si ricava dalla stessa chiave (e dalla password, se c'e'). Senza la chiave non si apre e non si consuma niente.
  const sweepSends = () => { const now = Date.now(); s.run("UPDATE sends SET blob = NULL WHERE blob IS NOT NULL AND expires_at <= ?", now); s.run("DELETE FROM sends WHERE expires_at < ?", now - 7 * DAY); };
  setInterval(() => { try { sweepSends(); } catch { /* archivio chiuso: si riprova al giro dopo */ } }, MIN).unref();
  const gone = (x: Row) => new Err(410, x.max_views !== null && x.views >= x.max_views ? "link_esaurito" : "link_scaduto");
  const addSend: Handler = (r) => {
    const { user } = me(r), b = r.body, sid = id(b.id), ttl = int(b.expires, "expires"), max = b.views === null || b.views === undefined ? null : int(b.views, "views"), now = Date.now();
    if (ttl < MIN || ttl > 30 * DAY) bad("expires"); if (max !== null && (max < 1 || max > 1000)) bad("views");
    const salt = b.salt == null ? null : blob(b.salt, "salt", 43, 43), k = b.kdf ?? {}, kdf = salt ? JSON.stringify({ m: int(k.m, "kdf"), t: int(k.t, "kdf"), p: int(k.p, "kdf") }) : null;
    rate(`link-nuovo|${user.id}`, 60, 3600e3); sweepSends();
    if (Number(s.get("SELECT count(*) n FROM sends WHERE user_id = ?", user.id)!.n) >= 200) throw new Err(413, "troppi_link");
    if (s.get("SELECT 1 FROM sends WHERE id = ?", sid)) throw new Err(409, "conflitto");
    s.run("INSERT INTO sends (id, user_id, label, blob, gate, salt, kdf, created_at, expires_at, max_views) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      sid, user.id, blob(b.label, "label", 4096), blob(b.blob, "blob", 300_000), keyed(s.key, "link", blob(b.gate, "gate", 43, 43)), salt, kdf, now, now + ttl, max);
    audit(r, "link_creato", user.id);
    return { expiresAt: now + ttl };
  };
  const listSends: Handler = (r) => {
    const { user } = me(r); sweepSends();
    return { sends: s.all("SELECT id, label, created_at, expires_at, views, max_views, salt IS NOT NULL locked FROM sends WHERE user_id = ? ORDER BY created_at DESC", user.id)
      .map((x) => ({ id: x.id, label: x.label, createdAt: x.created_at, expiresAt: x.expires_at, views: x.views, maxViews: x.max_views, locked: !!x.locked })) };
  };
  /** Pubblico: dice solo se serve la password (e con quale sale). Non consuma aperture. */
  const sendInfo: Handler = (r, [sid]) => {
    rate(`link-ip|${r.net}`, 60, MIN);
    const x = s.get("SELECT * FROM sends WHERE id = ?", sid);
    if (!x) throw new Err(404, "link_assente");
    if (!x.blob || x.expires_at <= Date.now()) throw gone(x);
    return { locked: !!x.salt, salt: x.salt, kdf: x.kdf ? JSON.parse(x.kdf) : null };
  };
  /** Pubblico: con la prova giusta consegna il contenuto e conta un'apertura; all'ultima il contenuto si cancella. */
  const sendOpen: Handler = (r, [sid]) => {
    const keys = [`link|${sid}`, `link-ip|${r.net}`], w = limits.wait(...keys);
    if (w) throw new Err(429, "attendi", { secondi: w });
    rate(`link-apri|${r.net}`, 30, MIN);
    const gate = blob(r.body.gate, "gate", 43, 43), x = s.get("SELECT * FROM sends WHERE id = ?", sid), now = Date.now();
    if (!x) { limits.fail(keys[1], 20); throw new Err(404, "link_assente"); }
    if (!x.blob || x.expires_at <= now) throw gone(x);
    if (!same(keyed(s.key, "link", gate), x.gate)) {
      limits.fail(keys[0]); limits.fail(keys[1], 20);
      // venti prove sbagliate sullo stesso link: qualcuno cerca la password, il contenuto se ne va
      if (x.fails + 1 >= 20) s.run("UPDATE sends SET fails = fails + 1, blob = NULL, expires_at = min(expires_at, ?) WHERE id = ?", now, sid);
      else s.run("UPDATE sends SET fails = fails + 1 WHERE id = ?", sid);
      throw new Err(403, x.salt ? "link_password" : "link_chiave");
    }
    limits.clear(keys[0]);
    const last = x.max_views !== null && x.views + 1 >= x.max_views;
    s.run(`UPDATE sends SET views = views + 1${last ? ", blob = NULL" : ""} WHERE id = ?`, sid);
    return { blob: x.blob, views: x.views + 1, maxViews: x.max_views, expiresAt: x.expires_at };
  };

  // ---------- password violate e icone: il server fa da tramite, cosi' il servizio esterno non vede chi chiede ----------
  const pwned = new Map<string, { at: number; text: string }>();
  const violate: Handler = async (r, [prefix]) => {
    const { user } = me(r); if (!/^[0-9A-F]{5}$/.test(prefix)) bad("prefisso");
    rate(`violate|${user.id}`, 3000, 3600e3);
    const hit = pwned.get(prefix);
    if (hit && hit.at > Date.now() - 6 * 3600e3) { pwned.delete(prefix); pwned.set(prefix, hit); return { range: hit.text }; }
    const done = slot("violate", 16);
    try {
      const text = await pwnedRange(prefix, o.fetch);
      pwned.set(prefix, { at: Date.now(), text }); for (const k of pwned.keys()) { if (pwned.size <= 500) break; pwned.delete(k); }
      return { range: text };
    } finally { done(); }
  };
  const icon: Handler = async (r) => {
    const { user } = me(r), url = str(r.query.get("url"), "url", 2000);
    rate(`icona|${user.id}`, 900, 3600e3);
    const done = slot("icona", 8);
    try { const img = await fetchIcon(url, o.net); return new Raw(img.body, img.type); } finally { done(); }
  };

  // ---------- modalita' viaggio ----------
  // Non va nel registro delle attivita': chi guarda il telefono alla frontiera lo leggerebbe li'.
  const travel: Handler = (r) => {
    const { user } = fresh(r), on = r.body.on === true ? 1 : r.body.on === false ? 0 : bad("on");
    s.run("UPDATE users SET travel = ? WHERE id = ?", on, user.id); s.nextRev(); ping([user.id]); return {};
  };
  const hideVault: Handler = (r, [v]) => {
    const { user } = me(r), hide = r.body.hide === true ? 1 : r.body.hide === false ? 0 : bad("hide");
    if (user.travel) throw new Err(409, "viaggio"); // in viaggio non si cambia cosa resta a casa: prima si torna
    const m = s.get("SELECT v.kind FROM members m JOIN vaults v ON v.id = m.vault_id WHERE m.vault_id = ? AND m.user_id = ?", v, user.id);
    if (!m) throw new Err(404, "non_trovato");
    if (m.kind === "personal") throw new Err(403, "personale");
    s.run("UPDATE members SET hide = ? WHERE vault_id = ? AND user_id = ?", hide, v, user.id); ping([user.id]); return {};
  };

  // i corpi grandi servono solo al rinnovo di una chiave: prima si controlla chi e', e pochi alla volta
  const big = new Set<string>();
  const bigBody: Limit = { max: 24 * 1024 * 1024, before: (r) => { const u = me(r).user.id; if (big.size >= 4 || big.has(u)) throw new Err(503, "occupato"); big.add(u); return () => { big.delete(u); }; } };
  const itemBody: Limit = { max: 400 * 1024, before: (r) => { me(r); } }, memberBody: Limit = { max: 1024 * 1024, before: (r) => { me(r); } };
  // un file arriva intero in memoria: prima chi e', poi al massimo 2 per persona e 4 in tutto, e non piu' di 200 l'ora
  const fileBody: Limit = { max: fileMax, raw: true, before: (r) => { const u = me(r).user.id; rate(`carica|${u}`, 200, 3600e3); const all = slot("carica", 4); let mine: () => void; try { mine = slot(`carica|${u}`, 2); } catch (e) { all(); throw e; } return () => { all(); mine(); }; } };

  return [
    ["GET", "/stato", () => ({ setup: users() === 0, version: o.version, app: !!o.app })],
    // solo nell'app: chi entra da un Mac nuovo della cartella sincronizzata riceve le sue scatole e le apre con password e chiave segreta
    ...(o.app ? [["GET", "/io", (r: Req) => ({ me: bundle(me(r).user) })] as Route, ["GET", "/cartella", () => ({ folder: o.bus?.folder?.() ?? null })] as Route, ["POST", "/cartella/riparti", (r: Req) => { me(r); o.bus?.again?.(); return { folder: o.bus?.folder?.() ?? null }; }] as Route, ["DELETE", "/persi/:id", (r: Req, [x]: string[]) => { me(r); s.run("DELETE FROM lost WHERE id = ?", x); return {}; }] as Route] : []),
    ["GET", "/salute", () => { s.get("SELECT 1"); return { ok: true }; }],
    ["POST", "/registrazione", registerBegin], ["POST", "/registrazione/fine", registerFinish, { max: 256 * 1024 }],
    ["POST", "/accesso/inizio", loginBegin], ["POST", "/accesso", login], ["POST", "/accesso/codice", loginCode],
    ["POST", "/passkey/accesso", () => passkeyOptions("passkey-accesso")], ["POST", "/passkey/accesso/fine", passkeyLogin],
    ["POST", "/kit", kitBegin], ["POST", "/kit/fine", kitFinish],
    ["POST", "/uscita", (r) => { if (r.cookie) { const ss = s.get("SELECT id, user_id FROM sessions WHERE hash = ?", sha(r.cookie)); s.run("UPDATE sessions SET ended = 'uscito' WHERE hash = ? AND ended IS NULL", sha(r.cookie)); if (ss) hangUp(ss.user_id, (l) => l === ss.id); } r.setCookie = ""; return {}; }],
    ["GET", "/sync", sync],
    ["POST", "/blocco", (r) => { const { session } = me(r); s.run("UPDATE sessions SET reauth_until = 0 WHERE id = ?", session.id); return {}; }],
    ["GET", "/live", (r) => {
      const { user, session } = me(r), l = { res: r.res, session: session.id as string };
      const set = live.get(user.id) ?? new Set(); live.set(user.id, set);
      if (set.size >= 20) throw new Err(429, "occupato");
      r.res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store", "X-Accel-Buffering": "no", Connection: "keep-alive" });
      r.res.write("data: ciao\n\n"); set.add(l);
      r.res.on("close", () => set.delete(l)); r.res.on("error", () => set.delete(l));
    }],
    ["PUT", "/voci/:id", putItem, itemBody],
    ["POST", "/casseforti", addVault, memberBody], ["GET", "/casseforti/:id/voci", vaultItems], ["GET", "/casseforti/:id/registro", roster], ["POST", "/casseforti/:id/accetta", accept], ["PUT", "/casseforti/:id", editVault], ["DELETE", "/casseforti/:id", deleteVault],
    ["POST", "/casseforti/:id/persone", setMember, memberBody], ["DELETE", "/casseforti/:id/persone/:id", removeMember], ["POST", "/casseforti/:id/chiave", rotate, bigBody],
    ["PUT", "/casseforti/:id/nascosta", hideVault], ["PUT", "/viaggio", travel],
    ["PUT", "/allegati/:id", putFile, fileBody], ["GET", "/allegati/:id", getFile], ["DELETE", "/allegati/:id", dropFile], ["POST", "/allegati/sposta", moveFiles],
    ["POST", "/link", addSend, itemBody], ["GET", "/link", listSends], ["DELETE", "/link/:id", (r, [sid]) => { const { user } = me(r); s.run("DELETE FROM sends WHERE id = ? AND user_id = ?", sid, user.id); return {}; }],
    ["GET", "/link/:id", sendInfo], ["POST", "/link/:id/apri", sendOpen],
    ...(o.app ? [updateRoute(() => releases(o.fetch))] : []),
    ["GET", "/violate/:id", violate], ["GET", "/icona", icon],
    // account
    ["POST", "/conferma", (r) => {
      const { user, session } = me(r), key = `conferma|${user.id}`, w = limits.wait(key);
      if (w) throw new Err(429, "attendi", { secondi: w });
      if (!same(hashAuth(user.id, blob(r.body.auth, "auth", 43, 43)), user.auth_hash)) { limits.fail(key); throw new Err(403, "credenziali"); }
      limits.clear(key); s.run("UPDATE sessions SET reauth_until = ? WHERE id = ?", Date.now() + REAUTH, session.id); return {};
    }],
    ["POST", "/conferma/passkey", (r) => passkeyOptions("passkey-conferma", me(r).user.id)],
    ["POST", "/conferma/passkey/fine", async (r) => {
      const { user, session } = me(r), { u } = await passkeyCheck(r, "passkey-conferma");
      if (u.id !== user.id) throw new Err(403, "passkey");
      s.run("UPDATE sessions SET reauth_until = ? WHERE id = ?", Date.now() + REAUTH, session.id); return {};
    }],
    ["DELETE", "/account", deleteSelf],
    ["PUT", "/profilo", (r) => { // anche le casseforti approvate stanno qui
      const { user } = me(r);
      if (s.run("UPDATE users SET profile_box = ?, profile_rev = profile_rev + 1 WHERE id = ? AND profile_rev = ?", blob(r.body.profileBox, "profileBox", 380_000), user.id, int(r.body.rev, "rev")) !== 1) throw new Err(409, "conflitto");
      ping([user.id]); return { rev: r.body.rev + 1 };
    }, itemBody],
    ["PUT", "/nome", (r) => { const { user } = me(r); s.run("UPDATE users SET name = ? WHERE id = ?", str(r.body.name, "name", 80), user.id); ping(everyone()); return {}; }],
    ["POST", "/password", changePassword], ["POST", "/chiavi", changeKeys, bigBody],
    ["POST", "/kit/nuovo", (r) => { const { user } = fresh(r); s.run("UPDATE users SET kit_hash = ?, kit_box = ? WHERE id = ?", hashAuth(user.id, blob(r.body.auth, "auth", 43, 43)), blob(r.body.box, "box"), user.id); audit(r, "kit_nuovo", user.id); ping([user.id]); return {}; }],
    ["POST", "/codici", (r) => { const { user } = fresh(r); const codes = s.tx(() => newCodes(user.id)); audit(r, "codici_nuovi", user.id); ping([user.id]); return { codes }; }],
    ["POST", "/2fa", (r) => {
      const { user } = fresh(r); if (!secondFactor(user, r.body.code)) throw new Err(403, "codice");
      const t = newTotp(); return { token: hold("2fa", user.id, { userId: user.id, totp: t }), totp: t, otpauth: otpauth(t, user.email) };
    }],
    ["POST", "/2fa/fine", (r) => {
      const { user } = fresh(r), p = peek(r.body.token, "2fa"), step = p.userId === user.id ? checkTotp(p.totp, word(r.body.code), 0) : null;
      if (step === null) throw new Err(403, "codice");
      pending.delete(sha(r.body.token));
      s.run("UPDATE users SET totp_box = ?, totp_step = ? WHERE id = ?", encrypt(s.key, `totp|${user.id}`, p.totp), step, user.id); audit(r, "2fa_cambiata", user.id); ping([user.id]); return {};
    }],
    ["POST", "/passkey", passkeyAddBegin], ["POST", "/passkey/fine", passkeyAdd],
    ["DELETE", "/passkey/:id", (r, [k]) => { const { user } = fresh(r); if (s.run("DELETE FROM passkeys WHERE id = ? AND user_id = ?", k, user.id)) audit(r, "passkey_tolta", user.id); ping([user.id]); return {}; }],
    ["GET", "/dispositivi", (r) => {
      const { user, session } = me(r);
      return {
        devices: s.all("SELECT id, device, ip, created_at createdAt, seen_at seenAt, ended FROM sessions WHERE user_id = ? AND (ended IS NULL OR ended = 'password') ORDER BY seen_at DESC", user.id).map((d) => ({ ...d, current: d.id === session.id })),
        audit: s.all("SELECT a.id, a.at, a.action, a.ip, a.detail, x.name actor, se.device FROM audit a LEFT JOIN users x ON x.id = a.actor LEFT JOIN sessions se ON se.id = a.session AND se.user_id = ? WHERE a.actor = ? OR a.target = ? ORDER BY a.id DESC LIMIT 100", user.id, user.id, user.id),
      };
    }],
    // avvisi letti: vale per tutti i dispositivi della persona
    ["POST", "/avvisi/visti", (r) => { const { user } = me(r); s.run("UPDATE users SET notices_seen = max(notices_seen, ?) WHERE id = ?", int(r.body.id, "id"), user.id); ping([user.id]); return {}; }],
    ["DELETE", "/dispositivi/:id", (r, [d]) => {
      const { user } = me(r);
      if (s.run("UPDATE sessions SET ended = 'revocato' WHERE id = ? AND user_id = ? AND (ended IS NULL OR ended = 'password')", d, user.id)) audit(r, "dispositivo_revocato", user.id);
      hangUp(user.id, (l) => l === d); ping([user.id]);
      return {};
    }],
    // amministrazione
    ["GET", "/admin", adminView], ["POST", "/admin/inviti", addInvite],
    ["DELETE", "/admin/inviti/:id", (r, [i]) => { admin(r); s.run("DELETE FROM invites WHERE id = ?", i); return {}; }],
    ["POST", "/admin/persone/:id/ruolo", setRole], ["POST", "/admin/persone/:id/stato", setStatus], ["DELETE", "/admin/persone/:id", deleteUser],
    ["POST", "/admin/persone/:id/reset", resetBegin], ["POST", "/admin/reset", resetFinish],
  ];
}
