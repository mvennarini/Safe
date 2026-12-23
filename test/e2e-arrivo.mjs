// L'app con una cartella sincronizzata arrivata a meta': non propone un secondo caveau, e quando i file ci sono passa da sola all'accesso.
// Uso: npm run build && node test/e2e-arrivo.mjs [cartella delle schermate]
import { chromium } from "playwright"; import { spawn } from "node:child_process"; import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs"; import { tmpdir } from "node:os"; import { join } from "node:path"; import assert from "node:assert/strict";
const root = join(import.meta.dirname, ".."), base = mkdtempSync(join(tmpdir(), "safe-arrivo-")), shots = process.argv[2], PW = "lampone-vascello-tundra-ottone"; if (shots) mkdirSync(shots, { recursive: true });
const b = await chromium.launch({ channel: "chromium" }), srv = []; let n = 0, p; const step = (s) => console.log(`ok ${++n} - ${s}`), shot = async (f) => { if (shots) { await p.waitForTimeout(900); await p.screenshot({ path: join(shots, `${f}.png`) }); } };
const device = async (name, port, folder, viewport) => {
  const U = `http://127.0.0.1:${port}`, tok = `gettone-di-prova-${name}-0123456789abcdefghij`;
  const s = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", "server/main.ts"], { cwd: root, env: { ...process.env, SAFE_APP: "1", PORT: String(port), SAFE_URL: U, SAFE_DATA: join(base, name), SAFE_FOLDER: folder, SAFE_LANG: "it" }, stdio: ["pipe", "pipe", "pipe"] }); srv.push(s); s.stdin.write(tok + "\n");
  await new Promise((ok, no) => { s.stdout.on("data", (d) => { if (String(d).includes("SAFE_PRONTO")) ok(); }); s.on("exit", () => no(new Error("server uscito"))); s.stderr.on("data", () => {}); });
  const cx = await b.newContext({ locale: "it-IT", viewport, serviceWorkers: "block" }); await cx.addCookies([{ name: "safe-app", value: tok, url: U, httpOnly: true, sameSite: "Strict" }]);
  await cx.addInitScript(() => { window.safeApp = { mode: "locale", touchId: false, version: "0.0.0", platform: "windows", device: "PC" }; window.safeNative = async () => false; });
  const g = await cx.newPage(); g.setDefaultTimeout(20000); await g.goto(U); return g;
};
try {
  const cloud = join(base, "cloud"), pc = join(base, "pc-cloud"); for (const d of [cloud, pc]) mkdirSync(d);
  p = await device("telefono", 8493, cloud, { width: 393, height: 852 }); const L = (g, t) => g.getByLabel(t, { exact: true }).and(g.locator("input"));
  await p.getByText("non c'è ancora nessun caveau").waitFor(); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector(".notice").getBoundingClientRect().right <= innerWidth)); await shot("vuota"); step("cartella vuota: lo dice sopra il modulo, senza impedire di creare il primo caveau");
  await L(p, "Come ti chiami").fill("Anna"); await L(p, "Password principale").fill(PW); await L(p, "Ripeti la password").fill(PW); await p.waitForTimeout(600); await p.getByRole("button", { name: "Crea il caveau" }).click(); await p.getByText("Salva questo foglio").first().waitFor();
  for (let i = 0; i < 40 && !(existsSync(join(cloud, "persona")) && readdirSync(join(cloud, "persona")).length); i++) await p.waitForTimeout(250);
  for (const d of ["persona", "casseforti"]) mkdirSync(join(pc, d));
  p = await device("pc", 8494, pc, { width: 1280, height: 820 }); await p.getByText("Il tuo caveau sta arrivando").waitFor(); assert.equal(await p.getByRole("button", { name: "Crea il caveau" }).count(), 0); assert.deepEqual(readdirSync(pc).sort(), ["casseforti", "persona"]); await p.getByRole("button", { name: "Cambia cartella" }).waitFor(); await shot("a-meta"); step("arrivate solo le cartelle: aspetta, non ne crea un altro e non scrive niente");
  cpSync(cloud, pc, { recursive: true }); await L(p, "Chiave segreta").waitFor({ timeout: 45000 }); await shot("arrivato"); step("arrivati i file: passa da sola all'accesso");
  writeFileSync(join(pc, "safe-kit.txt"), "prova"); const kit = async () => p.evaluate(async () => (await (await fetch("/api/cartella")).json()).folder.kit); for (let i = 0; i < 40 && !(await kit()); i++) await p.waitForTimeout(1000); assert.equal(await kit(), true); step("foglio di recupero nella cartella: se ne accorge");
} catch (e) { console.error("\nFALLITO:", e.stack?.split("\n").find((x) => x.includes("e2e-")), e.message); if (shots) await p?.screenshot({ path: join(shots, "errore.png") }); process.exitCode = 1; }
await b.close(); for (const s of srv) s.kill("SIGTERM"); rmSync(base, { recursive: true, force: true });
