// Il foglio di recupero stampato: bianco, intero, una pagina sola, dall'ingresso e da un dialogo, in italiano e inglese.
// Uso: npm run build && node test/e2e-stampa.mjs [cartella dove lasciare i PDF]
import { chromium } from "playwright"; import { spawn } from "node:child_process"; import { mkdtempSync, rmSync, writeFileSync } from "node:fs"; import { tmpdir } from "node:os"; import { join } from "node:path"; import assert from "node:assert"; import { hotp } from "../server/secure.ts";
const root = join(import.meta.dirname, ".."), out = process.argv[2], PW = "lampone-vascello-tundra-ottone";
async function giro(l, PORT) {
  const T = (a, b) => (l === "en" ? a : b), data = mkdtempSync(join(tmpdir(), "safe-stampa-")), U = `http://localhost:${PORT}`;
  const srv = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", "server/main.ts"], { cwd: root, env: { ...process.env, PORT, SAFE_URL: U, SAFE_DATA: data, SAFE_SETUP_CODE: "PROV-ACOD", HOST: "127.0.0.1" } });
  await new Promise((ok) => srv.stdout.on("data", (d) => { if (String(d).includes("in ascolto")) ok(); })); const b = await chromium.launch({ channel: "chromium" });
  try {
    const p = await (await b.newContext({ locale: T("en-GB", "it-IT"), viewport: { width: 1360, height: 850 }, serviceWorkers: "block" })).newPage(); p.setDefaultTimeout(10000);
    const L = (x) => p.getByLabel(x, { exact: true }).and(p.locator("input")), btn = (x) => p.getByRole("button", { name: x, exact: true });
    const prova = async (nome, voci) => {
      const f = p.locator("body > .printonly"); assert.equal(await f.count(), 1); assert.equal(await f.isVisible(), false, "a schermo non si vede");
      await p.emulateMedia({ media: "print" }); assert.equal(await f.isVisible(), true);
      const r = await p.evaluate(() => { const f = document.querySelector("body > .printonly"); return { altri: [...document.body.children].filter((x) => x !== f && x.getClientRects().length).length, fondo: getComputedStyle(document.body).backgroundColor, tagliato: [...f.querySelectorAll("*")].some((x) => x.scrollWidth > x.clientWidth + 1 && x.clientWidth > 0 && !x.closest("svg")), testo: f.textContent }; });
      assert.deepEqual([r.altri, r.fondo, r.tagliato], [0, "rgb(255, 255, 255)", false]); for (const v of voci) assert.match(r.testo, v);
      const pdf = await p.pdf({ format: "A4", preferCSSPageSize: false }); assert.equal(pdf.toString("latin1").match(/\/Type\s*\/Page\b/g).length, 1, "una pagina"); if (out) writeFileSync(join(out, `${nome}-${l}.pdf`), pdf);
      await p.emulateMedia({ media: null });
    };
    await p.goto(U); await L(T("Setup code", "Codice di avvio")).fill("prov-acod"); await L(T("Name", "Nome")).fill("Anna"); await L("Email").fill("anna@casa.example"); await L(T("Master password", "Password principale")).fill(PW); await L(T("Repeat password", "Ripeti la password")).fill(PW); await p.waitForTimeout(900); await btn(T("Continue", "Continua")).click();
    await p.locator(".qrbox code").waitFor(); const k = (await p.locator(".qrbox code").innerText()).replace(/\s/g, ""); await p.waitForTimeout(700); await p.locator(".otp input").first().click(); await p.keyboard.type(hotp(k, Math.floor(Date.now() / 30000)), { delay: 20 });
    await p.locator(".sheet").waitFor(); await prova("ingresso", [/[0-9A-Z-]{63}/, /anna@casa\.example/, /\n[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}\n/]);
    await p.locator(".check input").check(); await btn(T("Open Safe", "Apri Safe")).click(); await p.locator(".rail").waitFor(); assert.equal(await p.locator(".printonly").count(), 0, "i codici non restano nella pagina");
    await p.locator(".rail").getByRole("button", { name: T("Settings", "Impostazioni"), exact: true }).click(); await btn(T("Create new ones", "Creane di nuovi")).click(); await btn(T("Create", "Crea")).click(); const c = p.getByRole("dialog").getByLabel(T("Master password", "Password principale"), { exact: true });
    await Promise.race([c.waitFor().then(async () => { await c.fill(PW); await p.keyboard.press("Enter"); }).catch(() => {}), p.locator("dialog .sheet").waitFor()]); await p.locator("dialog .sheet").waitFor(); await prova("dialogo", [/\n[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}\n/]); console.log(l, "ok");
  } catch (e) { console.error(l, "FALLITO:", e.message); process.exitCode = 1; } finally { await b.close(); srv.kill("SIGTERM"); rmSync(data, { recursive: true, force: true }); }
}
await Promise.all([giro("en", 8521), giro("it", 8522)]);
