// Salute: il controllo dei furti di dati non cambia la disposizione della pagina.
// Uso: npm run build && node test/e2e-salute.mjs [cartella delle schermate]
import { createHash } from "node:crypto";
import { chromium } from "playwright"; import { spawn } from "node:child_process"; import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"; import { tmpdir } from "node:os"; import { join } from "node:path"; import { DatabaseSync } from "node:sqlite"; import assert from "node:assert/strict"; import { hotp } from "../server/secure.ts";
const root = join(import.meta.dirname, ".."), data = mkdtempSync(join(tmpdir(), "safe-sa-")), shots = process.argv[2], PORT = 8490, U = `http://localhost:${PORT}`, PW = "lampone-vascello-tundra-ottone"; if (shots) mkdirSync(shots, { recursive: true });
const srv = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", "server/main.ts"], { cwd: root, env: { ...process.env, PORT, SAFE_URL: U, SAFE_DATA: data, SAFE_SETUP_CODE: "PROV-ACOD", HOST: "127.0.0.1" } }); srv.stderr.on("data", (d) => console.error("SERVER", String(d)));
await new Promise((ok) => srv.stdout.on("data", (d) => { if (String(d).includes("in ascolto")) ok(); }));
const b = await chromium.launch({ channel: "chromium" }), errors = []; let n = 0, p; const step = (s) => console.log(`ok ${++n} - ${s}`), alive = () => { const d = new DatabaseSync(join(data, "safe.db"), { readOnly: true }), r = d.prepare("SELECT count(*) n FROM items WHERE deleted = 0").get().n; d.close(); return r; };
try {
  p = await (await b.newContext({ locale: "it-IT", viewport: { width: 1700, height: 1000 }, serviceWorkers: "block", permissions: ["clipboard-read", "clipboard-write"] })).newPage(); p.setDefaultTimeout(15000); p.on("pageerror", (e) => errors.push(e.stack || `${e.name}: ${e.message}`));
  const L = (t) => p.getByLabel(t, { exact: true }).and(p.locator("input")), btn = (t) => p.getByRole("button", { name: t, exact: true }), nav = (t) => p.locator(".rail").getByRole("button", { name: t, exact: true }).click(), dlg = p.locator("dialog[open]");
  const synced = async () => { await p.waitForTimeout(400); await p.waitForFunction(() => /Aggiornato$/.test(document.querySelector(".link")?.textContent ?? "")); await p.waitForTimeout(400); }, shot = async (f) => { if (shots) { await p.waitForTimeout(700); await p.screenshot({ path: join(shots, `${f}.png`) }); } };
  await p.goto(U); await L("Codice di avvio").fill("prov-acod"); await L("Nome").fill("Anna"); await L("Email").fill("anna@casa.it"); await L("Password principale").fill(PW); await L("Ripeti la password").fill(PW); await p.waitForTimeout(900); await btn("Continua").click();
  const k = (await p.locator(".qrbox code").innerText()).replace(/\s/g, ""); await p.waitForTimeout(700); await p.locator(".otp input").first().click(); await p.keyboard.type(hotp(k, Math.floor(Date.now() / 30000)), { delay: 20 }); await p.getByText("Salva questo foglio").first().waitFor(); await p.locator(".check input").check(); await btn("Apri Safe").click(); await p.locator(".rail").waitFor();
  const sha = (x) => createHash("sha1").update(x).digest("hex").toUpperCase(), bad = ["Uguale-Prova-77!", "abc123"], login = (name, password) => ({ type: 1, name, login: { username: "anna@casa.it", password, uris: [{ uri: `https://${name.toLowerCase().replace(/ /g, "")}.esempio.it` }] } });
  const f = join(data, "bw.json"); writeFileSync(f, JSON.stringify({ encrypted: false, folders: [], items: [login("Uno", bad[0]), login("Due", bad[0]), login("Tre", bad[0]), login("Debole", bad[1]), login("Debole due", "qwerty"), login("Forte", "Vento-Tegola-Quarzo-918!")] }));
  await nav("Impostazioni"); await p.locator(".tabs").getByText("I tuoi dati", { exact: true }).click(); await btn("Importa").click(); await p.locator("input[type=file]").setInputFiles(f); await btn("Importa 6").click(); await p.getByText(/6 voci importate/).waitFor(); await synced();
  // Have I Been Pwned finto: nessuna richiesta esce di qui
  await p.route("**/violate/*", (r) => { const q = r.request().url().split("/").pop(); return r.fulfill({ json: { range: bad.map(sha).filter((h) => h.startsWith(q)).map((h) => `${h.slice(5)}:463`).join("\n") } }); });
  const where = () => p.evaluate(() => Object.fromEntries([...document.querySelectorAll(".view--health .card")].map((c) => { const r = c.getBoundingClientRect(); return [c.querySelector("h2").firstChild.textContent.trim(), [Math.round(r.left), Math.round(r.top + scrollY), Math.round(r.width)]]; })));
  for (const [w, h] of [[1700, 1000], [1200, 860], [390, 844]]) {
    await p.setViewportSize({ width: 1700, height: 1000 }); await nav("Password"); await nav("Salute"); await p.locator(".hgroup").first().waitFor(); await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(1200);
    const a = await where(); await shot(`salute-${w}-prima`); await btn("Controlla adesso").click(); await p.getByText("Ultimo controllo").waitFor(); await p.waitForTimeout(900); const z = await where(); await shot(`salute-${w}-dopo`);
    assert.deepEqual(Object.keys(z), Object.keys(a)); for (const k of Object.keys(a)) { assert.equal(z[k][0], a[k][0], `${k}: cambia colonna`); assert.equal(z[k][2], a[k][2], `${k}: cambia larghezza`); }
    if (w === 1700) { assert.notEqual(a.Ripetute[0], a.Deboli[0]); assert.equal(z.Deboli[1], a.Deboli[1]); }
    // "Ultimo controllo" in riga col bottone, e le frecce tutte sulla stessa verticale
    const mid = (r) => r.y + r.height / 2, note = await p.getByText("Ultimo controllo").boundingBox(), bt = await btn("Controlla di nuovo").boundingBox(); if (w > 400) assert.ok(Math.abs(mid(note) - mid(bt)) < 1.5, `storto di ${mid(note) - mid(bt)}`);
    const arrows = await p.locator(".view--health .items--flat .item__open > .ico").evaluateAll((l) => l.map((e) => Math.round(e.getBoundingClientRect().right))); assert.equal(arrows.length, 4); assert.equal(new Set(arrows).size, 1);
    step(`Salute a ${w}: il controllo non sposta i riquadri di lato, tutto allineato`);
  }
  assert.deepEqual(errors, []);
} catch (e) { console.error("\nFALLITO:", e.message, errors); if (shots) await p?.screenshot({ path: join(shots, "errore.png") }); process.exitCode = 1; }
await b.close(); srv.kill("SIGTERM"); rmSync(data, { recursive: true, force: true });
