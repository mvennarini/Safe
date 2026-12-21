// Lo sfondo della finestra del DMG: trascina Safe in Applicazioni. 660x400 punti, in due risoluzioni.
// Uso: node mac/fondo-dmg.mjs <cartella di uscita>
import { chromium } from "playwright";
import { join } from "node:path";
const out = process.argv[2], b = await chromium.launch();
for (const [scale, name] of [[1, "fondo.png"], [2, "fondo@2x.png"]]) {
  const p = await b.newPage({ viewport: { width: 660, height: 400 }, deviceScaleFactor: scale });
  await p.setContent(`<html><body style="margin:0;width:660px;height:400px;background:radial-gradient(120% 90% at 50% 0%,#1d1f22 0%,#0d0e10 70%);font-family:-apple-system,system-ui;color:#e9e9ea;overflow:hidden">
    <div style="position:absolute;left:0;right:0;top:44px;text-align:center;font-size:22px;font-weight:600;letter-spacing:-.01em">Installa Safe</div>
    <div style="position:absolute;left:0;right:0;top:76px;text-align:center;font-size:13px;color:#9a9ca0">Trascina l'app nella cartella Applicazioni</div>
    <svg width="660" height="400" style="position:absolute;left:0;top:0" viewBox="0 0 660 400">
      <g fill="#cfd1d4">${Array.from({ length: 13 }, (_, i) => `<circle cx="${262 + i * 11}" cy="215" r="${1.3 + Math.sin((i / 12) * Math.PI) * 1.2}" opacity="${0.25 + (i / 12) * 0.7}"/>`).join("")}</g>
      <path d="M392 205 l12 10 l-12 10" fill="none" stroke="#e9e9ea" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>
    <div style="position:absolute;left:0;right:0;bottom:22px;text-align:center;font-size:11px;color:#6d6f73">Open source, AGPL. Le chiavi restano sui tuoi dispositivi.</div>
  </body></html>`);
  await p.screenshot({ path: join(out, name) });
}
await b.close();
