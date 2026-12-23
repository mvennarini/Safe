// Safe per Windows, come l'app per Mac: alla prima apertura la scelta della modalita', poi il server di Safe sul PC (lo stesso
// codice di server/, eseguito dal Node che sta dentro Electron) solo su 127.0.0.1, e la finestra con la pagina.
// Il gettone che apre la porta passa sullo standard input del server, mai nell'ambiente; chiusa l'app, il server esce.
"use strict";
const { app, BrowserWindow, clipboard, dialog, ipcMain, nativeTheme, powerMonitor, session, shell, Menu, Notification } = require("electron");
const { spawn } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const BG = "#0a0b0b";
// ogni modalita' ha la sua porta: la vista web tiene i dati per indirizzo, e non si mescolano. Per provarla sul Mac accanto
// all'app per Mac, che usa le stesse: SAFE_PORTA (solo fuori dal pacchetto).
const BASE = !app.isPackaged && Number(process.env.SAFE_PORTA) ? Number(process.env.SAFE_PORTA) : 47233;
const PORT = { locale: BASE, server: BASE + 1 };
const it = () => app.getLocale().toLowerCase().startsWith("it");
const say = (a, b) => (it() ? a : b);

// ---------- dove stanno le cose ----------
// Pacchettizzata: resources/server (server/, dist/, node_modules/, package.json) e resources/app (questi file).
// Durante lo sviluppo: la cartella del progetto.
const ROOT = app.isPackaged ? path.join(process.resourcesPath, "server") : path.join(__dirname, "..");
if (!app.isPackaged && process.env.SAFE_DATI) app.setPath("userData", process.env.SAFE_DATI);
const HERE = app.isPackaged ? __dirname : path.join(__dirname, "build", "app");
const SETUP = path.join(HERE, "scelta", "scelta.html");
/** Solo la prima pagina dell'app: un altro file del PC aperto nella finestra (o trascinato dentro) non comanda niente. */
const setupPage = (url) => { try { return new URL(url).href.split(/[?#]/)[0] === pathToFileURL(SETUP).href; } catch { return false; } };
const home = () => app.getPath("userData");
const logs = () => { const d = path.join(home(), "logs"); fs.mkdirSync(d, { recursive: true }); return d; };
const dataDir = (m) => { const d = path.join(home(), m); fs.mkdirSync(d, { recursive: true, mode: 0o700 }); return d; };

// ---------- impostazioni: modalita', cartella, indirizzo del server. Nessun segreto. ----------
const settingsFile = () => path.join(home(), "impostazioni.json");
function settings() { try { return JSON.parse(fs.readFileSync(settingsFile(), "utf8")); } catch { return {}; } }
function save(s) { fs.writeFileSync(settingsFile(), JSON.stringify(s, null, 2)); }

let win = null, server = null, falls = [];

// ---------- il server ----------
class Server {
  constructor(mode) {
    this.mode = mode; this.port = PORT[mode]; this.origin = `http://127.0.0.1:${this.port}`;
    this.token = crypto.randomBytes(32).toString("base64url"); this.proc = null; this.readyAt = null; this.onExit = null;
  }
  start() {
    return new Promise((ok, no) => {
      const s = settings(), log = fs.openSync(path.join(logs(), "server.log"), "a");
      const env = { ELECTRON_RUN_AS_NODE: "1", SAFE_APP: "1", PORT: String(this.port), SAFE_URL: this.origin, SAFE_DATA: dataDir(this.mode), NODE_ENV: "production", SYSTEMROOT: process.env.SYSTEMROOT ?? "", HOME: app.getPath("home"), TEMP: app.getPath("temp") };
      env.SAFE_LANG = it() ? "it" : "en";
      if (this.mode === "locale" && s.folder) env.SAFE_FOLDER = s.folder;
      if (this.mode === "server" && s.server) env.SAFE_REMOTE = s.server;
      const p = spawn(process.execPath, ["--disable-sigusr1", "--disable-warning=ExperimentalWarning", path.join(ROOT, "server", "main.ts")], { env, stdio: ["pipe", "pipe", log], windowsHide: true });
      this.proc = p;
      let done = false, last = "";
      const finish = (e) => { if (done) return; done = true; e ? no(e) : ok(); };
      p.stdout.on("data", (d) => {
        fs.writeSync(log, d);
        for (const line of d.toString("utf8").split("\n").filter(Boolean)) { last = line; if (line.includes("SAFE_PRONTO")) { this.readyAt = Date.now(); finish(); } }
      });
      p.on("error", (e) => finish(e));
      p.on("exit", (code, sig) => {
        const how = sig ? `segnale ${sig}` : `codice ${code}`;
        fs.writeSync(log, `${new Date().toISOString()} server uscito: ${how}\n`); fs.closeSync(log);
        const why = !last || last.includes("SAFE_PRONTO") ? say(`Il server di Safe si è fermato (${how}).`, `The Safe server stopped (${how}).`) : last;
        finish(new Error(why));
        if (this.proc === p) { this.proc = null; this.onExit?.(why); }
      });
      p.stdin.write(this.token + "\n");
      setTimeout(() => finish(new Error(say("Il server di Safe non è partito in tempo.", "The Safe server did not start in time."))), 20000);
    });
  }
  stop() { const p = this.proc; this.proc = null; if (!p) return; try { p.stdin.end(); } catch {} setTimeout(() => { try { p.kill(); } catch {} }, 1500); }
}

// ---------- finestra ----------
function getWindow() {
  if (win && !win.isDestroyed()) return win;
  win = new BrowserWindow({
    width: 1280, height: 820, minWidth: 380, minHeight: 560, backgroundColor: BG, show: false, title: "Safe", autoHideMenuBar: true,
    icon: path.join(HERE, "icona.png"),
    webPreferences: { preload: path.join(__dirname, "preload.cjs"), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false, webviewTag: false, navigateOnDragDrop: false },
  });
  win.once("ready-to-show", () => win.show());
  win.webContents.setWindowOpenHandler(({ url }) => { external(url); return { action: "deny" }; });
  win.webContents.on("will-navigate", (e, url) => { if (!page(url) && !setupPage(url)) { e.preventDefault(); if (!ours(url)) external(url); } });
  win.webContents.on("render-process-gone", () => { if (win && !win.isDestroyed()) reload(); });
  // niente zoom con la rotella o la tastiera: la pagina si adatta da sola
  win.webContents.on("zoom-changed", () => win.webContents.setZoomFactor(1));
  win.webContents.on("did-finish-load", () => { void win?.webContents.setVisualZoomLevelLimits(1, 1).catch(() => {}); });
  win.webContents.on("before-input-event", (e, i) => {
    const k = i.key.toLowerCase(), mod = i.control || i.meta;
    if (i.type !== "keyDown") return;
    if ((mod && (k === "r")) || k === "f5") { e.preventDefault(); reload(); }
    if (mod && k === "l" && server) { e.preventDefault(); lockNow(); }
    if (mod && ["+", "-", "=", "0"].includes(k)) e.preventDefault();
    if (!app.isPackaged && k === "f12") win.webContents.toggleDevTools();
  });
  win.on("closed", () => { win = null; });
  return win;
}
/** Solo se il server di Safe e' vivo (o e' ancora la prima pagina): altrimenti sulla porta potrebbe rispondere un altro programma. */
const reload = () => { if (!server || server.proc) win.webContents.reload(); };
/** Le pagine di Safe: /api/ sono dati, e una finestra non ci va mai. */
const page = (u) => ours(u) && !new URL(u).pathname.startsWith("/api/");
const ours = (u) => { try { const x = new URL(u); return !!server && x.hostname === "127.0.0.1" && Number(x.port) === server.port && x.protocol === "http:"; } catch { return false; } };
function external(u) { try { if (["http:", "https:", "mailto:"].includes(new URL(u).protocol)) void shell.openExternal(u); } catch {} }

// ---------- la scelta iniziale ----------
function showSetup() {
  stopServer();
  const w = getWindow();
  void w.loadFile(SETUP);
}
ipcMain.handle("setup", async (e, op, arg) => {
  if (!e.senderFrame || e.senderFrame !== e.sender.mainFrame || !setupPage(e.senderFrame.url)) throw new Error("no");
  if (op === "info") return { device: "PC", folder: true };
  if (op === "local") { const s = settings(); s.mode = "locale"; delete s.folder; save(s); void launch("locale"); return true; }
  if (op === "folder") {
    const f = await chooseFolder(); if (!f) return false;
    const s = settings(); s.mode = "locale"; s.folder = f; save(s); void launch("locale"); return true;
  }
  if (op === "server") {
    const u = new URL(String(arg)); if (u.protocol !== "https:") return say("Serve un indirizzo https.", "An https address is needed.");
    try {
      const r = await fetch(new URL("/api/stato", u.origin), { signal: AbortSignal.timeout(10000), redirect: "error" });
      const j = await r.json().catch(() => null);
      if (!j || !j.version) return say("A quell'indirizzo non c'è un server Safe.", "There is no Safe server at that address.");
    } catch (x) { return say(`Il server non risponde: ${x.cause?.message ?? x.message}`, `The server does not answer: ${x.cause?.message ?? x.message}`); }
    const s = settings(); s.mode = "server"; s.server = u.origin; save(s); void launch("server"); return "";
  }
  throw new Error("operazione sconosciuta");
});

async function chooseFolder() {
  const one = path.join(app.getPath("home"), "OneDrive");
  const r = await dialog.showOpenDialog(getWindow(), {
    title: say("Dove tenere il caveau cifrato", "Where to keep the encrypted vault"),
    buttonLabel: say("Usa questa cartella", "Use this folder"),
    defaultPath: fs.existsSync(one) ? one : app.getPath("documents"),
    properties: ["openDirectory", "createDirectory"],
  });
  return r.canceled ? null : r.filePaths[0];
}

// ---------- avvio della modalita' ----------
async function launch(mode) {
  stopServer();
  const s = new Server(mode); server = s;
  s.onExit = (why) => {
    // partito e poi caduto: si riavvia da solo, al massimo tre volte in dieci minuti
    const now = Date.now(); falls = falls.filter((t) => now - t < 600e3);
    if (s.readyAt && falls.length < 3) { falls.push(now); void launch(mode); } else failed(why);
  };
  try { await s.start(); } catch (e) { if (server === s) failed(e.message); return; }
  if (server !== s) return;
  await session.defaultSession.cookies.set({ url: s.origin + "/", name: "safe-app", value: s.token, httpOnly: true, sameSite: "strict", secure: false });
  void getWindow().loadURL(s.origin + "/");
}
function stopServer() { const s = server; server = null; if (s) { s.onExit = null; s.stop(); } }

async function failed(why) {
  const r = await dialog.showMessageBox(getWindow(), {
    type: "error", title: "Safe", message: say("Safe non riesce a partire", "Safe cannot start"),
    detail: `${why}\n\n${say("I tuoi dati non sono toccati. Il registro è in", "Your data is untouched. The log is in")} ${path.join(logs(), "server.log")}`,
    buttons: [say("Riprova", "Try again"), say("Cambia modalità", "Change mode"), say("Esci", "Quit")], defaultId: 0, cancelId: 2, noLink: true,
  });
  const m = settings().mode;
  if (r.response === 0 && m) void launch(m); else if (r.response === 1) { const s = settings(); delete s.mode; save(s); showSetup(); } else app.quit();
}

const lockNow = () => { if (win && server) void win.webContents.executeJavaScript("dispatchEvent(new Event('safe-blocca'))").catch(() => {}); };

// ---------- quello che la pagina puo' chiedere (vedi web/src/app.ts native) ----------
let clip = null, clipTimer = null;
/** Un segreto negli appunti di Windows, fuori dalla cronologia (Win+V) e dalla sincronizzazione fra PC: servono tre segni accanto al
 *  testo, che Electron non sa mettere insieme al testo. Li mette PowerShell; il testo passa sullo standard input, mai negli argomenti. */
const CLIP = `$ErrorActionPreference='Stop';Add-Type -AssemblyName System.Windows.Forms;$i=New-Object IO.StreamReader([Console]::OpenStandardInput(),[Text.Encoding]::UTF8);$d=New-Object Windows.Forms.DataObject;$d.SetText($i.ReadToEnd(),'UnicodeText');foreach($n in 'CanIncludeInClipboardHistory','CanUploadToCloudClipboard','ExcludeClipboardContentFromMonitorProcessing'){$d.SetData($n,$false,(New-Object IO.MemoryStream(,[byte[]](0,0,0,0))))};[Windows.Forms.Clipboard]::SetDataObject($d,$true)`;
function copySecret(text) {
  return new Promise((ok) => {
    // se PowerShell manca, e' vietato o non risponde, si copia nel modo semplice: copiare deve funzionare sempre
    const plain = () => { clipboard.writeText(text); ok(); };
    if (process.platform !== "win32") return plain();
    const p = spawn(path.join(process.env.SYSTEMROOT ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe"), ["-NoProfile", "-NonInteractive", "-STA", "-EncodedCommand", Buffer.from(CLIP, "utf16le").toString("base64")], { windowsHide: true, stdio: ["pipe", "ignore", "ignore"], timeout: 4000 });
    let done = false; const end = (good) => { if (done) return; done = true; if (good && clipboard.readText() === text) ok(); else plain(); };
    p.on("error", () => end(false)); p.on("exit", (c) => end(c === 0)); p.stdin.on("error", () => {}); p.stdin.end(text, "utf8");
  });
}
function clearClip() { clearTimeout(clipTimer); clipTimer = null; if (clip !== null && clipboard.readText() === clip) clipboard.clear(); clip = null; }
ipcMain.on("info", (e) => {
  if (!ours(e.senderFrame?.url ?? "")) { e.returnValue = null; return; }
  const s = settings();
  e.returnValue = { mode: server.mode, touchId: false, version: app.isPackaged ? app.getVersion() : require(path.join(ROOT, "package.json")).version, platform: "windows", device: "PC", ...(server.mode === "server" && s.server ? { origin: s.server } : {}) };
});
ipcMain.handle("native", async (e, m) => {
  if (!ours(e.senderFrame?.url ?? "") || e.senderFrame !== e.sender.mainFrame) throw new Error("Richiesta non valida.");
  switch (m?.op) {
    case "touchid-stato": return false;
    case "avviso": { if (Notification.isSupported()) new Notification({ title: String(m.title ?? "Safe").slice(0, 120), body: String(m.body ?? "").slice(0, 300) }).show(); return true; }
    case "appunti": {
      // un segreto copiato si toglie dopo il tempo scelto, ma solo se negli appunti c'e' ancora lui
      const text = String(m.text ?? ""); clearTimeout(clipTimer); if (m.secret && text) await copySecret(text); else clipboard.writeText(text); clip = m.secret ? text : null;
      if (m.secret && m.after > 0) clipTimer = setTimeout(clearClip, m.after * 1000);
      return true;
    }
    case "appunti-svuota": clearClip(); return true;
    case "cartella-scegli": { const f = await chooseFolder(); if (!f) return false; const s = settings(); s.folder = f; save(s); setTimeout(() => void launch("locale"), 100); return true; }
    case "cartella-togli": { const s = settings(); delete s.folder; save(s); setTimeout(() => void launch("locale"), 100); return true; }
    case "modalita": { setTimeout(() => { clearClip(); const s = settings(); delete s.mode; save(s); showSetup(); }, 50); return true; }
    case "caveau-elimina": {
      if (server?.mode !== "locale") throw new Error("Solo per il caveau su questo PC.");
      setTimeout(async () => {
        stopServer(); await new Promise((r) => setTimeout(r, 1800));
        fs.rmSync(path.join(home(), "locale"), { recursive: true, force: true });
        await session.defaultSession.clearStorageData({ origin: `http://127.0.0.1:${PORT.locale}` });
        const s = settings(); delete s.mode; delete s.folder; save(s); showSetup();
      }, 300);
      return true;
    }
    default: throw new Error("Operazione sconosciuta.");
  }
});

// ---------- avvio ----------
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(() => {
    app.setAppUserModelId("io.github.mvennarini.safe");
    nativeTheme.themeSource = "dark";
    Menu.setApplicationMenu(null);
    // permessi: nessuno, tranne gli appunti in scrittura che la pagina chiede gia' all'app
    session.defaultSession.setPermissionRequestHandler((_wc, perm, cb) => cb(perm === "clipboard-sanitized-write"));
    // lo schermo si blocca o il PC va in sospensione: Safe si chiude
    for (const ev of ["lock-screen", "suspend"]) powerMonitor.on(ev, lockNow);
    const m = settings().mode;
    if (m === "locale" || m === "server") void launch(m); else showSetup();
  });
  app.on("window-all-closed", () => { clearClip(); stopServer(); app.quit(); });
  app.on("before-quit", () => { clearClip(); stopServer(); });
}
