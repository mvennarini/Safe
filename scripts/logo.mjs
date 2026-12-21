// Ricava i file del logo da web/src/logo.ts: kit in docs/logo, favicon in web/public. Uso: node scripts/logo.mjs
// Le icone PNG della PWA (icon-*.png) restano quelle a particelle gia' fatte; per rifarle dal vettoriale: node test/icone.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";
const { WORD, TEXT, MARK, MARK_SMALL, TILE, svgDots } = await import("../web/src/logo.ts");
const file = (v, color, bg = "", size = "") => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${v.viewBox}"${size}><title>Safe</title>${bg}<g fill="${color}">${svgDots(v.dots)}</g></svg>\n`;
const dark = (r) => `<rect width="100" height="100"${r ? ` rx="${r}"` : ""} fill="#0A0A0A"/>`;
writeFileSync("docs/logo/safe-scritta-bianco.svg", file(WORD, "#FFFFFF"));
writeFileSync("docs/logo/safe-scritta-nero.svg", file(WORD, "#111111"));
writeFileSync("docs/logo/safe-simbolo-bianco.svg", file(MARK, "#FFFFFF"));
writeFileSync("docs/logo/safe-simbolo-nero.svg", file(MARK, "#111111"));
writeFileSync("docs/logo/safe-icona-app.svg", file(TILE, "#FFFFFF", dark(23), ' width="1024" height="1024"'));
const fav = file(MARK_SMALL, "#FFFFFF", dark(22), ' width="64" height="64"');
writeFileSync("web/public/icon.svg", fav);
// favicon.ico: un PNG 32x32 dentro l'intestazione ICO
const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 32, height: 32 } });
await p.setContent(`<style>*{margin:0}svg{display:block;width:32px;height:32px}</style>${fav}`);
const png = await p.screenshot({ omitBackground: true }); await b.close();
const head = Buffer.alloc(22); head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(1, 4); head.writeUInt8(32, 6); head.writeUInt8(32, 7); head.writeUInt16LE(1, 10); head.writeUInt16LE(32, 12); head.writeUInt32LE(png.length, 14); head.writeUInt32LE(22, 18);
writeFileSync("web/public/favicon.ico", Buffer.concat([head, png]));
// anteprima dei link condivisi (Open Graph), 1200x630
const og = await chromium.launch(), q = await og.newPage({ viewport: { width: 1200, height: 630 } });
const font = readFileSync("web/public/fonts/red-hat-display-400-700-latin.woff2").toString("base64");
const mark = `<svg viewBox="${MARK.viewBox}" width="330" height="330"><g fill="#fff">${svgDots(MARK.dots)}</g></svg>`;
const word = `<svg class="w" viewBox="${TEXT.viewBox}"><g fill="#fff">${svgDots(TEXT.dots)}</g></svg>`;
// una per lingua: og.png in italiano, og-en.png in inglese
for (const [file, title, sub] of [
  ["og.png", "Il gestore di password che tieni a casa tua.", "Cifrato sul tuo dispositivo, anche contro i computer quantistici. Open source."],
  ["og-en.png", "The password manager you keep at home.", "Encrypted on your device, even against quantum computers. Open source."],
]) {
  await q.setContent(`<style>@font-face{font-family:R;src:url(data:font/woff2;base64,${font})}*{margin:0;box-sizing:border-box}body{width:1200px;height:630px;background:radial-gradient(120% 90% at 22% 50%,#1b1d20 0%,#0a0b0b 62%);color:#fff;font-family:R;display:flex;align-items:center;gap:56px;padding:0 96px;overflow:hidden}
.t{display:grid;gap:28px}.w{height:92px}h1{font-weight:500;font-size:46px;line-height:1.12;letter-spacing:-.01em;max-width:600px}p{font-size:25px;line-height:1.4;color:#a6abb2;max-width:600px}</style>
${mark}<div class="t">${word}<h1>${title}</h1><p>${sub}</p></div>`);
  await q.screenshot({ path: `web/public/${file}` });
}
await og.close();
console.log("logo rifatto");
