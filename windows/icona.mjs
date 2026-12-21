// L'icona dell'app per Windows dal logo (docs/logo/safe-icona-app.svg): il quadrato arrotondato a tutta superficie, come le
// altre app di Windows, in un .ico con le misure che usa Esplora risorse, piu' un PNG da 256 per la finestra e la prima pagina.
// Uso: node windows/icona.mjs <cartella di uscita>
import { chromium } from "playwright";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const out = process.argv[2], svg = readFileSync(join(import.meta.dirname, "../docs/logo/safe-icona-app.svg"), "utf8");
const sizes = [256, 64, 48, 32, 24, 16], pngs = [];
const b = await chromium.launch();
for (const s of sizes) {
  const p = await b.newPage({ viewport: { width: s, height: s } });
  await p.setContent(`<html><body style="margin:0;background:transparent">${svg.replace(/ width="\d+" height="\d+"/, ` width="${s}" height="${s}"`)}</body></html>`);
  pngs.push(await p.screenshot({ omitBackground: true })); await p.close();
}
await b.close();
writeFileSync(join(out, "icona.png"), pngs[0]);
// ICO: intestazione, una voce per misura, poi i PNG cosi' come sono (Windows Vista e successivi li leggono)
const head = Buffer.alloc(6 + 16 * sizes.length); head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4);
let off = head.length;
sizes.forEach((s, i) => { const e = 6 + 16 * i; head.writeUInt8(s >= 256 ? 0 : s, e); head.writeUInt8(s >= 256 ? 0 : s, e + 1); head.writeUInt16LE(1, e + 4); head.writeUInt16LE(32, e + 6); head.writeUInt32LE(pngs[i].length, e + 8); head.writeUInt32LE(off, e + 12); off += pngs[i].length; });
writeFileSync(join(out, "icona.ico"), Buffer.concat([head, ...pngs]));
