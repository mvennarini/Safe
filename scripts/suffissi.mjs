// Prepara per le app native (Swift e Kotlin, che non hanno tldts) due elenchi, in nativa/:
//   suffissi.txt         la Public Suffix List, compresi i domini privati (duckdns.org, github.io...), presa dal tldts installato:
//                        cosi' app, web ed estensione usano la stessa. "*.ck" vale per ogni nome sotto, "!www.ck" e' un'eccezione.
//   browser-android.txt  i browser a cui credere quando dicono su che sito sono, con l'impronta SHA-256 del loro certificato:
//                        l'elenco pubblico che Google usa per le passkey (https://developer.android.com/identity/sign-in/privileged-apps).
// Uso: node scripts/suffissi.mjs [--browser]   (con --browser scarica di nuovo anche il secondo)
import { mkdirSync, writeFileSync } from "node:fs";
import { edgeChild, edgeLength, edgeStart, exceptionsRoot, labelText, nodeFlags, rulesRoot } from "../node_modules/tldts/dist/es6/src/data/trie.js";
const at = []; { let o = 0; for (const n of edgeLength) { at.push(o); o += n; } }
const out = [];
const visit = (node, name, mark) => {
  if (name && nodeFlags[node]) out.push(mark + name);
  for (let e = edgeStart[node]; e < edgeStart[node + 1]; e++) visit(edgeChild[e], labelText.slice(at[e], at[e] + edgeLength[e]) + (name ? `.${name}` : ""), mark);
};
visit(rulesRoot, "", ""); visit(exceptionsRoot, "", "!");
mkdirSync("nativa", { recursive: true });
writeFileSync("nativa/suffissi.txt", `${out.sort().join("\n")}\n`); console.log(`suffissi: ${out.length}`);
if (process.argv.includes("--browser")) {
  // solo browser veri e propri, nelle versioni pubbliche: niente servizi, scrivanie remote o build di prova
  const WANT = /^(com\.android\.chrome|com\.chrome\.(beta|dev|canary)|org\.chromium\.chrome|org\.mozilla\.(firefox|firefox_beta|focus|fennec_aurora|fenix|focus\.beta|focus\.nightly|klar)|com\.microsoft\.emmx(\.(canary|dev|beta))?|com\.brave\.browser(_beta|_nightly)?|app\.vanadium\.browser|com\.vivaldi\.browser(\.snapshot)?|com\.sec\.android\.app\.sbrowser(\.beta)?|com\.duckduckgo\.mobile\.android|com\.opera\.(browser|mini\.native)(\.beta)?|ai\.perplexity\.comet|net\.waterfox\.android\.release)$/;
  const j = await (await fetch("https://www.gstatic.com/gpm-passkeys-privileged-apps/apps.json")).json(), rows = [];
  for (const { info } of j.apps) if (WANT.test(info.package_name)) for (const s of info.signatures) if (s.build === "release") rows.push(`${info.package_name} ${s.cert_fingerprint_sha256.replace(/:/g, "").toLowerCase()}`);
  writeFileSync("nativa/browser-android.txt", `${rows.sort().join("\n")}\n`); console.log(`browser: ${rows.length}`);
}
