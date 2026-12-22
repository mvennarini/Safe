// Avvio: legge la configurazione, apre l'archivio, serve app e API dallo stesso indirizzo.
import { say } from "./lingua.ts";
import crypto from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { Store } from "./db.ts";
import { api } from "./api.ts";
import { serve } from "./http.ts";

const root = join(import.meta.dirname, "..");
const env = process.env;
// Dentro l'app per Mac: il gettone arriva dall'app sulla prima riga dello standard input (non nell'ambiente, che altri processi
// possono leggere), e quando l'app si chiude lo standard input finisce e il server se ne va con lei.
const app = env.SAFE_APP === "1" ? await new Promise<{ token: string }>((ok) => {
  let buf = ""; const on = (c: Buffer) => { buf += c.toString("utf8"); const i = buf.indexOf("\n"); if (i < 0) return; process.stdin.off("data", on); ok({ token: buf.slice(0, i).trim() }); };
  process.stdin.on("data", on); process.stdin.on("end", () => { console.error(`${new Date().toISOString()} ${say("l'app si e' chiusa: esco", "the app closed: exiting")}`); process.exit(0); });
}) : undefined;
// nell'app un errore non gestito chiude il server: almeno il motivo resta nel registro
if (app) for (const ev of ["uncaughtException", "unhandledRejection"] as const) process.on(ev, (e) => { console.error(`${new Date().toISOString()} ${ev}:`, e instanceof Error ? e.stack : e); process.exit(70); });
if (app && !/^[A-Za-z0-9_-]{32,128}$/.test(app.token)) { console.error(say("Gettone dell'app non valido.", "Invalid app token.")); process.exit(1); }
const  dir = env.SAFE_DATA ?? join(root, "data"), port = Number(env.PORT ?? 7233);
const url = new URL(env.SAFE_URL ?? `http://localhost:${port}`);
const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
if (app && url.hostname !== "127.0.0.1") { console.error(say("Nell'app SAFE_URL deve essere su 127.0.0.1.", "In the app SAFE_URL must be on 127.0.0.1.")); process.exit(1); }
if (url.protocol !== "https:" && !local) {
  console.error(`SAFE_URL=${url.origin}: ${say("fuori da localhost serve https, altrimenti il browser blocca cifratura, passkey e uso offline.", "away from localhost https is required, otherwise the browser blocks encryption, passkeys and offline use.")}`);
  process.exit(1);
}
// L'app con un server di casa: qui solo le pagine firmate e il ponte verso quel server, niente database
if (app && env.SAFE_REMOTE) {
  const remote = new URL(env.SAFE_REMOTE); if (remote.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(remote.hostname)) { console.error(say("Il server deve essere su https.", "The server must use https.")); process.exit(1); }
  const data = env.SAFE_DATA ?? join(root, "data"); process.umask(0o077); mkdirSync(data, { recursive: true, mode: 0o700 });
  const b = (await import("./ponte.ts")).bridge({ url, dist: join(root, "dist"), token: app.token, remote, data });
  b.listen(port, "127.0.0.1", () => console.log("SAFE_PRONTO"));
  b.on("error", (e) => { console.error(say("Il server non parte:", "The server cannot start:"), e.message); process.exit(1); });
} else {
const version = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version as string;
// database, copie e chiave leggibili solo da Safe, anche quelli creati prima di questa regola
process.umask(0o077);
const store = new Store(dir);
const tight = (f: string, mode: number) => { try { chmodSync(f, mode); } catch (e) { console.warn(say(`Permessi di ${f} non stretti:`, `Permissions on ${f} are not tight:`), (e as Error).message); } };
for (const f of [dir, join(dir, "backup")]) if (existsSync(f)) tight(f, 0o700);
for (const f of readdirSync(dir).filter((x) => /\.(db|db-wal|db-shm|key)$/.test(x))) tight(join(dir, f), 0o600);
if (existsSync(join(dir, "backup"))) for (const f of readdirSync(join(dir, "backup"), { withFileTypes: true })) tight(join(dir, "backup", f.name), f.isDirectory() ? 0o700 : 0o600);

/** Copia coerente del database ogni giorno, le ultime 7. La chiave server.key va messa al sicuro a parte. */
function backup() {
  const b = join(dir, "backup"), name = `safe-${new Date().toISOString().slice(0, 10)}.db`;
  mkdirSync(b, { recursive: true, mode: 0o700 });
  if (readdirSync(b).includes(name)) return;
  store.run("VACUUM INTO ?", join(b, name));
  for (const old of readdirSync(b).filter((f) => /^safe-[\d-]+\.db$/.test(f)).sort().slice(0, -7)) rmSync(join(b, old));
}
try { backup(); } catch (e) { console.error(say("Backup non riuscito:", "Backup failed:"), e); }
setInterval(() => { try { backup(); } catch (e) { console.error(say("Backup non riuscito:", "Backup failed:"), e); } }, 3600e3).unref();

let setupCode: string | undefined;
if (!app && !store.get("SELECT 1 FROM users LIMIT 1")) {
  const A = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  if (env.SAFE_SETUP_CODE && env.SAFE_SETUP_CODE.replace(/[^0-9A-Z]/gi, "").length < 8) { console.error(say("SAFE_SETUP_CODE troppo corto: servono almeno 8 lettere o cifre (oppure toglilo e Safe ne crea uno).", "SAFE_SETUP_CODE is too short: it needs at least 8 letters or digits (or remove it and Safe creates one).")); process.exit(1); }
  setupCode = (env.SAFE_SETUP_CODE || Array.from(crypto.randomBytes(8), (b) => A[b & 31]).join("").replace(/(.{4})/, "$1-")).toUpperCase();
  console.log(`\n  ${say("Safe e' pronto per il primo account.", "Safe is ready for the first account.")}\n  ${say(`Apri ${url.origin} e inserisci questo codice: ${setupCode}`, `Open ${url.origin} and enter this code: ${setupCode}`, "\n  ")}\n`);
}
const bus: { notify?: () => void; folder?: () => unknown; again?: () => void } = {};
const server = serve({ url, trustProxy: !app && env.TRUST_PROXY === "1", dist: join(root, "dist"), app }, api({ store, url, setupCode, version, app: !!app, bus }));
// la cartella sincronizzata (iCloud Drive, Google Drive, Dropbox...) esiste solo nell'app
const folder = app && env.SAFE_FOLDER ? (await import("./cartella.ts")).replicate(store, env.SAFE_FOLDER, () => bus.notify?.()) : null;
if (folder) { bus.folder = folder.state; bus.again = folder.again; }
server.on("request", (req, res) => { if (folder && req.method !== "GET") res.once("finish", () => folder.soon()); });
server.listen(port, app ? "127.0.0.1" : env.HOST ?? (local && !env.SAFE_DATA ? "127.0.0.1" : "0.0.0.0"), () => console.log(app ? "SAFE_PRONTO" : say(`Safe ${version} in ascolto sulla porta ${port} (${url.origin})`, `Safe ${version} listening on port ${port} (${url.origin})`)));
server.on("error", (e) => { console.error(say("Il server non parte:", "The server cannot start:"), e.message); process.exit(1); });
for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => { folder?.stop(); server.close(); server.closeAllConnections(); store.close(); process.exit(0); });
}
