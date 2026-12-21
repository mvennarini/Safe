// L'icona per iPhone dal logo dell'app (docs/logo/safe-icona-app.svg): quadrata e piena, gli angoli li taglia iOS.
// Uso: node ios/icona.mjs <cartella Assets.xcassets>
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import { join } from "node:path";
const out = process.argv[2], svg = readFileSync(join(import.meta.dirname, "../docs/logo/safe-icona-app.svg"), "utf8").replace(/ rx="\d+"/, "");
const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 1024, height: 1024 } });
await p.setContent(`<html><body style="margin:0;background:#0A0A0A">${svg.replace(/ width="\d+" height="\d+"/, ' width="1024" height="1024"')}</body></html>`);
await p.screenshot({ path: join(out, "AppIcon.appiconset/icona-1024.png"), omitBackground: false });
await p.screenshot({ path: join(out, "Logo.imageset/logo.png"), omitBackground: false, clip: { x: 0, y: 0, width: 1024, height: 1024 } });
await b.close();
