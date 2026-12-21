// L'icona adattiva di Android dal logo (docs/logo/safe-icona-app.svg): sfondo del colore del logo e, davanti, il disegno
// senza il quadrato, grande quanto la zona che ogni launcher mostra (la maschera puo' essere un cerchio o un quadrato).
// Uso: node android/icona.mjs <cartella res>
import { chromium } from "playwright";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const res = process.argv[2], svg = readFileSync(join(import.meta.dirname, "../docs/logo/safe-icona-app.svg"), "utf8");
const inner = svg.replace(/<rect [^>]*\/>/, "").replace(/ width="\d+" height="\d+"/, ' width="100%" height="100%"');
const full = svg.replace(/ width="\d+" height="\d+"/, ' width="100%" height="100%"');
const dens = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
const b = await chromium.launch();
const shot = async (px, html) => { const p = await b.newPage({ viewport: { width: px, height: px } }); await p.setContent(`<html><body style="margin:0;background:transparent">${html}</body></html>`); const o = await p.screenshot({ omitBackground: true }); await p.close(); return o; };
for (const [d, k] of Object.entries(dens)) {
  const dir = join(res, `mipmap-${d}`); mkdirSync(dir, { recursive: true });
  // primo piano: 108 dp, il disegno in 78 dp al centro
  const px = Math.round(108 * k), pad = Math.round(15 * k);
  writeFileSync(join(dir, "ic_launcher_foreground.png"), await shot(px, `<div style="position:absolute;inset:${pad}px">${inner}</div>`));
  // per i launcher vecchi: l'icona intera, 48 dp
  writeFileSync(join(dir, "ic_launcher.png"), await shot(Math.round(48 * k), full));
}
await b.close();
mkdirSync(join(res, "mipmap-anydpi-v26"), { recursive: true });
writeFileSync(join(res, "mipmap-anydpi-v26", "ic_launcher.xml"), `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
  <background android:drawable="@color/icona" />
  <foreground android:drawable="@mipmap/ic_launcher_foreground" />
</adaptive-icon>
`);
writeFileSync(join(res, "values", "icona.xml"), `<?xml version="1.0" encoding="utf-8"?>\n<resources><color name="icona">#0A0A0A</color></resources>\n`);
