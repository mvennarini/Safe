// Archivio di Safe: un solo file SQLite. Dentro ci sono solo blocchi gia' cifrati dal browser e metadati minimi.
import { say } from "./lingua.ts";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import crypto from "node:crypto";

export type Row = Record<string, any>;
const SCHEMA = [`
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
INSERT INTO meta VALUES ('rev', '0');
-- un'epoca per ogni avvio, con la prima revisione che le appartiene: cosi' si riconosce un database tornato indietro
CREATE TABLE epochs (n INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, first INTEGER NOT NULL) STRICT;
CREATE TABLE users (
  id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('admin','user')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  salt TEXT NOT NULL, kdf TEXT NOT NULL, auth_hash TEXT NOT NULL, account_box TEXT NOT NULL, secret_box TEXT NOT NULL,
  public_id TEXT NOT NULL, private_box TEXT NOT NULL, recovery_box TEXT NOT NULL,
  profile_box TEXT NOT NULL, profile_rev INTEGER NOT NULL DEFAULT 1,
  totp_box TEXT NOT NULL, totp_step INTEGER NOT NULL DEFAULT 0,
  kit_hash TEXT, kit_box TEXT, reset_at INTEGER, reset_by TEXT, created_at INTEGER NOT NULL
) STRICT;
CREATE TABLE recovery_codes (user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, hash TEXT NOT NULL, PRIMARY KEY (user_id, hash)) STRICT;
CREATE TABLE passkeys (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, public_key BLOB NOT NULL, counter INTEGER NOT NULL,
  transports TEXT NOT NULL, name TEXT NOT NULL, account_box TEXT, created_at INTEGER NOT NULL, used_at INTEGER
) STRICT;
CREATE TABLE sessions (
  id TEXT PRIMARY KEY, hash TEXT NOT NULL UNIQUE, user_id TEXT NOT NULL, device TEXT NOT NULL, ip TEXT NOT NULL,
  created_at INTEGER NOT NULL, seen_at INTEGER NOT NULL, reauth_until INTEGER NOT NULL DEFAULT 0, ended TEXT
) STRICT;
CREATE TABLE invites (hash TEXT PRIMARY KEY, id TEXT NOT NULL UNIQUE, role TEXT NOT NULL, label TEXT NOT NULL, created_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL) STRICT;
CREATE TABLE recovery (one INTEGER PRIMARY KEY CHECK (one = 1), public_id TEXT NOT NULL) STRICT;
CREATE TABLE recovery_shares (user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, box TEXT NOT NULL) STRICT;
CREATE TABLE vaults (id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK (kind IN ('personal','shared')), meta TEXT NOT NULL, key_version INTEGER NOT NULL DEFAULT 1, seq INTEGER NOT NULL DEFAULT 0, stale INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL) STRICT;
CREATE TABLE members (
  vault_id TEXT NOT NULL REFERENCES vaults(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner','editor','reader')), box TEXT NOT NULL, accepted INTEGER NOT NULL, PRIMARY KEY (vault_id, user_id)
) STRICT;
CREATE TABLE rosters (vault_id TEXT NOT NULL REFERENCES vaults(id) ON DELETE CASCADE, seq INTEGER NOT NULL, body TEXT NOT NULL, sig TEXT NOT NULL, pub TEXT NOT NULL, PRIMARY KEY (vault_id, seq)) STRICT;
CREATE INDEX members_user ON members(user_id);
CREATE TABLE items (
  id TEXT PRIMARY KEY, vault_id TEXT NOT NULL REFERENCES vaults(id) ON DELETE CASCADE, key_version INTEGER NOT NULL,
  rev INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL, size INTEGER NOT NULL, blob TEXT
) STRICT;
CREATE INDEX items_vault ON items(vault_id, rev, id);
CREATE INDEX items_size ON items(vault_id, size);
CREATE TABLE audit (id INTEGER PRIMARY KEY, at INTEGER NOT NULL, actor TEXT, target TEXT, action TEXT NOT NULL, ip TEXT NOT NULL, detail TEXT) STRICT;
CREATE TABLE limits (key TEXT PRIMARY KEY, fails INTEGER NOT NULL, until INTEGER NOT NULL, at INTEGER NOT NULL) STRICT;
`, `
-- allegati: blocchi cifrati nel browser con una chiave che sta solo dentro la voce. Muoiono con la cassaforte; con la voce li toglie l'API
CREATE TABLE files (
  id TEXT PRIMARY KEY, vault_id TEXT NOT NULL REFERENCES vaults(id) ON DELETE CASCADE, item_id TEXT NOT NULL,
  size INTEGER NOT NULL, created_at INTEGER NOT NULL, data BLOB NOT NULL
) STRICT;
CREATE INDEX files_item ON files(vault_id, item_id);
-- link per chi non ha Safe: contenuto cifrato con una chiave che sta solo nell'indirizzo; gate e' l'impronta di una prova derivata da quella chiave
CREATE TABLE sends (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, label TEXT NOT NULL, blob TEXT, gate TEXT NOT NULL,
  salt TEXT, kdf TEXT, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, views INTEGER NOT NULL DEFAULT 0, max_views INTEGER, fails INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE INDEX sends_user ON sends(user_id);
-- modalita' viaggio: con travel = 1 le appartenenze con hide = 1 per il server non esistono
ALTER TABLE users ADD COLUMN travel INTEGER NOT NULL DEFAULT 0;
ALTER TABLE members ADD COLUMN hide INTEGER NOT NULL DEFAULT 0;
`, `
-- avvisi alla persona: il registro sa da quale sessione e' partita ogni azione (per non avvisare il dispositivo che l'ha fatta)
-- e fin dove la persona ha gia' letto, uguale su tutti i suoi dispositivi
ALTER TABLE audit ADD COLUMN session TEXT;
ALTER TABLE users ADD COLUMN notices_seen INTEGER NOT NULL DEFAULT 0;
CREATE INDEX audit_actor ON audit(actor, id);
CREATE INDEX audit_target ON audit(target, id);
-- la storia di prima non diventa una pioggia di avvisi
UPDATE users SET notices_seen = (SELECT coalesce(max(id), 0) FROM audit);
`];

export class Store {
  db: DatabaseSync;
  key: Buffer;
  dir: string;
  constructor(dir: string) {
    this.dir = dir;
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const file = join(dir, "safe.db"), keyFile = join(dir, "server.key");
    if (!existsSync(keyFile)) {
      // senza la sua chiave un database esistente non e' piu' apribile: meglio fermarsi che crearne una nuova in silenzio
      if (existsSync(file)) throw new Error(say("Manca data/server.key: ripristinala dal backup insieme a safe.db.", "data/server.key is missing: restore it from the backup together with safe.db."));
      writeFileSync(keyFile, crypto.randomBytes(32).toString("base64"), { mode: 0o600, flag: "wx" });
    }
    this.key = Buffer.from(readFileSync(keyFile, "utf8").trim(), "base64");
    if (this.key.length !== 32) throw new Error(say("data/server.key non e' valida.", "data/server.key is not valid."));
    this.db = new DatabaseSync(file);
    chmodSync(file, 0o600);
    this.db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA synchronous = FULL; PRAGMA busy_timeout = 5000; PRAGMA secure_delete = ON;");
    const v = Number((this.db.prepare("PRAGMA user_version").get() as Row).user_version);
    if (v > SCHEMA.length) throw new Error(say("Il database e' di una versione piu' nuova di Safe.", "The database is from a newer version of Safe."));
    for (let i = v; i < SCHEMA.length; i++) this.tx(() => { this.db.exec(SCHEMA[i]); this.db.exec(`PRAGMA user_version = ${i + 1}`); });
  }
  get(sql: string, ...a: SQLInputValue[]): Row | undefined { return this.db.prepare(sql).get(...a) as Row | undefined; }
  all(sql: string, ...a: SQLInputValue[]): Row[] { return this.db.prepare(sql).all(...a) as Row[]; }
  /** Una riga alla volta: per gli elenchi che possono essere grandi. */
  each(sql: string, ...a: SQLInputValue[]): Iterable<Row> { return this.db.prepare(sql).iterate(...a) as Iterable<Row>; }
  run(sql: string, ...a: SQLInputValue[]): number { return Number(this.db.prepare(sql).run(...a).changes); }
  /** Tutto o niente. Le operazioni sono sincrone: due richieste non si mescolano mai. */
  tx<T>(f: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try { const r = f(); this.db.exec("COMMIT"); return r; } catch (e) { this.db.exec("ROLLBACK"); throw e; }
  }
  nextRev(): number {
    this.run("UPDATE meta SET value = CAST(value AS INTEGER) + 1 WHERE key = 'rev'");
    return this.rev();
  }
  rev(): number { return Number(this.get("SELECT value FROM meta WHERE key = 'rev'")!.value); }
  close() { this.db.close(); }
}
