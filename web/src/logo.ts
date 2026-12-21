// Il logo (scelto da Michele il 21/12/2026): la nuvola di particelle dell'icona, che si addensa attorno al buco della
// serratura, e "Safe" scritto coi puntini dei campi. Disegnato qui una volta sola, sempre uguale (numeri casuali con seme):
// lo usano l'app (Wordmark, Mark) e scripts/logo.mjs, che ne ricava i file del kit e la favicon.
const rnd = (seed: number) => () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
/** La serratura in coordinate -1..1, y verso il basso: distanza dal bordo (negativa dentro il buco). */
const hole = (x: number, y: number) => { const c = Math.hypot(x, y + .17) - .2, w = .085 + (y + .05) * .2, k = Math.max(-.05 - y, y - .42, Math.abs(x) - w); return Math.min(c, k); };
const f1 = (n: number) => +n.toFixed(1), f2 = (n: number) => +n.toFixed(2);
/** Un puntino: centro, raggio, opacita'. */
export type Dot = [number, number, number, number];

/** La nuvola centrata in (cx, cy), raggio S. n particelle, rim sul bordo del buco; size ingrandisce i puntini (per le misure piccole). */
export function cloud(cx: number, cy: number, S: number, { n = 1400, rim = 260, spread = .3, seed = 3, size = 1, dust = 0, square = false } = {}): Dot[] {
  const R = rnd(seed), s: Dot[] = [];
  const put = (x: number, y: number, r: number, o: number) => { s.push([f1(cx + x * S), f1(cy + y * S), f2(r * S * size), f2(o)]); };
  for (let i = 0, k = 0; k < n && i < n * 40; i++) {
    const x = (R() * 2 - 1) * .95, y = (R() * 2 - 1) * .95, d = hole(x, y); if (d < .02) continue;
    const e = square ? Math.pow(Math.abs(x) ** 4 + Math.abs(y + .05) ** 4, .25) : Math.hypot(x, y + .05);
    const p = Math.exp(-d / spread) * (1 - Math.min(1, Math.max(0, (e - .62) / .22)));
    if (R() > p) continue; k++; put(x, y, .009 + R() * .008, .45 + R() * .55 * Math.exp(-d / .25));
  }
  for (let i = 0, k = 0; k < rim && i < 80000; i++) { const x = (R() * 2 - 1) * .5, y = (R() * 2 - 1) * .7, d = hole(x, y); if (d > .02 && d < .045) { put(x, y, .009 + R() * .004, .95); k++; } }
  for (let i = 0; i < dust; i++) put(R() * 2 - 1, R() * 2 - 1, .004 + R() * .005, .15 + R() * .4);
  return s;
}
// le lettere dei campi (5x7), come in dotfield.tsx
const DOTS: Record<string, string> = { S: "01111100001000001110000010000111110", a: "00000000000111000001011111000101111", f: "00110010010100011100010000100001000", e: "00000000000111010001111111000001110" };
const GAP = .8; // spazio fra le lettere, in puntini
export function dotWord(x0: number, y0: number, p: number, word = "Safe"): Dot[] {
  const s: Dot[] = []; let x = x0; for (const ch of word) { const g = DOTS[ch]; for (let k = 0; k < 35; k++) if (g[k] === "1") s.push([f1(x + (k % 5) * p + p / 2), f1(y0 + Math.floor(k / 5) * p + p / 2), f2(p * .4), 1]); x += (5 + GAP) * p; }
  return s;
}
const P = 9.2, S = 70, C = S * .8, TX = 2 * C + 20, WW = (4 * (5 + GAP) - GAP) * P;
/** Scritta intera: viewBox e puntini (in currentColor). */
export const WORD = { viewBox: `-4 -4 ${f1(TX + WW + 8)} ${f1(2 * C + 8)}`, dots: [...cloud(C, C + 3, S), ...dotWord(TX, C - 3.5 * P, P)] };
/** Solo la parola a puntini. */
export const TEXT = { viewBox: `-2 -2 ${f1(WW + 4)} ${f1(7 * P + 4)}`, dots: dotWord(0, 0, P) };
/** Solo la nuvola. */
export const MARK = { viewBox: "-60 -60 120 120", dots: cloud(0, 3, 56) };
/** Per le misure piccole (favicon): meno particelle, piu' grandi. */
export const MARK_SMALL = { viewBox: "0 0 100 100", dots: cloud(50, 52, 56, { n: 260, rim: 90, spread: .2, size: 2.2 }) };
/** L'icona come quella della PWA: nuvola quadrata e pulviscolo. */
export const TILE = { viewBox: "0 0 100 100", dots: cloud(50, 52, 50, { n: 1500, rim: 240, dust: 260, square: true, size: .9 }) };
/** In testo SVG, per i file del kit. */
export const svgDots = (d: Dot[]) => d.map(([x, y, r, o]) => `<circle cx="${x}" cy="${y}" r="${r}"${o < 1 ? ` opacity="${o}"` : ""}/>`).join("");
