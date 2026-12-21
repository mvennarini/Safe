// L'icona dell'app per Mac dal logo dell'app (docs/logo/safe-icona-app.svg): la forma arrotondata di macOS, 824 px su 1024,
// con il margine e l'ombra che hanno le altre icone del Dock. Uso: node mac/icona.mjs <cartella di uscita>
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import { join } from "node:path";
const out = process.argv[2], svg = readFileSync(join(import.meta.dirname, "../docs/logo/safe-icona-app.svg"), "utf8").replace(/ rx="\d+"/, "").replace(/ width="\d+" height="\d+"/, ' width="824" height="824"');
const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 1024, height: 1024 } });
await p.setContent(`<html><body style="margin:0;background:transparent"><div style="position:absolute;left:100px;top:92px;width:824px;height:824px;border-radius:185px;overflow:hidden;box-shadow:0 12px 28px rgba(0,0,0,.38),0 0 0 1px rgba(255,255,255,.07) inset">${svg}</div></body></html>`);
await p.screenshot({ path: join(out, "icona-1024.png"), omitBackground: true });
await b.close();
