// Costruisce l'estensione per i browser: node extension/build.mjs
//   dist/chrome   Chrome, Edge, Brave, Opera (Manifest V3; il motore in un documento offscreen)
//   dist/firefox  Firefox (Manifest V2, pagina di sfondo persistente: l'unica che tiene il motore aperto)
//   dist/safari   Safari su Mac (Manifest V2), da trasformare in app con extension/safari.sh
// e gli zip da caricare negli store o da installare a mano.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import react from "@vitejs/plugin-react";
import { build } from "vite";

const here = import.meta.dirname, root = join(here, ".."), src = join(here, "src"), out = join(here, "dist"), stage = join(out, "_comune");
const version = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version;
rmSync(out, { recursive: true, force: true });
const quiet = { logLevel: "error", configFile: false };

// pagine (popup, scheda di una voce nuova e motore), con il worker di Argon2
await build({ ...quiet, root: src, base: "/", plugins: [react()], publicDir: false, worker: { format: "es" },
  build: { outDir: stage, emptyOutDir: true, target: "es2022", modulePreload: { polyfill: false }, chunkSizeWarningLimit: 3000, assetsInlineLimit: 0, rollupOptions: { input: { popup: join(src, "popup.html"), host: join(src, "host.html"), scheda: join(src, "scheda.html") } } } });
// script delle pagine e service worker di Chrome: un file solo ciascuno, senza import
for (const [entry, name, format] of [["content.ts", "content", "iife"], ["bg-chrome.ts", "bg", "es"]]) {
  await build({ ...quiet, publicDir: false, build: { outDir: stage, emptyOutDir: false, target: "es2022", minify: true, lib: { entry: join(src, entry), formats: [format], name: "safe", fileName: () => `${name}.js` } } });
}
// caratteri e icone
cpSync(join(root, "web/public/fonts"), join(stage, "fonts"), { recursive: true });
cpSync(join(here, "_locales"), join(stage, "_locales"), { recursive: true });
mkdirSync(join(stage, "icons"));
for (const s of [16, 32, 48, 96, 128]) execFileSync("sips", ["-z", String(s), String(s), join(root, "web/public/icon-512.png"), "--out", join(stage, `icons/${s}.png`)], { stdio: "ignore" });

const icons = Object.fromEntries([16, 32, 48, 96, 128].map((s) => [s, `icons/${s}.png`]));
const common = { name: "__MSG_name__", description: "__MSG_description__", default_locale: "en", version, icons, homepage_url: "https://safe.worldai.it" };
const content = [{ matches: ["http://*/*", "https://*/*"], js: ["content.js"], all_frames: true, run_at: "document_idle" }];
const csp = "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'";
const manifests = {
  chrome: { manifest_version: 3, ...common, minimum_chrome_version: "116",
    action: { default_popup: "popup.html", default_title: "__MSG_action__", default_icon: icons },
    background: { service_worker: "bg.js", type: "module" },
    permissions: ["storage", "offscreen", "scripting", "activeTab", "clipboardWrite", "notifications"], host_permissions: ["http://*/*", "https://*/*"],
    content_scripts: content, content_security_policy: { extension_pages: csp },
    commands: { _execute_action: { suggested_key: { default: "Ctrl+Shift+L", mac: "Command+Shift+L" } } } },
  firefox: { manifest_version: 2, ...common,
    browser_action: { default_popup: "popup.html", default_title: "__MSG_action__", default_icon: icons },
    background: { page: "host.html", persistent: true },
    permissions: ["storage", "activeTab", "clipboardWrite", "notifications", "http://*/*", "https://*/*"],
    content_scripts: content, content_security_policy: csp,
    commands: { _execute_browser_action: { suggested_key: { default: "Ctrl+Shift+L", mac: "Command+Shift+L" } } },
    browser_specific_settings: { gecko: { id: "safe@mvennarini.github.io", strict_min_version: "140.0", data_collection_permissions: { required: ["none"] } } } },
  safari: { manifest_version: 2, ...common,
    browser_action: { default_popup: "popup.html", default_title: "__MSG_action__", default_icon: icons },
    background: { page: "host.html", persistent: true },
    permissions: ["storage", "activeTab", "clipboardWrite", "notifications", "http://*/*", "https://*/*"],
    content_scripts: content, content_security_policy: csp },
};
for (const [b, m] of Object.entries(manifests)) {
  const dir = join(out, b); cpSync(stage, dir, { recursive: true });
  if (b !== "chrome") rmSync(join(dir, "bg.js")); else cpSync(join(src, "passkey.js"), join(dir, "passkey.js"));
  writeFileSync(join(dir, "manifest.json"), JSON.stringify(m, null, 2));
  if (b !== "safari") execFileSync("zip", ["-qr", join(out, `Safe-${b}-${version}.zip`), "."], { cwd: dir });
}
rmSync(stage, { recursive: true });
console.log(`Pronto: extension/dist (chrome, firefox, safari) e gli zip, versione ${version}`);
