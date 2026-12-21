// Ricava le icone PNG da docs/logo/safe-icona-app.svg (vedi scripts/logo.mjs): si rilancia quando cambia il logo. Uso: node test/icone.mjs
// iPhone e Android ritagliano da soli gli angoli: per loro il fondo arriva fino al bordo.
import { chromium } from "playwright"; import { readFileSync } from "node:fs";
const svg = readFileSync("docs/logo/safe-icona-app.svg", "utf8"), full = svg.replace(/ rx="\d+"/, ""), b = await chromium.launch();
for (const [name, n, s] of [["icon-180", 180, full], ["icon-192", 192, svg], ["icon-512", 512, svg], ["icon-maskable", 512, full]]) { const p = await b.newPage({ viewport: { width: n, height: n } }); await p.setContent(`<style>*{margin:0}html{background:transparent}svg{display:block;width:${n}px;height:${n}px}</style>${s}`); await p.screenshot({ path: `web/public/${name}.png`, omitBackground: true }); }
await b.close();
