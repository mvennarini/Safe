// La cartella sincronizzata dell'app per Mac: iCloud Drive, Google Drive, Dropbox, Syncthing, un disco di rete.
// Ogni Mac tiene il suo database e lo copia nella cartella un file per volta: uno per la persona, uno per cassaforte,
// uno per voce, uno per allegato. Il programma del servizio porta i file sugli altri Mac, che li rileggono.
// Nei file c'e' solo cio' che vedrebbe un server: blocchi cifrati sul dispositivo e pochi metadati. Le chiavi no.
//
// Per ogni file si ricorda l'impronta dell'ultima versione messa d'accordo fra il Mac e la cartella (tabella replica):
// - cambiato solo qui: si scrive nella cartella;
// - cambiato solo nella cartella: si legge qui;
// - cambiato in entrambi: vince la versione piu' recente, e se e' una voce l'altra non si perde: va in `lost`,
//   e il dispositivo la rimette accanto come "copia in conflitto".
// Un file sparito non basta a eliminare: la cartella puo' essere stata svuotata, spostata, cambiata o non ancora scaricata.
// - manca il segno della cartella (safe.json) o la persona: ci si ferma senza toccare niente, e lo si dice;
// - una voce eliminata lascia sempre un file che lo dice: se il file non c'e' piu', si rimette;
// - una cassaforte sparita si elimina solo quando sono sparite anche tutte le sue voci, e prima si fa una copia;
// - un file che non si legge (a meta' scaricamento, rovinato) non vale come sparito, e non ferma gli altri.
import { say } from "./lingua.ts";
import crypto from "node:crypto";
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, watch, writeFileSync, type FSWatcher } from "node:fs";
import { join } from "node:path";
import type { Row, Store } from "./db.ts";

const KINDS = ["persona", "casseforti", "voci", "allegati"] as const;
type Kind = (typeof KINDS)[number];
interface Entry { kind: Kind; id: string; data: any; hash: string; stamp: number; file?: string }
export interface Folder { soon(): void; now(): void; /** Dimentica gli accordi presi e ricomincia: quello che c'e' qui torna nella cartella. */ again(): void; stop(): void; state(): { path: string; error: string | null; at: number; bad: number; /** Il foglio di recupero e' finito accanto al caveau. */ kit: boolean } }
/** Dopo quanto si smette di aspettare un file rovinato o una cassaforte sparita a meta', e si riscrive quello che c'e' qui. */
const PATIENCE = 10 * 60e3;

const hashOf = (data: unknown) => crypto.createHash("sha256").update(JSON.stringify(data)).digest("base64url");
const ID = /^[A-Za-z0-9_-]{1,200}$/;

/** Dove scrivere: la cartella scelta se e' gia' di Safe o vuota, altrimenti una sottocartella "Safe" (che puo' esserci gia'). */
export function resolve(chosen: string): string {
  if (existsSync(join(chosen, "safe.json"))) return chosen;
  // ci sono gia' le cartelle di un caveau, manca solo il segno: sta ancora arrivando (Drive porta prima le cartelle e poi i file)
  if (existsSync(join(chosen, "persona"))) return chosen;
  if (existsSync(join(chosen, "Safe", "safe.json"))) return join(chosen, "Safe");
  const visible = existsSync(chosen) ? readdirSync(chosen).filter((f) => !f.startsWith(".")) : [];
  return visible.length ? join(chosen, "Safe") : chosen;
}

export function replicate(s: Store, chosen: string, notify: () => void, patience = PATIENCE): Folder {
  let dir = resolve(chosen), halfway = 0, force = false, kit = false;
  s.run("CREATE TABLE IF NOT EXISTS replica (path TEXT PRIMARY KEY, hash TEXT NOT NULL) STRICT");
  s.run("CREATE TABLE IF NOT EXISTS lost (id TEXT PRIMARY KEY, vault_id TEXT NOT NULL, key_version INTEGER NOT NULL, blob TEXT NOT NULL, at INTEGER NOT NULL) STRICT");
  let error: string | null = null, at = 0, bad = 0, timer: ReturnType<typeof setTimeout> | null = null, stopped = false;
  const seen = new Map<string, { mtime: number; size: number; e: Entry | null }>();

  // ---------- com'e' qui ----------
  const persona = (u: Row): Entry => {
    const rec = s.get("SELECT public_id FROM recovery"), share = s.get("SELECT box FROM recovery_shares WHERE user_id = ?", u.id);
    const data = { id: u.id, email: u.email, name: u.name, role: u.role, status: u.status, salt: u.salt, kdf: u.kdf, auth_hash: u.auth_hash, account_box: u.account_box, secret_box: u.secret_box,
      public_id: u.public_id, private_box: u.private_box, recovery_box: u.recovery_box, profile_box: u.profile_box, kit_hash: u.kit_hash, kit_box: u.kit_box, reset_at: u.reset_at, reset_by: u.reset_by,
      created_at: u.created_at, travel: u.travel, recovery: rec?.public_id ?? null, share: share?.box ?? null };
    return { kind: "persona", id: u.id, data, hash: hashOf(data), stamp: Date.now() };
  };
  const vault = (v: Row): Entry => {
    const data = { id: v.id, kind: v.kind, meta: v.meta, key_version: v.key_version, seq: v.seq, stale: v.stale, created_at: v.created_at,
      members: s.all("SELECT user_id, role, box, accepted, hide FROM members WHERE vault_id = ? ORDER BY user_id", v.id),
      rosters: s.all("SELECT seq, body, sig, pub FROM rosters WHERE vault_id = ? ORDER BY seq", v.id) };
    return { kind: "casseforti", id: v.id, data, hash: hashOf(data), stamp: Date.now() };
  };
  const item = (i: Row): Entry => { const data = { id: i.id, vault: i.vault_id, key_version: i.key_version, deleted: i.deleted, size: i.size, blob: i.blob }; return { kind: "voci", id: i.id, data, hash: hashOf(data), stamp: i.updated_at }; };
  // un allegato non cambia mai: per riconoscerlo basta l'intestazione, i byte si leggono solo per scriverli
  const file = (f: Row): Entry => { const data = { id: f.id, vault: f.vault_id, item: f.item_id, size: f.size, created_at: f.created_at }; return { kind: "allegati", id: f.id, data, hash: hashOf(data), stamp: f.created_at }; };
  const local = () => {
    const m = new Map<string, Entry>(), put = (e: Entry) => m.set(`${e.kind}/${e.id}`, e);
    for (const u of s.all("SELECT * FROM users")) put(persona(u));
    for (const v of s.all("SELECT * FROM vaults")) put(vault(v));
    for (const i of s.each("SELECT id, vault_id, key_version, deleted, size, blob, updated_at FROM items")) put(item(i));
    for (const f of s.all("SELECT id, vault_id, item_id, size, created_at FROM files")) put(file(f));
    return m;
  };

  // ---------- com'e' nella cartella ----------
  /** I file in conflitto che creano i servizi ("abc 2.json", "abc (1).json") si riconoscono dall'id scritto dentro. */
  const folder = () => {
    const m = new Map<string, Entry[]>(), clouds: string[] = [];
    // ci sono ma adesso non si leggono: da quando
    const dim = new Map<string, number>(), hazy = (kind: Kind, name: string, since: number) => { const id = /^\.?([A-Za-z0-9_-]{1,200})/.exec(name)?.[1]; if (id) dim.set(`${kind}/${id}`, since); };
    for (const kind of KINDS) {
      const d = join(dir, kind); if (!existsSync(d)) continue;
      for (const name of readdirSync(d)) {
        const p = join(d, name);
        if (name.endsWith(".icloud")) { clouds.push(p); hazy(kind, name, Date.now()); continue; } // iCloud non l'ha ancora scaricato
        if (name.startsWith(".") || !name.endsWith(".json")) continue;
        let st; try { st = statSync(p); } catch { hazy(kind, name, Date.now()); continue; }
        const was = seen.get(p); let e = was && was.mtime === st.mtimeMs && was.size === st.size ? was.e : null;
        if (!was || was.mtime !== st.mtimeMs || was.size !== st.size) {
          e = null;
          try {
            const raw = JSON.parse(readFileSync(p, "utf8"));
            if (raw?.v === 1 && raw.data && typeof raw.data.id === "string" && ID.test(raw.data.id) && Number.isFinite(raw.stamp)) {
              const data = kind === "allegati" ? { id: raw.data.id, vault: raw.data.vault, item: raw.data.item, size: raw.data.size, created_at: raw.data.created_at } : raw.data;
              e = { kind, id: raw.data.id, data, hash: hashOf(data), stamp: raw.stamp, file: p };
            }
          } catch { e = null; } // a meta' scaricamento: si riprova al giro dopo
          seen.set(p, { mtime: st.mtimeMs, size: st.size, e });
        }
        if (e) { const k = `${kind}/${e.id}`, l = m.get(k) ?? []; l.push(e); m.set(k, l); } else hazy(kind, name, st.mtimeMs);
      }
    }
    if (clouds.length) execFile("brctl", ["download", ...clouds.slice(0, 50)], () => {});
    return { F: m, dim };
  };
  const write = (e: Entry) => {
    const d = join(dir, e.kind); mkdirSync(d, { recursive: true });
    let data = e.data;
    if (e.kind === "allegati") data = { ...data, bytes: Buffer.from(s.get("SELECT data FROM files WHERE id = ?", e.id)!.data).toString("base64") };
    const target = join(d, `${e.id}.json`), tmp = join(d, `.${e.id}.${crypto.randomBytes(4).toString("hex")}.tmp`);
    writeFileSync(tmp, JSON.stringify({ v: 1, stamp: e.stamp, data }), { mode: 0o600 }); renameSync(tmp, target);
    seen.delete(target);
  };
  const remove = (e: Entry) => { if (e.file) try { rmSync(e.file); } catch { /* gia' andato */ } };

  // ---------- portare qui ----------
  let changed = false;
  const take = (e: Entry): boolean => {
    const d = e.data;
    if (e.kind === "persona") {
      const mine = s.get("SELECT id, public_id FROM users LIMIT 1");
      // con una cartella le chiavi della persona non cambiano mai (vedi changeKeys): un file che ne porta altre non e' suo
      if (mine && (mine.id !== d.id || mine.public_id !== d.public_id)) throw new Error("altro");
      const cols = ["email", "name", "role", "status", "salt", "kdf", "auth_hash", "account_box", "secret_box", "public_id", "private_box", "recovery_box", "profile_box", "kit_hash", "kit_box", "reset_at", "reset_by", "created_at", "travel"];
      if (mine) s.run(`UPDATE users SET ${cols.map((c) => `${c} = ?`).join(", ")}, profile_rev = profile_rev + 1 WHERE id = ?`, ...cols.map((c) => d[c]), d.id);
      else s.run(`INSERT INTO users (id, totp_box, ${cols.join(", ")}) VALUES (?, '', ${cols.map(() => "?").join(", ")})`, d.id, ...cols.map((c) => d[c]));
      if (d.recovery) s.run("INSERT INTO recovery VALUES (1, ?) ON CONFLICT (one) DO UPDATE SET public_id = excluded.public_id", d.recovery);
      if (d.share) s.run("INSERT INTO recovery_shares VALUES (?, ?) ON CONFLICT (user_id) DO UPDATE SET box = excluded.box", d.id, d.share);
    } else if (e.kind === "casseforti") {
      if (d.members.some((m: any) => !s.get("SELECT 1 FROM users WHERE id = ?", m.user_id))) return false; // prima deve arrivare la persona
      s.run("INSERT INTO vaults (id, kind, meta, key_version, seq, stale, created_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET kind = excluded.kind, meta = excluded.meta, key_version = excluded.key_version, seq = excluded.seq, stale = excluded.stale",
        d.id, d.kind, d.meta, d.key_version, d.seq, d.stale, d.created_at);
      s.run("DELETE FROM members WHERE vault_id = ?", d.id);
      for (const m of d.members) s.run("INSERT INTO members (vault_id, user_id, role, box, accepted, hide) VALUES (?, ?, ?, ?, ?, ?)", d.id, m.user_id, m.role, m.box, m.accepted, m.hide);
      s.run("DELETE FROM rosters WHERE vault_id = ?", d.id);
      for (const r of d.rosters) s.run("INSERT INTO rosters (vault_id, seq, body, sig, pub) VALUES (?, ?, ?, ?, ?)", d.id, r.seq, r.body, r.sig, r.pub);
    } else if (e.kind === "voci") {
      if (!s.get("SELECT 1 FROM vaults WHERE id = ?", d.vault)) return false;
      s.run("INSERT INTO items (id, vault_id, key_version, rev, deleted, updated_at, size, blob) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET vault_id = excluded.vault_id, key_version = excluded.key_version, rev = excluded.rev, deleted = excluded.deleted, updated_at = excluded.updated_at, size = excluded.size, blob = excluded.blob",
        d.id, d.vault, d.key_version, s.nextRev(), d.deleted, e.stamp, d.size, d.blob);
    } else {
      if (!s.get("SELECT 1 FROM vaults WHERE id = ?", d.vault)) return false;
      const raw = JSON.parse(readFileSync(e.file!, "utf8")), bytes = Buffer.from(String(raw.data.bytes ?? ""), "base64");
      if (bytes.length !== d.size) return false; // file a meta': si riprova
      s.run("INSERT OR REPLACE INTO files (id, vault_id, item_id, size, created_at, data) VALUES (?, ?, ?, ?, ?, ?)", d.id, d.vault, d.item, d.size, d.created_at, bytes);
    }
    changed = true; return true;
  };
  const drop = (e: Entry) => {
    if (e.kind === "persona") return; // la persona non si cancella da una cartella
    const table = { casseforti: "vaults", voci: "items", allegati: "files" }[e.kind];
    s.run(`DELETE FROM ${table} WHERE id = ?`, e.id);
    if (e.kind === "voci") s.nextRev();
    changed = true;
  };
  /** La versione che perde, se e' una voce leggibile, torna al dispositivo come copia in conflitto. */
  const lose = (e: Entry) => { if (e.kind === "voci" && e.data.blob && !e.data.deleted) s.run("INSERT OR REPLACE INTO lost VALUES (?, ?, ?, ?, ?)", `${e.id}_${e.hash.slice(0, 12)}`, e.data.vault, e.data.key_version, e.data.blob, Date.now()); };

  /** La copia di com'era qui prima di eliminare una cassaforte: una sola, per un mese. */
  const copy = join(s.dir, "backup", "prima-di-eliminare.db");
  const keep = () => { try { mkdirSync(join(s.dir, "backup"), { recursive: true, mode: 0o700 }); rmSync(copy, { force: true }); s.run("VACUUM INTO ?", copy); } catch (e) { console.error(say("Copia non riuscita:", "Copy failed:"), (e as Error).message); } };
  try { if (existsSync(copy) && Date.now() - statSync(copy).mtimeMs > 30 * 86400e3) rmSync(copy); } catch { /* la prossima volta */ }

  // ---------- un giro ----------
  const PLACE = "@cartella", limbo = new Map<string, number>();
  const cycle = () => {
    if (stopped) return;
    try {
      // finche' qui non c'e' nessuno la cartella giusta puo' ancora arrivare: si riguarda ogni volta
      if (!s.get("SELECT 1 FROM users LIMIT 1") && !s.get("SELECT 1 FROM replica WHERE path <> ? LIMIT 1", PLACE)) dir = resolve(chosen);
      const mark = join(dir, "safe.json"), here = existsSync(mark), base = new Map(s.all("SELECT path, hash FROM replica").map((r) => [r.path as string, r.hash as string]));
      let tag = ""; if (here) try { tag = String(JSON.parse(readFileSync(mark, "utf8")).id ?? ""); } catch { /* a meta' scaricamento */ }
      let was: { dir?: string; id?: string } = {}; try { was = JSON.parse(base.get(PLACE) ?? "{}"); } catch { /* come se fosse nuova */ } base.delete(PLACE);
      // una cartella diversa da quella di prima: gli accordi presi con l'altra non dicono niente di questa
      if (base.size && was.dir !== undefined && (was.dir !== dir || (!!tag && !!was.id && tag !== was.id))) { s.run("DELETE FROM replica"); base.clear(); }
      if (!here && base.size) throw new Error("vuota");
      // un caveau arrivato a meta': metterci un segno nuovo, o crearne un altro accanto, farebbe due caveau. Si aspetta; il segno
      // si rimette solo se la persona c'e' e dopo un po' continua a mancare solo quello
      if (!here && !force && existsSync(join(dir, "persona"))) {
        halfway ||= Date.now(); if (Date.now() - halfway < patience || ![...folder().F.keys()].some((k) => k.startsWith("persona/"))) throw new Error("incompleta");
      }
      halfway = 0; force = false;
      mkdirSync(dir, { recursive: true });
      if (!here) writeFileSync(mark, JSON.stringify({ app: "Safe", formato: 1, id: (tag = crypto.randomBytes(12).toString("base64url")), nota: "Cartella sincronizzata di Safe: contiene solo dati cifrati. Non modificare i file a mano." }, null, 2));
      changed = false;
      const L = local(), { F, dim } = folder();
      // una cartella di un altro caveau: non si scrive e non si legge niente, prima ancora di cominciare
      const who = (m: Map<string, unknown>) => [...m.keys()].filter((k) => k.startsWith("persona/"));
      if (who(L).length && who(F).some((k) => !L.has(k))) throw new Error("altro");
      if ([...base.keys()].some((k) => k.startsWith("persona/")) && !who(F).length && !who(dim).length) throw new Error("vuota");
      s.run("INSERT INTO replica VALUES (?, ?) ON CONFLICT (path) DO UPDATE SET hash = excluded.hash", PLACE, JSON.stringify({ dir, id: tag || was.id || "" }));
      // le casseforti che spariscono davvero: niente file, nessuna voce rimasta nella cartella, niente di nuovo qui
      const peopled = new Set([...F.entries()].filter(([k]) => k.startsWith("voci/")).flatMap(([, l]) => l.map((e) => `casseforti/${e.data.vault}`)));
      const gone = new Set([...L.values()].filter((e) => { const k = `${e.kind}/${e.id}`; return e.kind === "casseforti" && !F.has(k) && !dim.has(k) && base.get(k) === e.hash && !peopled.has(k) && ![...L.values()].some((i) => i.kind === "voci" && i.data.vault === e.id && (dim.has(`voci/${i.id}`) || base.get(`voci/${i.id}`) !== i.hash)); }).map((e) => `casseforti/${e.id}`));
      if (gone.size) keep();
      const files = existsSync(join(dir, "allegati")); let failed = 0;
      const keys = [...new Set([...L.keys(), ...F.keys()])].sort((a, b) => KINDS.indexOf(a.split("/")[0] as Kind) - KINDS.indexOf(b.split("/")[0] as Kind));
      const agree = (k: string, h: string | undefined) => { if (h) s.run("INSERT INTO replica VALUES (?, ?) ON CONFLICT (path) DO UPDATE SET hash = excluded.hash", k, h); else s.run("DELETE FROM replica WHERE path = ?", k); };
      for (const k of keys) try {
        s.tx(() => {
          const l = L.get(k), all = F.get(k) ?? [], b = base.get(k);
          const back = () => { write(l!); agree(k, l!.hash); };
          if (!all.length && dim.has(k)) { failed++; if (l && Date.now() - dim.get(k)! > patience) back(); return; }
          // piu' copie dello stesso file nella cartella: resta la piu' recente, le altre si leggono come perse
          all.sort((x, y) => y.stamp - x.stamp || (x.hash < y.hash ? -1 : 1));
          const f = all[0];
          if (f && f.file !== join(dir, f.kind, `${f.id}.json`)) {
            const target = join(dir, f.kind, `${f.id}.json`), tmp = join(dir, f.kind, `.${f.id}.${crypto.randomBytes(4).toString("hex")}.tmp`);
            writeFileSync(tmp, readFileSync(f.file!), { mode: 0o600 }); renameSync(tmp, target); seen.delete(target); try { rmSync(f.file!); } catch { /* gia' andato */ } f.file = target;
          }
          for (const x of all.slice(1)) { if (x.hash !== f.hash && x.hash !== l?.hash && x.hash !== b) lose(x); if (x.file !== f.file) remove(x); }
          if (l?.hash === f?.hash) return agree(k, l?.hash);
          if (f?.hash === b) { if (l) write(l); else if (f) remove(f); return agree(k, l?.hash); }
          if (l?.hash === b) { if (f) { if (take(f)) agree(k, f.hash); } else if (l) {
            const v = `casseforti/${l.data.vault}`;
            if (l.kind === "persona" || (l.kind === "voci" && F.has(v)) || (l.kind === "allegati" && !files && !gone.has(v))) return back();
            if (l.kind === "voci" && !gone.has(v)) return; // la sua cassaforte e' in sospeso, e lei con quella
            if (l.kind === "casseforti" && !gone.has(k)) { const since = limbo.get(k) ?? Date.now(); limbo.set(k, since); if (Date.now() - since > patience) { limbo.delete(k); back(); } return; }
            drop(l); agree(k, undefined);
          } return; }
          // cambiato da entrambe le parti
          if (!l && f) { if (take(f)) agree(k, f.hash); return; }
          if (l && !f) { write(l); return agree(k, l.hash); }
          if (l!.stamp > f!.stamp || (l!.stamp === f!.stamp && l!.hash < f!.hash)) { lose(f!); write(l!); agree(k, l!.hash); }
          else if (take(f!)) { lose(l!); agree(k, f!.hash); }
        });
      } catch (e) {
        // un file scritto male non ferma gli altri; un disco pieno o una cartella chiusa si'
        if ((e as Error).message === "altro" || /^E[A-Z]+$/.test(String((e as { code?: unknown }).code ?? ""))) throw e;
        failed++;
      }
      error = null; at = Date.now(); bad = failed;
      // chi apre la cartella troverebbe insieme il caveau e le chiavi per aprirlo: lo si dice, il file non si tocca
      kit = [...new Set([dir, chosen])].some((d) => readdirSync(d).some((f) => /^safe-kit.*\.txt$/i.test(f)));
    } catch (e) {
      const now = (e as Error).message; if (now !== error) console.error(say("Cartella sincronizzata:", "Synced folder:"), now); error = now;
    }
    if (changed) notify();
  };
  const soon = (ms = 400) => { if (timer) clearTimeout(timer); timer = setTimeout(() => { timer = null; cycle(); }, ms); };
  cycle();
  let w: FSWatcher | null = null;
  try { w = watch(dir, { recursive: true }, (_ev, name) => { if (name && !String(name).split("/").pop()!.startsWith(".")) soon(1000); }); } catch { /* si controlla comunque a intervalli */ }
  const every = setInterval(() => cycle(), 30e3); every.unref();
  return { soon: () => soon(), now: cycle, again: () => { s.run("DELETE FROM replica"); limbo.clear(); force = true; cycle(); }, stop: () => { stopped = true; w?.close(); clearInterval(every); if (timer) clearTimeout(timer); }, state: () => ({ path: dir, error, at, bad, kit }) };
}
