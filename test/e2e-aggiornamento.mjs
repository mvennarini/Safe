// Una copia vecchia di Safe rimasta nel browser: se si rompe sui dati di una versione nuova, "Ricarica" deve far passare a quella
// nuova. Uso: npm run build && node test/e2e-aggiornamento.mjs
// La copia "vecchia" e' la stessa dist con un segno nell'HTML: dove c'e' il segno, il disegno dell'app si rompe a comando.
import { chromium } from "playwright"; import { spawn } from "node:child_process"; import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"; import { tmpdir } from "node:os"; import { join } from "node:path"; import assert from "node:assert/strict"; import { hotp } from "../server/secure.ts";
const root = join(import.meta.dirname, ".."), tmp = mkdtempSync(join(tmpdir(), "safe-agg-")), PORT = 8493, U = `http://localhost:${PORT}`, PW = "lampone-vascello-tundra-ottone";
for (const v of ["vecchia", "nuova"]) { for (const d of ["server", "core", "dist", "package.json"]) cpSync(join(root, d), join(tmp, v, d), { recursive: true }); symlinkSync(join(root, "node_modules"), join(tmp, v, "node_modules")); }
const edit = (f, a, b) => { const p = join(tmp, "vecchia/dist", f), s = readFileSync(p, "utf8"); assert.ok(s.includes(a), f); writeFileSync(p, s.replace(a, b)); };
edit("index.html", "<html ", '<html data-vecchia="1" '); edit("sw.js", 'CACHE = "safe-', 'CACHE = "safe-vecchia-');
let srv; const up = (v) => new Promise((ok, no) => { srv = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", "server/main.ts"], { cwd: join(tmp, v), env: { ...process.env, PORT, SAFE_URL: U, SAFE_DATA: join(tmp, "dati"), SAFE_SETUP_CODE: "PROV-ACOD", HOST: "127.0.0.1" } }); srv.stderr.on("data", (d) => console.error("SERVER", String(d))); srv.stdout.on("data", (d) => { if (String(d).includes("in ascolto")) ok(); }); srv.once("exit", () => no(new Error("il server si e' fermato"))); });
const down = () => new Promise((ok) => { srv.once("exit", ok); srv.kill("SIGTERM"); });
const b = await chromium.launch({ channel: "chromium" }); let n = 0; const step = (s) => console.log(`ok ${++n} - ${s}`);
try {
  await up("vecchia"); const c = await b.newContext({ locale: "it-IT", viewport: { width: 1360, height: 860 } }); await c.addInitScript(() => { const R = window.ResizeObserver; window.ResizeObserver = class extends R { constructor(f) { if (localStorage.getItem("rompi") && document.documentElement.dataset.vecchia && document.querySelector(".rail")) throw new Error("rotta apposta"); super(f); } }; });
  const p = await c.newPage(); p.setDefaultTimeout(20000); const L = (l) => p.getByLabel(l, { exact: true }).and(p.locator("input")), btn = (l) => p.getByRole("button", { name: l, exact: true }), old = () => p.evaluate(() => !!document.documentElement.dataset.vecchia);
  const unlock = async () => { await L("Password principale").fill(PW); await btn("Sblocca").click(); }, close = async () => { await p.evaluate(() => sessionStorage.clear()); await p.reload(); await L("Password principale").waitFor(); };
  await p.goto(U); await L("Codice di avvio").fill("prov-acod"); await L("Nome").fill("Anna"); await L("Email").fill("anna@casa.it"); await L("Password principale").fill(PW); await L("Ripeti la password").fill(PW); await p.waitForTimeout(900); await btn("Continua").click();
  const k = (await p.locator(".qrbox code").innerText()).replace(/\s/g, ""); await p.waitForTimeout(700); await p.locator(".otp input").first().click(); await p.keyboard.type(hotp(k, Math.floor(Date.now() / 30000)), { delay: 20 }); await p.getByText("Salva questo foglio").first().waitFor(); await p.locator(".check input").check(); await btn("Apri Safe").click(); await p.locator(".rail").waitFor();
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => 1)); await down(); await up("nuova");
  await p.reload(); await p.locator(".rail__update").waitFor(); assert.ok(await old()); step("con Safe aperta resta la copia vecchia, e compare il pulsante");
  const q = await c.newPage(); await q.goto(U); await close(); await p.waitForTimeout(1500); assert.ok(await old()); step("con un'altra finestra aperta non si cambia versione da soli");
  await p.evaluate(() => localStorage.setItem("rompi", "1")); await unlock(); await p.getByText("Qualcosa non va").waitFor(); step("la copia vecchia si rompe dopo lo sblocco");
  await q.close(); await p.getByRole("button", { name: "Ricarica" }).click(); await p.waitForFunction(() => !document.documentElement.dataset.vecchia && !!document.querySelector("input")); await unlock(); await p.locator(".rail").waitFor(); assert.ok(!(await old())); step("Ricarica passa alla versione nuova, e Safe si apre");
} catch (e) { console.error("\nFALLITO:", e.message); process.exitCode = 1; }
await b.close(); await down(); rmSync(tmp, { recursive: true, force: true });
