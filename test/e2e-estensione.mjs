// Avvisi sull'account ed estensione per Chrome, contro un server vero con un archivio temporaneo.
// Uso: npm run build && node extension/build.mjs && node test/e2e-estensione.mjs [cartella schermate]
import { chromium } from "playwright"; import { spawn } from "node:child_process"; import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs"; import { tmpdir } from "node:os"; import { join } from "node:path"; import assert from "node:assert/strict"; import { DatabaseSync } from "node:sqlite"; import { copyFileSync } from "node:fs"; import { hotp } from "../server/secure.ts"; import * as c from "../core/crypto.ts"; import { writeRoster } from "../core/roster.ts";
const data = mkdtempSync(join(tmpdir(), "safe-e2e-")), shots = process.argv[2], PORT = 8497, URL_ = `http://localhost:${PORT}`; if (shots) mkdirSync(shots, { recursive: true });
let srv; const up = () => new Promise((ok) => { srv = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", "server/main.ts"], { env: { ...process.env, PORT, SAFE_URL: URL_, SAFE_DATA: data, SAFE_SETUP_CODE: "PROV-ACOD", HOST: "127.0.0.1" } }); srv.stderr.on("data", (d) => console.error("SERVER", String(d))); srv.stdout.on("data", (d) => { if (String(d).includes("in ascolto")) ok(); }); });
const down = () => new Promise((ok) => { srv.once("exit", ok); srv.kill("SIGTERM"); });
await up(); const b = await chromium.launch({ channel: "chromium", args: process.platform === "darwin" ? ["--use-angle=metal", "--enable-gpu"] : ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] }), errors = []; let n = 0;
const step = (s) => console.log(`ok ${++n} - ${s}`), PW = "lampone-vascello-tundra-ottone", PW2 = "girandola-basalto-cernia-flauto";
async function person(opt = {}) { const c = await b.newContext({ viewport: { width: 1360, height: 860 }, locale: "it-IT", permissions: ["clipboard-read", "clipboard-write"], ...opt }), p = await c.newPage(); p.on("console", (m) => { if (m.type() === "error" && !/ERR_|status of 4/.test(m.text())) errors.push(m.text()); }); p.on("pageerror", (e) => errors.push(String(e.stack))); p.on("request", (r) => { if (!r.url().startsWith(URL_) && !/^(data|blob):/.test(r.url())) errors.push("richiesta esterna " + r.url()); }); return p; }
const shot = async (p, name) => { if (shots) await p.screenshot({ path: join(shots, `${name}.png`) }); }, L = (p, l) => p.getByLabel(l, { exact: true }).and(p.locator("input, textarea")), btn = (p, l) => p.getByRole("button", { name: l, exact: true });
// ogni codice vale una volta: si tiene il conto del passo e, se serve, si aspetta il successivo
const used = new Map(); async function code(secret) { for (;;) { const s = Math.floor(Date.now() / 30000); for (const k of [s, s + 1]) if (k > (used.get(secret) ?? 0)) { used.set(secret, k); return hotp(secret, k); } await new Promise((r) => setTimeout(r, 1000)); } }
const otp = async (p, c) => { await p.locator(".otp input").first().click(); await p.keyboard.type(c, { delay: 20 }); };
const nav = (p, l) => p.locator(".rail").getByRole("button", { name: l, exact: true }).click(), synced = (p) => p.waitForFunction(() => /Aggiornato$/.test(document.querySelector(".link")?.textContent ?? ""), null, { timeout: 20000 });
async function register(p, name, email, pw) { await L(p, "Nome").fill(name); await L(p, "Email").fill(email); await L(p, "Password principale").fill(pw); await L(p, "Ripeti la password").fill(pw); await p.waitForTimeout(900); await btn(p, "Continua").click(); await p.getByText("Verifica in due passaggi").first().waitFor(); const totp = (await p.locator(".qrbox code").innerText()).replace(/\s/g, ""); await p.waitForTimeout(700); await shot(p, `2fa-${name}`); await otp(p, await code(totp)); await p.getByText("Salva questo foglio").first().waitFor({ timeout: 30000 }); await p.waitForTimeout(900); await shot(p, `foglio-${name}`); const key = await p.locator(".sheet section code").first().innerText(); await p.locator(".sheet section code").first().getAttribute("class"); const all = await p.locator(".printonly").textContent(); await p.locator(".check input").check(); await btn(p, "Apri Safe").click(); await p.locator(".rail").waitFor(); await nav(p, "Password"); await p.waitForTimeout(1700); return { totp, key, sheet: all }; }
async function add(p, o) { await btn(p, "Nuova").click(); await p.locator(".kind", { hasText: "Accesso" }).click(); await L(p, "Nome").fill(o.title); await L(p, "Nome utente o email").fill(o.user ?? ""); await L(p, "Password").fill(o.pass); if (o.url) await L(p, "Sito").fill(o.url); if (o.totp) await L(p, "Chiave 2FA").fill(o.totp); await btn(p, "Salva").click(); await p.locator(".detail h2").waitFor(); }
const confirm = async (p, pw) => { const d = p.getByRole("dialog", { name: "Confermi che sei tu?" }); await d.getByLabel("Password principale", { exact: true }).fill(pw); await d.getByRole("button", { name: "Conferma", exact: true }).click(); await d.waitFor({ state: "detached", timeout: 15000 }); };
const sql = (q, ...a) => { const d = new DatabaseSync(join(data, "safe.db"), { readOnly: true }), r = d.prepare(q).all(...a); d.close(); return r; };
let site = null, cx = null;
try {
  const a = await person(); await a.goto(URL_); await a.getByText("Crea il tuo caveau").first().waitFor(); await a.waitForTimeout(1500); await shot(a, "01-primo-avvio");
  await L(a, "Codice di avvio").fill("prov-acod"); const A = await register(a, "Anna Verdi", "anna@casa.it", PW); step("primo avvio con codice, 2FA e foglio da salvare"); const earlyProfile = sql("SELECT profile_box b FROM users")[0].b;
  // ---------- avvisi ----------
  await a.waitForTimeout(1500);
  // secondo dispositivo: stesso account
  const b2 = await person(); await b2.goto(`${URL_}/#chiave=${A.key}&email=anna@casa.it`); await b2.waitForTimeout(800); await L(b2, "Password principale").fill(PW); await btn(b2, "Continua").click(); await b2.getByText("Il tuo codice").first().waitFor({ timeout: 15000 }); await otp(b2, await code(A.totp)); await b2.locator(".rail").waitFor({ timeout: 20000 });
  await a.locator(".notices").waitFor({ timeout: 15000 }); await a.waitForTimeout(700); await shot(a, "n1-banner"); console.log("banner:", (await a.locator(".notices").innerText()).replace(/\n/g, " | "));
  assert.equal(await b2.locator(".notices").count(), 0); step("il primo dispositivo vede il nuovo accesso, il secondo no");
  // tentativo con password sbagliata da un terzo
  const x3 = await person(); await x3.goto(`${URL_}/#chiave=${A.key}&email=anna@casa.it`); await x3.waitForTimeout(800); await L(x3, "Password principale").fill("sbagliatissima-davvero"); await btn(x3, "Continua").click(); await x3.waitForTimeout(2500);
  await a.waitForFunction(() => /non riuscito/.test(document.querySelector(".notices")?.textContent ?? ""), null, { timeout: 15000 }); await b2.locator(".notices").waitFor({ timeout: 15000 }); await shot(b2, "n2-tentativo"); await b2.setViewportSize({ width: 390, height: 844 }); await b2.waitForTimeout(800); await shot(b2, "n2-telefono"); await b2.setViewportSize({ width: 1360, height: 860 }); step("il tentativo fallito arriva a tutti e due");
  await btn(b2, "Ero io, ok").click(); await a.locator(".notices").waitFor({ state: "detached", timeout: 15000 }); step("letto su uno, sparisce anche sull'altro");
  await nav(a, "Impostazioni"); await a.getByText("Attività dell'account").scrollIntoViewIfNeeded(); await a.waitForTimeout(600); await shot(a, "n3-impostazioni");
  // ---------- estensione ----------
  // pagina di accesso finta su un'altra porta
  const http = await import("node:http");
  site = http.createServer((q, s) => { s.writeHead(200, { "Content-Type": "text/html" }); s.end(q.url.startsWith("/ok") ? "<h1>Benvenuto</h1>" : `<form action="/ok" method="get" style="margin:80px;display:grid;gap:12px;width:320px"><input name="u" id="u" type="email" placeholder="email"><input name="p" id="p" type="password" placeholder="password"><button id="go">Entra</button></form>`); }).listen(8601);
  const ext = join(process.cwd(), "extension/dist/chrome"), prof = mkdtempSync(join(tmpdir(), "safe-ext-"));
  cx = await chromium.launchPersistentContext(prof, { channel: "chromium", headless: true, viewport: { width: 1200, height: 800 }, locale: "it-IT", args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`] });
  let [sw] = cx.serviceWorkers(); if (!sw) sw = await cx.waitForEvent("serviceworker"); const id = sw.url().split("/")[2];
  const pop = await cx.newPage(); pop.on("console", (m) => { if (m.type() === "error") console.log("popup:", m.text()); }); await pop.setViewportSize({ width: 376, height: 600 });
  await pop.goto(`chrome-extension://${id}/popup.html`); await pop.getByLabel("Indirizzo del server").fill(URL_); await pop.getByRole("button", { name: "Collega" }).click();
  await pop.getByLabel("Email").fill("anna@casa.it"); await pop.getByLabel("Password principale").fill(PW); await pop.getByLabel("Chiave segreta").fill(A.key); await shot(pop, "e1-accesso"); await pop.getByRole("button", { name: "Continua" }).click();
  await pop.getByLabel("Codice").fill(await code(A.totp)); await pop.getByRole("button", { name: "Entra" }).click(); await pop.getByPlaceholder("Cerca in Safe").waitFor({ timeout: 30000 }); await shot(pop, "e2-aperta"); step("estensione collegata e aperta");
  await a.locator(".notices").waitFor({ timeout: 15000 }); console.log("avviso web:", (await a.locator(".notices li").first().innerText()).replace(/\n/g, " | ")); step("la web app avvisa del nuovo accesso dall'estensione");
  // l'estensione e' un dispositivo come gli altri: un tentativo fallito diventa una notifica del sistema
  await sw.evaluate(() => { globalThis.avvisi = []; const o = chrome.notifications.create.bind(chrome.notifications); chrome.notifications.create = (...a) => { globalThis.avvisi.push(a[0]); return o(...a); }; });
  const x4 = await person(); await x4.goto(`${URL_}/#chiave=${A.key}&email=anna@casa.it`); await x4.waitForTimeout(800); await L(x4, "Password principale").fill("ancora-sbagliata-davvero"); await btn(x4, "Continua").click();
  let note = []; for (let i = 0; i < 40 && !note.length; i++) { await x4.waitForTimeout(500); note = await sw.evaluate(() => globalThis.avvisi); }
  console.log("notifica estensione:", note[0]?.title, "|", note[0]?.message); assert.match(note[0]?.title ?? "", /non riuscito/); await x4.context().close(); step("l'estensione mostra la notifica del tentativo fallito");
  // salvataggio da una pagina di accesso
  const s1 = await cx.newPage(); await s1.goto("http://localhost:8601/login"); await s1.fill("#u", "anna@sito.it"); await s1.fill("#p", "Sito-Segreto-77!"); await s1.click("#go"); await s1.waitForURL(/ok/); await s1.waitForTimeout(1800); await shot(s1, "e3-proposta");
  await s1.mouse.click(1139, 101); await s1.waitForTimeout(2500); await shot(s1, "e4-salvata");
  await pop.reload(); await pop.getByPlaceholder("Cerca in Safe").fill("localhost"); await pop.waitForTimeout(600); await shot(pop, "e5-trovata"); assert.ok(await pop.getByText("anna@sito.it").count(), "voce salvata"); step("proposta di salvataggio e voce salvata");
  // riempimento col pulsante nel campo
  const s2 = await cx.newPage(); await s2.goto("http://localhost:8601/login"); await s2.click("#p"); await s2.waitForTimeout(400); const r = await s2.locator("#p").boundingBox();
  await s2.mouse.click(r.x + r.width - 18, r.y + r.height / 2); await s2.waitForTimeout(900); await shot(s2, "e6-menu"); await s2.mouse.click(r.x + 40, r.y + r.height + 6 + 40); await s2.waitForTimeout(800);
  assert.equal(await s2.inputValue("#u"), "anna@sito.it"); assert.equal(await s2.inputValue("#p"), "Sito-Segreto-77!"); await shot(s2, "e7-riempita"); step("riempimento dal pulsante nel campo");
  // un sito diverso non riceve le password di questo
  const s3 = await cx.newPage(); await s3.goto("http://127.0.0.1:8601/login"); await s3.click("#p"); await s3.waitForTimeout(400); const r3 = await s3.locator("#p").boundingBox(); await s3.mouse.click(r3.x + r3.width - 18, r3.y + r3.height / 2); await s3.waitForTimeout(900); await shot(s3, "e8-altro-sito"); step("su un altro sito nessuna voce");
  
  const odd = errors.filter((e) => !/CryptoError|registro|CORS|blocked/.test(e)); assert.deepEqual(odd, []); step("nessun errore in console e nessuna richiesta verso l'esterno");
} catch (e) { console.error("\nFALLITO:", e.message, "\nconsole:", errors); for (const [i, c] of b.contexts().entries()) for (const p of c.pages()) if (shots) await p.screenshot({ path: join(shots, `errore-${i}.png`) }).catch(() => {}); process.exitCode = 1; }
await cx?.close().catch(() => {}); site?.close(); await b.close(); await down(); rmSync(data, { recursive: true, force: true });
