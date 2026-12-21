// Il ponte fra la pagina e l'app. Sulla pagina della prima scelta: window.safeSetup. Sulla pagina di Safe (127.0.0.1):
// window.safeApp (cosa sa fare l'app, come sul Mac) e window.safeNative, che risponde come webkit.messageHandlers.safe.
"use strict";
const { contextBridge, ipcRenderer } = require("electron");
if (location.protocol === "file:") {
  contextBridge.exposeInMainWorld("safeSetup", {
    info: () => ipcRenderer.invoke("setup", "info"),
    local: () => ipcRenderer.invoke("setup", "local"),
    folder: () => ipcRenderer.invoke("setup", "folder"),
    server: (u) => ipcRenderer.invoke("setup", "server", String(u)),
  });
} else if (location.hostname === "127.0.0.1") {
  const info = ipcRenderer.sendSync("info");
  if (info) {
    contextBridge.exposeInMainWorld("safeApp", Object.freeze(info));
    contextBridge.exposeInMainWorld("safeNative", (m) => ipcRenderer.invoke("native", m));
  }
}
