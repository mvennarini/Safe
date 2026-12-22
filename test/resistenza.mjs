// Quanto regge il server sotto carico e con richieste storte. Tutto su questo computer, con un archivio temporaneo; circa un minuto.
// Uso: node --disable-warning=ExperimentalWarning test/resistenza.mjs
import { spawn, execFileSync } from "node:child_process"; import { mkdtempSync, rmSync } from "node:fs"; import http from "node:http"; import net from "node:net"; import { tmpdir } from "node:os"; import { join } from "node:path"; import assert from "node:assert/strict"; import { randomBytes, randomUUID } from "node:crypto"; import { hotp } from "../server/secure.ts";
const data = mkdtempSync(join(tmpdir(), "safe-res-")), PORT = 8479, ORIGIN = `http://localhost:${PORT}`; let log = "", died = false;
const srv = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", "server/main.ts"], { env: { ...process.env, PORT, SAFE_URL: ORIGIN, SAFE_DATA: data, SAFE_SETUP_CODE: "PROV-ACOD", HOST: "127.0.0.1", TRUST_PROXY: "1" } });
srv.stderr.on("data", (d) => (log += d)); srv.on("exit", () => (died = true)); await new Promise((ok) => srv.stdout.on("data", (d) => String(d).includes("in ascolto") || String(d).includes("listening") ? ok() : 0));
const agent = new http.Agent({ keepAlive: true, maxSockets: 100 }), rss = () => Math.round(Number(execFileSync("ps", ["-o", "rss=", "-p", String(srv.pid)])) / 1024);
const ask = (method, path, body, h = {}, a = agent) => new Promise((ok) => { const t = performance.now(), b = body === undefined ? undefined : JSON.stringify(body), r = http.request({ host: "127.0.0.1", port: PORT, method, path: `/api${path}`, agent: a, headers: { origin: ORIGIN, ...(b ? { "content-type": "application/json", "content-length": Buffer.byteLength(b) } : {}), ...h } }, (s) => { s.resume(); s.on("end", () => ok({ status: s.statusCode, ms: performance.now() - t })); }); r.on("error", () => ok({ status: 0, ms: performance.now() - t })); r.end(b); });
const p95 = (l) => l.sort((a, b) => a - b)[Math.floor(l.length * 0.95)] ?? 0, one = new http.Agent({ keepAlive: true, maxSockets: 1 });
/** Mentre `load` lavora per `ms`, una persona normale fa una richiesta ogni 50 ms: quanto aspetta? */
async function during(name, ms, conc, load, max = 250) {
  const end = Date.now() + ms, seen = [], count = {}; let n = 0;
  const attack = Array.from({ length: conc }, async () => { while (Date.now() < end && !died) { const r = await load(n++); if (r) count[r.status] = (count[r.status] ?? 0) + 1; } });
  while (Date.now() < end) { const r = await ask("GET", "/salute", undefined, {}, one); assert.equal(r.status, 200, `${name}: il server non risponde`); seen.push(r.ms); await new Promise((ok) => setTimeout(ok, 50)); }
  await Promise.all(attack); const wait = p95(seen); console.log(`${name}: ${n} richieste in ${ms / 1000} s, risposte ${JSON.stringify(count)}; una persona normale aspetta ${wait.toFixed(0)} ms (95%), memoria ${rss()} MB`); assert.ok(wait < max, `${name}: attesa ${wait.toFixed(0)} ms`); assert.ok(!count[500], `${name}: errori interni`); assert.ok(rss() < 480, `${name}: memoria`);
}
const auth = randomBytes(32).toString("base64url"), from = (n) => ({ "x-forwarded-for": `2001:db8:${(n >> 16).toString(16)}:${(n & 0xffff).toString(16)}::1` });
try {
  await during("a riposo", 2000, 1, () => new Promise((ok) => setTimeout(ok, 200)));
  await during("accessi sbagliati da una rete", 5000, 40, () => ask("POST", "/accesso", { email: "a@b.example", auth }));
  await during("accessi sbagliati da molte reti diverse", 8000, 60, (n) => ask("POST", "/accesso", { email: `u${n}@b.example`, auth }, from(n)));
  await during("link e inviti a caso", 5000, 40, (n) => (n % 2 ? ask("GET", `/link/${randomBytes(16).toString("hex")}`, undefined, from(n)) : ask("POST", "/registrazione", { code: "SBAGLIATO", email: "a@b.example" }, from(n))));
  await during("corpi enormi o rotti", 5000, 30, (n) => ask("POST", "/accesso", n % 2 ? { email: "a".repeat(60000) + "@b.example", auth } : { email: { a: [[[[]]]] }, auth: 5 }, from(n)));
  // chi ha un account puo' fare di piu': scritture, sincronizzazioni intere, tante finestre che non leggono mai
  const box = (n = 100) => randomBytes(n).toString("base64url"), send = (path, b, h = {}) => fetch(ORIGIN + "/api" + path, { method: "POST", headers: { origin: ORIGIN, "content-type": "application/json", ...h }, body: JSON.stringify(b) });
  const reg = await (await send("/registrazione", { code: "PROV-ACOD", email: "anna@casa.example" }, { "x-forwarded-for": "198.51.100.1" })).json(), vault = randomUUID();
  const done = await send("/registrazione/fine", { token: reg.token, code: hotp(reg.totp, Math.floor(Date.now() / 30000)), name: "Anna", device: "t", salt: box(32), kdf: { m: 131072, t: 4, p: 1 }, auth: box(32), accountBox: box(), secretBox: box(), publicId: { ecdh: box(97), kem: box(1568), ecdsa: box(97), dsa: box(2592) }, privateBox: box(), recoveryBox: box(), profileBox: box(), kit: { auth: box(32), box: box() }, recovery: { publicId: { ecdh: box(97), kem: box(1568), ecdsa: box(97), dsa: box(2592) }, share: box() }, vault: { id: vault, meta: box(), box: box(), roster: { body: JSON.stringify({ v: 1, vault, seq: 1, version: 1, by: reg.userId, members: [{ id: reg.userId, role: "owner" }] }), sig: box(4723) } } });
  assert.equal(done.status, 200, await done.clone().text()); const me = { cookie: done.headers.get("set-cookie").split(";")[0] };
  await during("un account che scrive voci senza sosta", 6000, 30, () => ask("PUT", `/voci/${randomUUID()}`, { vault, baseRev: 0, keyVersion: 1, blob: box(3000) }, me));
  const deaf = Array.from({ length: 40 }, () => { const k = net.connect(PORT, "127.0.0.1", () => { k.write(`GET /api/live HTTP/1.1\r\nHost: x\r\nCookie: ${me.cookie}\r\n\r\n`); k.pause(); }); k.on("error", () => {}); return k; });
  await during("lo stesso account che risincronizza tutto, con 40 finestre mute", 6000, 30, (n) => (n % 3 ? ask("GET", "/sync?since=0", undefined, me) : ask("PUT", `/voci/${randomUUID()}`, { vault, baseRev: 0, keyVersion: 1, blob: box(500) }, me)), 500); for (const k of deaf) k.destroy();
  // connessioni aperte e lasciate a meta', che non finiscono mai la richiesta
  const slow = Array.from({ length: 1500 }, (_, i) => { const k = net.connect(PORT, "127.0.0.1", () => k.write(i % 2 ? "GET /api/salute HTTP/1.1\r\nHost: x\r\nX-A: " : `POST /api/accesso HTTP/1.1\r\nHost: x\r\nOrigin: ${ORIGIN}\r\nContent-Type: application/json\r\nContent-Length: 60000\r\n\r\n{`)); k.on("error", () => {}); return k; });
  await during("1500 connessioni lasciate a meta'", 5000, 1, () => new Promise((ok) => setTimeout(ok, 200))); for (const k of slow) k.destroy();
  // byte a caso al posto di HTTP, e richieste quasi giuste
  const bits = ["GET", "POST", "PUT", "DELETE", "HEAD", "OPTIONS", "XX"], paths = ["//", "/%", "/api/%zz", "/api/../x", "/api/voci/%2e%2e", "http://altro/", "*", "/api/accesso", "/api/sync?since=-1&dopo=x", "/api/link/a/apri", "/\u0000", `/${"a".repeat(9000)}`];
  await during("richieste storte", 6000, 30, (n) => new Promise((ok) => { const k = net.connect(PORT, "127.0.0.1", () => k.write(n % 5 ? `${bits[n % 7]} ${paths[n % 12]} HTTP/1.1\r\nHost: localhost\r\nOrigin: ${ORIGIN}\r\nCookie: safe=${"x".repeat(n % 90)}\r\nContent-Type: application/json\r\nContent-Length: ${n % 30}\r\nConnection: close\r\n\r\n${"{[\"".repeat(10).slice(0, n % 30)}` : randomBytes(200))); let d = ""; k.on("data", (x) => (d += x)); k.on("error", () => ok(null)); k.on("close", () => ok({ status: Number(d.split(" ")[1]) || 0 })); setTimeout(() => k.destroy(), 1500); }));
  assert.ok(!died, "il server si e' chiuso"); assert.doesNotMatch(log, /Errore interno|Internal error/, log.slice(0, 800)); console.log("Regge: nessun errore interno, server sempre in piedi.");
} catch (e) { console.error("FALLITO:", e.message); process.exitCode = 1; }
srv.kill("SIGTERM"); agent.destroy(); one.destroy(); await new Promise((ok) => setTimeout(ok, 300)); rmSync(data, { recursive: true, force: true }); process.exit();
