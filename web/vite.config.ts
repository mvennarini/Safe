import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const root = import.meta.dirname, out = join(root, "../dist");
/** Scrive dentro il service worker l'elenco dei file e la loro impronta: una versione si scarica tutta o per niente. */
const sw = (): Plugin => ({
  name: "safe-sw", apply: "build",
  closeBundle() {
    const files: string[] = [], walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else files.push("/" + relative(out, p).replaceAll("\\", "/")); } };
    walk(out);
    const list = files.filter((f) => f !== "/sw.js" && f !== "/index.html").sort(), h = createHash("sha256");
    for (const f of [...list, "/index.html"]) h.update(f).update(readFileSync(join(out, f)));
    writeFileSync(join(out, "sw.js"), readFileSync(join(root, "sw.js"), "utf8").replace("__VERSIONE__", h.digest("hex").slice(0, 16)).replace("__FILE__", JSON.stringify(["/", ...list])));
  },
});
export default defineConfig({
  root, define: { __VERSION__: JSON.stringify(JSON.parse(readFileSync(join(root, "../package.json"), "utf8")).version) }, plugins: [react(), sw()], worker: { format: "es" },
  build: { outDir: out, emptyOutDir: true, target: "es2023", modulePreload: { polyfill: false }, chunkSizeWarningLimit: 3000, assetsInlineLimit: 0 },
  server: { port: 5179, proxy: { "/api": { target: "http://localhost:7233", headers: { origin: "http://localhost:7233" } } } },
});
