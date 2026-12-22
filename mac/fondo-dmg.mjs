// Lo sfondo della finestra del DMG: trascina Safe in Applicazioni. Il disegno sta nei primi 660x400 punti; il resto e' dello stesso
// colore, per le finestre che il Finder apre piu' grandi. Chiaro perche' il Finder scrive i nomi delle icone sempre in nero.
// Uso: node mac/fondo-dmg.mjs <cartella di uscita>
import { chromium } from "playwright";
import { join } from "node:path";
const out = process.argv[2], b = await chromium.launch();
for (const [scale, name] of [[1, "fondo.png"], [2, "fondo@2x.png"]]) {
  const p = await b.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: scale });
  await p.setContent(`<html><body style="margin:0;width:1600px;height:1000px;background:radial-gradient(760px 480px at 330px 0,#ffffff 0%,#f2f2f4 100%);font-family:-apple-system,system-ui;color:#1d1d1f;overflow:hidden">
    <div style="position:absolute;left:0;top:0;width:660px;height:400px">
    <div style="position:absolute;left:0;right:0;top:44px;text-align:center;font-size:22px;font-weight:600;letter-spacing:-.01em">Installa Safe</div>
    <div style="position:absolute;left:0;right:0;top:76px;text-align:center;font-size:13px;color:#6e6e73">Trascina l'app nella cartella Applicazioni</div>
    <svg width="660" height="400" style="position:absolute;left:0;top:0" viewBox="0 0 660 400">
      <g fill="#1d1d1f">${Array.from({ length: 13 }, (_, i) => `<circle cx="${262 + i * 11}" cy="215" r="${1.3 + Math.sin((i / 12) * Math.PI) * 1.2}" opacity="${0.15 + (i / 12) * 0.7}"/>`).join("")}</g>
      <path d="M392 205 l12 10 l-12 10" fill="none" stroke="#1d1d1f" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>
    <div style="position:absolute;left:0;right:0;bottom:22px;text-align:center;font-size:11px;color:#8e8e93">Open source, AGPL. Le chiavi nascono sui tuoi dispositivi e non ne escono mai in chiaro.</div>
    </div>
  </body></html>`);
  await p.screenshot({ path: join(out, name) });
}
await b.close();
