// Cio' che nasce nell'estensione di riempimento di iPhone e Mac (passkey e password nuove) entra nel caveau: qui l'app e' finta.
// Uso: npm run build && node test/e2e-passkey.mjs [cartella delle schermate]
import { chromium } from "playwright"; import { spawn } from "node:child_process"; import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"; import { tmpdir } from "node:os"; import { join } from "node:path"; import { DatabaseSync } from "node:sqlite"; import assert from "node:assert/strict"; import { hotp } from "../server/secure.ts";
const root = join(import.meta.dirname, ".."), data = mkdtempSync(join(tmpdir(), "safe-pk-")), shots = process.argv[2], PORT = 8486, U = `http://localhost:${PORT}`, PW = "lampone-vascello-tundra-ottone"; if (shots) mkdirSync(shots, { recursive: true });
const srv = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", "server/main.ts"], { cwd: root, env: { ...process.env, PORT, SAFE_URL: U, SAFE_DATA: data, SAFE_SETUP_CODE: "PROV-ACOD", HOST: "127.0.0.1" } }); srv.stderr.on("data", (d) => console.error("SERVER", String(d)));
await new Promise((ok) => srv.stdout.on("data", (d) => { if (String(d).includes("in ascolto")) ok(); }));
const b = await chromium.launch({ channel: "chromium" }), errors = []; let n = 0, a, l; const step = (s) => console.log(`ok ${++n} - ${s}`);
const sql = (q, ...x) => { const d = new DatabaseSync(join(data, "safe.db"), { readOnly: true }), r = d.prepare(q).all(...x); d.close(); return r; };
const L = (p, t) => p.getByLabel(t, { exact: true }).and(p.locator("input")), btn = (p, t) => p.getByRole("button", { name: t, exact: true }), nav = (p, t) => p.locator(".rail").getByRole("button", { name: t, exact: true }).click(), dlg = (p) => p.locator("dialog[open]");
const synced = async (p) => { await p.waitForTimeout(400); await p.waitForFunction(() => /Aggiornato$/.test(document.querySelector(".link")?.textContent ?? "")); await p.waitForTimeout(400); }, shot = async (p, f) => { if (shots) { await p.waitForTimeout(900); await p.screenshot({ path: join(shots, `${f}.png`) }); } };
const node = (p, t) => p.locator(".lib__node").filter({ has: p.locator(".lib__go", { hasText: new RegExp(`^${t}\\d*$`) }) }).first(), open = async (p, t) => { await node(p, t).locator(".lib__go").click(); await p.waitForTimeout(500); }, unfold = async (p) => { for (const h = p.locator(".items__group.is-shut .items__gname"); await h.count();) { await h.first().click(); await p.waitForTimeout(150); } }, rows = async (p) => (await unfold(p), await p.locator(".items .item[data-id] b").allInnerTexts()).sort();
const share = async (p, t) => { await node(p, t).hover(); await node(p, t).getByRole("button", { name: "Azioni sulla cartella" }).click(); await p.getByRole("menuitem", { name: "Condividi", exact: true }).click(); await dlg(p).waitFor(); };
async function person(url, name, email, first) {
  const p = await (await b.newContext({ locale: "it-IT", viewport: { width: 1360, height: 860 }, serviceWorkers: "block" })).newPage(); p.setDefaultTimeout(20000); p.on("pageerror", (e) => errors.push(e.stack || `${e.name}: ${e.message}`)); await p.addInitScript(APPLE); await p.goto(url);
  if (first) await L(p, "Codice di avvio").fill("prov-acod"); await L(p, "Nome").fill(name); await L(p, "Email").fill(email); await L(p, "Password principale").fill(PW); await L(p, "Ripeti la password").fill(PW); await p.waitForTimeout(900); await btn(p, "Continua").click();
  const k = (await p.locator(".qrbox code").innerText()).replace(/\s/g, ""); await p.waitForTimeout(700); await p.locator(".otp input").first().click(); await p.keyboard.type(hotp(k, Math.floor(Date.now() / 30000)), { delay: 20 }); await p.getByText("Salva questo foglio").first().waitFor(); await p.locator(".check input").check(); await btn(p, "Apri Safe").click(); await p.locator(".rail").waitFor(); return p;
}
// l'app: tiene gli arrivi nel sessionStorage (resistono a un ricaricamento) e ricorda l'ultimo elenco ricevuto
const APPLE = () => {
  window.safeApp = { mode: "server", origin: location.origin, touchId: false, autofill: true, platform: "ios", bio: "Face ID", device: "iPhone", version: "0" }; window.elenco = null; window.semi = new Set();
  const get = () => JSON.parse(sessionStorage.getItem("arrivi") ?? "[]"), set = (l) => sessionStorage.setItem("arrivi", JSON.stringify(l));
  window.arriva = (...l) => { set([...get(), ...l]); document.dispatchEvent(new Event("visibilitychange")); };
  window.safeNative = async (m) => {
    if (m.seed) window.semi.add(m.seed);
    if (m.op === "riempimento") { window.elenco = m.list; return true; } if (m.op === "riempimento-stato") return { supported: true, enabled: true };
    if (m.op === "riempimento-arrivi") return JSON.stringify(get()); if (m.op === "riempimento-arrivati") { if (window.interrotta) throw new Error("app chiusa"); set(get().filter((a) => !m.ids.includes(a.id))); return true; }
    return false;
  };
};
try {
  a = await person(U, "Anna Verdi", "anna@casa.it", true); await nav(a, "Password"); await synced(a);
  const key = (id, rpId, user = "dQ") => ({ id, rpId, user, name: "anna", key: "a2V5", createdAt: Date.now() }), left = () => a.evaluate(() => JSON.parse(sessionStorage.getItem("arrivi")).length), arrive = async (...l) => { await a.evaluate((l) => window.arriva(...l), l); await a.waitForTimeout(500); await synced(a); await a.waitForTimeout(1200); }, list = () => a.evaluate(() => window.elenco);

  await arrive({ id: "p1", at: 1, title: "esempio.it", username: "anna", url: "https://esempio.it", passkey: key("K1", "esempio.it") }, { id: "s1", at: 2, target: "p1", title: "esempio.it", username: "anna", url: "https://esempio.it", password: "Nuova-42!" });
  let l = await list(); assert.equal(l.length, 1); assert.deepEqual([l[0].username, l[0].password, l[0].sites, l[0].passkeys.map((k) => k.id)], ["anna", "Nuova-42!", ["esempio.it"], ["K1"]]); assert.equal(await left(), 0); assert.deepEqual(await rows(a), ["esempio.it"]);
  assert.match((await a.evaluate(() => [...window.semi])).join(), /^[A-Za-z0-9_-]{43}$/); step("una passkey nuova e poi la sua password diventano una voce sola");

  await a.evaluate(() => { window.interrotta = true; }); await arrive({ id: "p2", at: 3, title: "altro.it", username: "", url: "https://altro.it", passkey: key("K2", "altro.it") }, { id: "s2", at: 4, title: "negozio.it", username: "", url: "https://negozio.it", password: "Generata-1" }); assert.equal(await left(), 2);
  await a.evaluate(() => { window.interrotta = false; }); await arrive(); assert.equal(await left(), 0); assert.deepEqual(await rows(a), ["altro.it", "esempio.it", "negozio.it"]); step("se l'app si chiude a meta' si riprende senza perdere ne' raddoppiare");
  await arrive({ id: "s3", at: 5, title: "negozio.it", username: "anna@casa.it", url: "https://negozio.it", password: "Generata-1" }); l = (await list()).find((x) => x.title === "negozio.it"); assert.equal(l.username, "anna@casa.it"); assert.equal((await list()).length, 3); step("la password generata prende il nome utente quando arriva");

  const id = (await list()).find((x) => x.title === "esempio.it").id;
  await arrive({ id: "p3", at: 6, target: id, title: "esempio.it", username: "anna", url: "https://esempio.it", passkey: key("K3", "esempio.it") }, { id: "p4", at: 7, target: id, title: "esempio.it", username: "anna", url: "https://esempio.it", passkey: key("K4", "esempio.it", "Mg") }, { id: "s4", at: 8, target: id, title: "esempio.it", username: "anna", url: "https://esempio.it", password: "Cambiata-43!" });
  l = (await list()).find((x) => x.id === id); assert.deepEqual(l.passkeys.map((k) => k.id), ["K3", "K4"]); assert.equal(l.password, "Cambiata-43!"); step("una passkey rifatta per lo stesso account sostituisce la vecchia, un altro account si aggiunge");

  await a.locator(".items").getByText("esempio.it", { exact: true }).first().click(); await a.locator(".detail .line", { hasText: "Passkey" }).first().waitFor(); assert.equal(await a.locator(".detail .line", { hasText: "Passkey" }).count(), 2); await a.getByText("Password precedenti (1)").waitFor(); await shot(a, "scheda");
  await btn(a, "Modifica").first().click(); await btn(a, "Togli la passkey").first().click(); await shot(a, "modifica"); await btn(a, "Salva").first().click(); await synced(a); await a.waitForTimeout(1500); l = (await list()).find((x) => x.id === id); assert.deepEqual(l.passkeys.map((k) => k.id), ["K4"]); assert.equal(l.password, "Cambiata-43!"); step("scheda e modifica: le passkey si vedono e si tolgono, il resto della voce non cambia");

  // un link a tempo non porta mai la chiave privata
  await a.locator(".detail").getByRole("button", { name: /Condividi/ }).first().click(); await dlg(a).getByText("Con un link").click(); await btn(a, "Crea il link").click(); const link = await a.locator(".linkbox span").first().innerText(), g = await (await b.newContext({ locale: "it-IT", serviceWorkers: "block" })).newPage(); let blob = ""; await g.goto(link); await g.waitForTimeout(1500);
  const more = g.getByRole("button", { name: /Mostra|Apri/ }); if (await more.count()) await more.first().click().catch(() => {}); await g.waitForTimeout(800); const text = await g.locator("body").innerText(); assert.match(text, /esempio\.it/); assert.doesNotMatch(text, /Passkey|K4|a2V5/); step("il link per chi non ha Safe non porta la passkey");
  assert.deepEqual(errors, []); console.log(`\n${n} prove superate`);
} catch (e) { console.error(e); if (shots) await a?.screenshot({ path: join(shots, "errore.png") }).catch(() => {}); process.exitCode = 1; } finally { await b.close(); srv.kill(); rmSync(data, { recursive: true, force: true }); }
