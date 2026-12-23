// Allegati anche sul dispositivo, e ricostruzione di un server vuoto da quello che il dispositivo ha.
// Uso: npm run build && node test/e2e-ricostruzione.mjs [cartella delle schermate]
import { chromium } from "playwright"; import { spawn } from "node:child_process"; import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"; import { tmpdir } from "node:os"; import { join } from "node:path"; import { DatabaseSync } from "node:sqlite"; import assert from "node:assert/strict"; import { hotp } from "../server/secure.ts";
const root = join(import.meta.dirname, ".."), data = mkdtempSync(join(tmpdir(), "safe-ric-")), shots = process.argv[2], PORT = 8487, U = `http://localhost:${PORT}`, PW = "lampone-vascello-tundra-ottone"; if (shots) mkdirSync(shots, { recursive: true });
let srv; const start = async () => { srv = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", "server/main.ts"], { cwd: root, env: { ...process.env, PORT, SAFE_URL: U, SAFE_DATA: data, SAFE_SETUP_CODE: "PROV-ACOD", HOST: "127.0.0.1" } }); srv.stderr.on("data", (d) => console.error(String(d)));
  await new Promise((ok) => srv.stdout.on("data", (d) => { if (String(d).includes("in ascolto")) ok(); })); };
const stop = async () => { const e = new Promise((ok) => srv.once("exit", ok)); srv.kill("SIGTERM"); await e; };
await start();
const b = await chromium.launch({ channel: "chromium" }), errors = []; let n = 0, a, l; const step = (s) => console.log(`ok ${++n} - ${s}`);
const sql = (q, ...x) => { const d = new DatabaseSync(join(data, "safe.db"), { readOnly: true }), r = d.prepare(q).all(...x); d.close(); return r; };
const L = (p, t) => p.getByLabel(t, { exact: true }).and(p.locator("input")), btn = (p, t) => p.getByRole("button", { name: t, exact: true }), nav = (p, t) => p.locator(".rail").getByRole("button", { name: t, exact: true }).click(), dlg = (p) => p.locator("dialog[open]");
const synced = async (p) => { await p.waitForTimeout(400); await p.waitForFunction(() => /Aggiornato$/.test(document.querySelector(".link")?.textContent ?? "")); await p.waitForTimeout(400); }, shot = async (p, f) => { if (shots) { await p.waitForTimeout(900); await p.screenshot({ path: join(shots, `${f}.png`) }); } };
const node = (p, t) => p.locator(".lib__node").filter({ has: p.locator(".lib__go", { hasText: new RegExp(`^${t}\\d*$`) }) }).first(), open = async (p, t) => { await node(p, t).locator(".lib__go").click(); await p.waitForTimeout(500); }, unfold = async (p) => { for (const h = p.locator(".items__group.is-shut .items__gname"); await h.count();) { await h.first().click(); await p.waitForTimeout(150); } }, rows = async (p) => (await unfold(p), await p.locator(".items .item[data-id] b").allInnerTexts()).sort();
const share = async (p, t) => { await node(p, t).hover(); await node(p, t).getByRole("button", { name: "Azioni sulla cartella" }).click(); await p.getByRole("menuitem", { name: "Condividi", exact: true }).click(); await dlg(p).waitFor(); };
async function person(url, name, email, first) {
  const p = await (await b.newContext({ locale: "it-IT", viewport: { width: 1360, height: 860 }, serviceWorkers: "block" })).newPage(); p.setDefaultTimeout(20000); p.on("pageerror", (e) => errors.push(e.stack || `${e.name}: ${e.message}`)); await p.goto(url);
  if (first) await L(p, "Codice di avvio").fill("prov-acod"); await L(p, "Nome").fill(name); await L(p, "Email").fill(email); await L(p, "Password principale").fill(PW); await L(p, "Ripeti la password").fill(PW); await p.waitForTimeout(900); await btn(p, "Continua").click();
  const k = (await p.locator(".qrbox code").innerText()).replace(/\s/g, ""); await p.waitForTimeout(700); await p.locator(".otp input").first().click(); await p.keyboard.type(hotp(k, Math.floor(Date.now() / 30000)), { delay: 20 }); await p.getByText("Salva questo foglio").first().waitFor(); await p.locator(".check input").check(); await btn(p, "Apri Safe").click(); await p.locator(".rail").waitFor(); return p;
}
const files = (p) => p.evaluate(() => new Promise((ok) => { const r = indexedDB.open("safe"); r.onsuccess = () => { const q = r.result.transaction("files").objectStore("files").getAllKeys(); q.onsuccess = () => { r.result.close(); ok(q.result.length); }; }; }));
const until = async (f, ms = 40000) => { const e = Date.now() + ms; for (;;) { if (await f()) return; if (Date.now() > e) throw new Error("tempo scaduto: " + f); await new Promise((ok) => setTimeout(ok, 200)); } };
const data_ = async (p) => { await nav(p, "Impostazioni"); await p.locator(".tabs").getByText("I tuoi dati", { exact: true }).click(); };
const otp = async (p) => { const k = (await p.locator(".qrbox code").innerText()).replace(/\s/g, ""); await p.waitForTimeout(700); await p.locator(".otp input").first().click(); await p.keyboard.type(hotp(k, Math.floor(Date.now() / 30000)), { delay: 20 }); await p.getByText("Salva questo foglio").waitFor(); };
const openItem = async (p, name) => { await nav(p, "Password"); await p.getByPlaceholder("Cerca in tutte").fill(name); await p.waitForTimeout(500); await p.locator(".items").getByText(name, { exact: true }).click(); await p.locator(".detail h2").waitFor(); };
const got = async (p, name) => { const [d] = await Promise.all([p.waitForEvent("download"), p.locator(".detail .line", { hasText: name }).getByRole("button", { name: "Scarica" }).click()]); return readFileSync(await d.path(), "utf8"); };
const N = 360, count = () => sql("SELECT count(*) n FROM items WHERE deleted = 0")[0].n;
try {
  a = await person(U, "Anna Verdi", "anna@casa.it", true); await synced(a);
  const f = join(data, "..", `bw-${process.pid}.json`), folders = Array.from({ length: 12 }, (_, i) => ({ id: String(i), name: `Cartella ${i}` }));
  writeFileSync(f, JSON.stringify({ encrypted: false, folders, items: Array.from({ length: N }, (_, i) => ({ type: 1, name: `Servizio ${i}`, folderId: String(i % 12), login: { username: `utente${i}`, password: `Prova-${i}-42!` } })) }));
  await data_(a); await btn(a, "Importa").click(); await a.locator("input[type=file]").setInputFiles(f); await btn(a, `Importa ${N}`).click(); await until(() => count() === N); rmSync(f);
  for (const [x, t] of [["Servizio 7", "uno"], ["Servizio 8", "due"]]) { await openItem(a, x); await a.locator(".detail input[type=file]").setInputFiles({ name: `${t}.txt`, mimeType: "text/plain", buffer: Buffer.from(`contenuto ${t}`) }); await a.locator(".detail").getByText(`${t}.txt`).waitFor(); await synced(a); }
  // la seconda persona, con una cassaforte in comune
  await nav(a, "Amministrazione"); await btn(a, "Invita").click(); await L(a, "Per chi è").fill("Luca"); await btn(a, "Crea l'invito").click(); await a.waitForTimeout(600);
  const conf = async () => { const c = a.getByRole("dialog", { name: "Confermi che sei tu?" }); if (await c.count()) { await c.locator("input[type=password]").fill(PW); await c.getByRole("button", { name: "Conferma", exact: true }).click(); } }; await conf();
  const link = await a.locator(".linkbox span").first().innerText(); await btn(a, "Fatto").click(); l = await person(link, "Luca Neri", "luca@casa.it"); await synced(l); await synced(a);
  await nav(a, "Password"); await a.getByPlaceholder("Cerca in tutte").fill(""); await share(a, "Cartella 7"); await dlg(a).getByText("Luca Neri").click(); await dlg(a).getByRole("button", { name: "Condividi", exact: true }).click(); await dlg(a).waitFor({ state: "detached" }); await synced(a);
  await btn(l, "Accetta").click(); await synced(l); await until(async () => (await files(l)) === 1); assert.equal(await files(a), 2); step("allegati anche sul dispositivo, da soli, pure a chi riceve la cassaforte");

  await stop(); await a.waitForTimeout(500); await openItem(a, "Servizio 8"); assert.equal(await got(a, "due.txt"), "contenuto due"); step("server spento: l'allegato si apre lo stesso");
  // una modifica fatta a server spento deve arrivare anche lei
  await btn(a, "Modifica").click(); await a.locator("form input").first().fill("Servizio 8 bis"); await btn(a, "Salva").click(); await a.locator(".detail h2").getByText("Servizio 8 bis").waitFor();

  rmSync(data, { recursive: true, force: true }); mkdirSync(data); await start(); await a.evaluate(() => dispatchEvent(new Event("online")));
  await a.getByText("Il server risponde ma è vuoto").waitFor(); await shot(a, "vuoto"); await btn(a, "Ricostruisci").first().click(); step("server vuoto riconosciuto, la copia resta");
  await a.getByText(/360 voci e tutti gli allegati \(2\)/).waitFor(); await shot(a, "dati"); await a.locator(".set, .card").getByRole("button", { name: "Ricostruisci", exact: true }).last().click(); await L(a, "Codice di avvio o invito").fill("prov-acod"); await dlg(a).locator("input[type=password]").fill("sbagliata"); await shot(a, "finestra");
  await btn(a, "Continua").click(); await dlg(a).locator(".notice").waitFor(); assert.equal(sql("SELECT count(*) n FROM users")[0].n, 0);
  await dlg(a).locator("input[type=password]").fill(PW); await btn(a, "Continua").click(); await a.getByText("Il server nuovo ha un codice suo").waitFor(); await shot(a, "2fa");
  // ripensarci non tocca niente
  await btn(a, "Indietro").click(); await a.locator("input[type=password]").fill(PW); await a.keyboard.press("Enter"); await a.locator(".rail").waitFor(); assert.equal(await files(a), 2); step("password sbagliata e ripensamento: tutto resta com'era");
  await data_(a); await a.locator(".card").getByRole("button", { name: "Ricostruisci", exact: true }).last().click(); await L(a, "Codice di avvio o invito").fill("prov-acod"); await dlg(a).locator("input[type=password]").fill(PW); await btn(a, "Continua").click();
  // gli allegati non passano: poi l'app si chiude a meta', prima ancora di aver confermato il foglio
  let broken = true; await a.route("**/api/allegati/**", (r) => (broken && r.request().method() === "PUT" ? r.abort() : r.continue()));
  await otp(a); assert.equal(count(), 0); await a.reload(); await a.locator("input[type=password]").fill(PW); await a.keyboard.press("Enter"); await a.locator(".rail").waitFor(); await until(() => count() === N);
  await a.getByText(/mancano 2 cose/).waitFor(); await shot(a, "in-corso"); assert.equal(sql("SELECT count(*) n FROM files")[0].n, 0); assert.equal(await files(a), 2); step("chiusa a meta': riprende con la password, 360 voci caricate, gli allegati aspettano");
  broken = false; await a.evaluate(() => dispatchEvent(new Event("online"))); await until(() => sql("SELECT count(*) n FROM files")[0].n === 2); await a.getByText(/Sto ricostruendo/).waitFor({ state: "detached" }); await synced(a);
  assert.equal(count(), N); assert.equal(sql("SELECT count(*) n FROM vaults WHERE kind = 'shared'")[0].n, 1); await until(async () => (await files(a)) === 2);
  await openItem(a, "Servizio 8 bis"); assert.equal(await got(a, "due.txt"), "contenuto due"); await openItem(a, "Servizio 7"); assert.equal(await got(a, "uno.txt"), "contenuto uno"); await a.getByPlaceholder("Cerca in tutte").fill(""); await a.waitForTimeout(600); assert.equal(await node(a, "Cartella 7").count() > 0, true); await shot(a, "finita"); step("finita: voci, modifica fatta offline, cassaforte condivisa e allegati, senza doppioni");

  // l'altra persona: l'invito aperto come link non cancella la sua copia, incollato nella finestra la ricarica
  await nav(a, "Amministrazione"); await btn(a, "Invita").click(); await L(a, "Per chi è").fill("Luca"); await btn(a, "Crea l'invito").click(); await a.waitForTimeout(600); await conf(); const again = await a.locator(".linkbox span").first().innerText(); await btn(a, "Fatto").click();
  await l.goto("about:blank"); await l.goto(again); await L(l, "Nome").fill("Luca"); await L(l, "Email").fill("luca@casa.it"); await L(l, "Password principale").fill(PW); await L(l, "Ripeti la password").fill(PW); await l.waitForTimeout(900); await btn(l, "Continua").click(); await l.getByText("c'è ancora la copia di").waitFor(); assert.equal(await files(l), 1); step("l'invito aperto dove c'e' una copia non la cancella");
  await l.reload(); await l.locator(".rail").waitFor(); /* ricaricando entro pochi minuti si riapre da sola */ await data_(l); await l.locator(".card").getByRole("button", { name: "Ricostruisci", exact: true }).last().click(); await L(l, "Codice di avvio o invito").fill(again); await dlg(l).locator("input[type=password]").fill(PW); await btn(l, "Continua").click();
  await otp(l); await l.locator(".check input").check(); await btn(l, "Apri Safe").click(); await l.locator(".rail").waitFor(); await until(() => count() === N + 30); await until(() => sql("SELECT count(*) n FROM files")[0].n === 3); await synced(l); await l.getByText("Cartella 7 (copia)").first().waitFor(); step("anche chi non era amministratore ricarica la sua copia");
  assert.deepEqual(errors, []);
} catch (e) { console.error("\nFALLITO:", e.message, errors); if (shots) { await a?.screenshot({ path: join(shots, "errore-a.png") }); await l?.screenshot({ path: join(shots, "errore-l.png") }); } process.exitCode = 1; }
await b.close(); srv.kill("SIGTERM"); rmSync(data, { recursive: true, force: true });
