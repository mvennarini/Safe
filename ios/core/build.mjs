// Impacchetta il nucleo per iPhone in un solo file per JavaScriptCore: ios/App/Resources/core.js
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const shim = { "node:crypto": "shim/crypto.ts", "node:sqlite": "shim/sqlite.ts", "node:fs": "shim/fs.ts", "node:path": "shim/path.ts", "node:child_process": "shim/child_process.ts", "node:http": "shim/http.ts", "node:net": "shim/net.ts", "@simplewebauthn/server": "shim/webauthn.ts" };
await build({
  entryPoints: [here("entry.ts")], bundle: true, format: "iife", platform: "neutral", target: "safari16", outfile: here("../App/Resources/core.js"),
  mainFields: ["module", "main"], minify: false, legalComments: "none", logLevel: "warning",
  plugins: [{ name: "safe-ios", setup(b) {
    b.onResolve({ filter: /^(node:|@simplewebauthn\/server$)/ }, (a) => { const s = shim[a.path]; if (!s) throw new Error("modulo non disponibile su iPhone: " + a.path); return { path: here(s) }; });
    b.onResolve({ filter: /\/fuori\.ts$/ }, (a) => (a.importer.includes("/server/") ? { path: here("fuori.ts") } : undefined));
  } }],
});
console.log("core.js pronto");
