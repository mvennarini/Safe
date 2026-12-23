// Nelle app: dopo l'accesso Safe propone Face ID e riempimento automatico, e l'elenco per l'estensione si riscrive quando manca. L'app e' finta.
// Uso: npm run build && node test/e2e-comodo.mjs [cartella delle schermate]
import { chromium } from "playwright"; import { spawn } from "node:child_process"; import { mkdirSync, mkdtempSync, rmSync } from "node:fs"; import { tmpdir } from "node:os"; import { join } from "node:path"; import assert from "node:assert/strict"; import { hotp } from "../server/secure.ts";
const root = join(import.meta.dirname, ".."), data = mkdtempSync(join(tmpdir(), "safe-cm-")), shots = process.argv[2], PORT = 8491, U = `http://localhost:${PORT}`, PW = "lampone-vascello-tundra-ottone"; if (shots) mkdirSync(shots, { recursive: true });
const srv = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", "server/main.ts"], { cwd: root, env: { ...process.env, PORT, SAFE_URL: U, SAFE_DATA: data, SAFE_SETUP_CODE: "PROV-ACOD", HOST: "127.0.0.1" } }); srv.stderr.on("data", (d) => console.error("SERVER", String(d)));
await new Promise((ok) => srv.stdout.on("data", (d) => { if (String(d).includes("in ascolto")) ok(); }));
const b = await chromium.launch({ channel: "chromium" }), errors = []; let n = 0, p; const step = (s) => console.log(`ok ${++n} - ${s}`);
// l'app: Face ID, fornitore scelto ed elenco stanno nel localStorage, come sul telefono sopravvivono alla pagina
const APP = () => {
  window.safeApp = { mode: "server", origin: location.origin, touchId: true, autofill: true, platform: "ios", bio: "Face ID", device: "iPhone", version: "0" }; window.invii = 0;
  const g = (k) => localStorage.getItem(`finta-${k}`), s = (k, v) => localStorage.setItem(`finta-${k}`, v);
  window.safeNative = async (m) => {
    if (m.op === "touchid-stato") return !!g("volto"); if (m.op === "touchid-salva") { s("volto", m.key); return true; } if (m.op === "touchid-togli") { localStorage.removeItem("finta-volto"); return true; }
    if (m.op === "touchid-apri") throw new Error("SAFE_ANNULLATO");
    if (m.op === "riempimento-attiva") { s("scelta", "1"); return true; } if (m.op === "riempimento-stato") return { supported: true, enabled: !!g("scelta"), present: !!g("elenco") };
    if (m.op === "riempimento") { window.invii++; if (!g("scelta")) return false; s("elenco", "1"); return true; }
    if (m.op === "riempimento-arrivi") return "[]"; return false;
  };
};
const L = (t) => p.getByLabel(t, { exact: true }).and(p.locator("input")), btn = (t) => p.getByRole("button", { name: t, exact: true }), dlg = () => p.locator("dialog[open]"), has = (k) => p.evaluate((k) => localStorage.getItem(`finta-${k}`), k), shot = async (f) => { if (shots) { await p.waitForTimeout(500); await p.screenshot({ path: join(shots, `${f}.png`) }); } };
const relock = async () => { await p.evaluate(() => dispatchEvent(new Event("safe-blocca"))); await L("Password principale").waitFor(); await L("Password principale").fill(PW); await p.keyboard.press("Enter"); await p.locator(".rail").waitFor(); await p.waitForTimeout(3000); };
try {
  p = await (await b.newContext({ locale: "it-IT", viewport: { width: 390, height: 844 }, serviceWorkers: "block" })).newPage(); p.setDefaultTimeout(20000); p.on("pageerror", (e) => errors.push(e.stack || `${e.name}: ${e.message}`)); await p.addInitScript(APP); await p.goto(U);
  await L("Codice di avvio").fill("prov-acod"); await L("Nome").fill("Anna Verdi"); await L("Email").fill("anna@casa.it"); await L("Password principale").fill(PW); await L("Ripeti la password").fill(PW); await p.waitForTimeout(900); await btn("Continua").click();
  const k = (await p.locator(".qrbox code").innerText()).replace(/\s/g, ""); await p.waitForTimeout(700); await p.locator(".otp input").first().click(); await p.keyboard.type(hotp(k, Math.floor(Date.now() / 30000)), { delay: 20 }); await p.getByText("Salva questo foglio").first().waitFor(); await p.locator(".check input").check(); await btn("Apri Safe").click();

  await dlg().getByText("Vuoi aprire Safe con il volto?").waitFor(); await shot("volto"); assert.equal(await has("volto"), null); await dlg().getByRole("button", { name: "Attiva" }).click();
  await dlg().getByText("Vuoi usare Safe nelle app e nei siti?").waitFor(); assert.ok(await has("volto")); await shot("riempimento"); step("al primo accesso propone Face ID, poi il riempimento");
  assert.equal(await has("elenco"), null); await dlg().getByRole("button", { name: "Attiva" }).click(); await dlg().waitFor({ state: "detached" }); await p.waitForFunction(() => localStorage.getItem("finta-elenco")); step("attivando il riempimento l'elenco si scrive subito");

  await p.evaluate(() => localStorage.removeItem("finta-elenco")); await relock(); assert.equal(await has("elenco"), "1"); assert.equal(await dlg().count(), 0); step("se l'elenco manca, lo sblocco lo riscrive; cio' che e' attivo non si ripropone");
  await p.evaluate(() => { localStorage.removeItem("finta-elenco"); document.dispatchEvent(new Event("visibilitychange")); }); await p.waitForFunction(() => localStorage.getItem("finta-elenco")); step("tornando in Safe gia' aperta, l'elenco mancante si riscrive");
  const sent = await p.evaluate(() => window.invii); await p.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); await p.waitForTimeout(1200); assert.equal(await p.evaluate(() => window.invii), sent); step("se c'e' gia' non si rimanda per niente");

  await p.evaluate(() => { for (const x of ["volto", "scelta", "elenco"]) localStorage.removeItem(`finta-${x}`); }); await relock();
  await dlg().getByText("Vuoi aprire Safe con il volto?").waitFor(); await btn("Non ora").click(); await dlg().getByText("Vuoi usare Safe nelle app e nei siti?").waitFor(); await btn("Non ora").click(); await dlg().waitFor({ state: "detached" }); await relock(); assert.equal(await dlg().count(), 0); step("\"Non ora\" vale anche ai prossimi sblocchi");
  assert.equal(await has("elenco"), null); await p.evaluate(() => localStorage.setItem("finta-scelta", "1")); await p.waitForFunction(() => localStorage.getItem("finta-elenco"), null, { timeout: 45000 }); step("elenco rifiutato allo sblocco (estensione non ancora ripresa dal sistema): Safe riprova da sola");
  await p.evaluate(() => { for (const x of ["scelta", "elenco"]) localStorage.removeItem(`finta-${x}`); }); await relock();
  await p.evaluate(() => { localStorage.setItem("finta-scelta", "1"); document.dispatchEvent(new Event("visibilitychange")); }); await p.waitForFunction(() => localStorage.getItem("finta-elenco")); step("Safe scelta dalle impostazioni del sistema: l'elenco arriva tornando nell'app");
  assert.deepEqual(errors, []); console.log(`\n${n} prove superate`);
} catch (e) { console.error(e); if (shots) await p?.screenshot({ path: join(shots, "errore.png") }).catch(() => {}); process.exitCode = 1; } finally { await b.close(); srv.kill(); rmSync(data, { recursive: true, force: true }); }
