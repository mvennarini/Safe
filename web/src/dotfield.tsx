// Campi a puntini (21/12/2026, Michele: "come il campo email dell'accesso admin di Hippo"; la chiave intagliata non
// c'entrava con lo stile di Safe). Il riquadro e' una lavagna di puntini spenti, ogni carattere e' una matrice 5x8 di
// puntini che si accendono. La password nascosta non mostra le lettere ne' quante sono: ogni tasto fa nascere da 1 a 3
// celle di puntini a caso, cancellare ne spegne a caso; "Mostra" le decifra nelle lettere vere. L'input resta vero
// (gestori delle password, riempimento automatico): testo, cursore e selezione trasparenti, ridisegnati qui.
// Le matrici dei caratteri sono quelle di Hippo (components/admin-password.tsx).
import { useEffect, useMemo, useRef, useState } from "react";

const G: Record<string, string> = {
  a: "00000000000111000001011111000101111", b: "10000100001011011001100011000111110", c: "00000000000111010000100001000101110",
  d: "00001000010110110011100011000101111", e: "00000000000111010001111111000001110", f: "00110010010100011100010000100001000",
  g: "00000000000111110001100010111100001", h: "10000100001011011001100011000110001", i: "00100000000110000100001000010001110",
  j: "00010000000011000010000100001010010", k: "10000100001001010100110001010010010", l: "01100001000010000100001000010001110",
  m: "00000000001101010101101011000110001", n: "00000000001011011001100011000110001", o: "00000000000111010001100011000101110",
  p: "00000000001111010001100011111010000", q: "00000000000111110001100010111100001", r: "00000000001011011001100001000010000",
  s: "00000000000111110000011100000111110", t: "01000010001110001000010000100100110", u: "00000000001000110001100011001101101",
  v: "00000000001000110001100010101000100", w: "00000000001000110001101011010101010", x: "00000000001000101010001000101010001",
  y: "00000000001000110001100010111100001", z: "00000000001111100010001000100011111",
  "0": "01110100011001110101110011000101110", "1": "00100011000010000100001000010001110", "2": "01110100010000100010001000100011111",
  "3": "11110000010000101110000010000111110", "4": "00010001100101010010111110001000010", "5": "11111100001111000001000011000101110",
  "6": "00110010001000011110100011000101110", "7": "11111000010001000100010000100001000", "8": "01110100011000101110100011000101110",
  "9": "01110100011000101111000010001001100", "@": "01110100011011110101101111000001111", ".": "00000000000000000000000000110001100",
  "-": "00000000000000011111000000000000000", _: "00000000000000000000000000000011111", "+": "00000001000010011111001000010000000",
};
// maiuscole e simboli: la password mostrata deve dire esattamente cosa c'e' scritto
const G2: Record<string, string> = {
  "A": "01110100011000111111100011000110001", "B": "11110100011000111110100011000111110", "C": "01110100011000010000100001000101110",
  "D": "11100100101000110001100011001011100", "E": "11111100001000011110100001000011111", "F": "11111100001000011110100001000010000",
  "G": "01110100011000010111100011000101111", "H": "10001100011000111111100011000110001", "I": "01110001000010000100001000010001110",
  "J": "00111000100001000010000101001001100", "K": "10001100101010011000101001001010001", "L": "10000100001000010000100001000011111",
  "M": "10001110111010110101100011000110001", "N": "10001100011100110101100111000110001", "O": "01110100011000110001100011000101110",
  "P": "11110100011000111110100001000010000", "Q": "01110100011000110001101011001001101", "R": "11110100011000111110101001001010001",
  "S": "01111100001000001110000010000111110", "T": "11111001000010000100001000010000100", "U": "10001100011000110001100011000101110",
  "V": "10001100011000110001100010101000100", "W": "10001100011000110101101011010101010", "X": "10001100010101000100010101000110001",
  "Y": "10001100011000101010001000010000100", "Z": "11111000010001000100010001000011111", "!": "00100001000010000100001000000000100",
  "?": "01110100010000100010001000000000100", "#": "01010010101111101010111110101001010", "$": "00100011111010001110001011111000100",
  "%": "11000110010001000100010001001100011", "&": "01100100101010001000101011001001101", "*": "00000001001010101110101010010000000",
  "(": "00010001000100001000010000010000010", ")": "01000001000001000010000100010001000", "=": "00000000001111100000111110000000000",
  "/": "00000000010001000100010001000000000", "\\": "00000100000100000100000100000100000", ":": "00000011000110000000011000110000000",
  ";": "00000011000110000000011000010001000", ",": "00000000000000000000011000010001000", "'": "01100001000100000000000000000000000",
  "\"": "01010010100101000000000000000000000", "<": "00010001000100010000010000010000010", ">": "01000001000001000001000100010001000",
  "[": "01110010000100001000010000100001110", "]": "01110000100001000010000100001001110", "{": "00010001000010001000001000010000010",
  "}": "01000001000010000010001000010001000", "^": "00100010101000100000000000000000000", "~": "00000000000100010101000100000000000",
  "|": "00100001000010000100001000010000100", "`": "01000001000001000000000000000000000", " ": "00000000000000000000000000000000000",
};
// discendenti di g, j, p, q, y nell'ottava riga
const TAIL: Record<string, string> = { g: "01110", j: "01100", p: "10000", q: "00001", y: "01110" };
const P = 1.8, CW = 6 * P, PAD = 14;

function glyph(ch: string) {
  const g = G2[ch] ?? G[ch], bits = g ? g + (TAIL[ch] ?? "00000") : "1010101010101010101010101010101010101010";
  const out: [number, number][] = []; for (let k = 0; k < 40; k++) if (bits[k] === "1") out.push([k % 5, Math.floor(k / 5)]); return out;
}
const noise = (): [number, number][] => { const out: [number, number][] = []; for (let k = 0; k < 40; k++) if (Math.random() < .3) out.push([k % 5, Math.floor(k / 5)]); return out; };
const Cell = ({ dots, n, cls, delay = 0 }: { dots: [number, number][]; n: number; cls?: string; delay?: number }) => <g className={cls}>{dots.map(([c, r], k) => <circle key={k} cx={PAD + n * CW + c * P + P / 2} cy={r * P + P / 2} r={P * .38} style={{ ["--d" as string]: `${delay + ((k * 7) % 11) * 12}ms` }} />)}</g>;

function useWidth() {
  const ref = useRef<HTMLDivElement>(null), [w, setW] = useState(320);
  useEffect(() => { const el = ref.current!; const o = new ResizeObserver(() => setW(el.clientWidth)); o.observe(el); setW(el.clientWidth); return () => o.disconnect(); }, []);
  return [ref, w] as const;
}

/** Lettere a puntini sopra un input vero. `sel` e' la selezione del campo, `focus` se ha il fuoco. */
export function DotText({ value, sel, focus, reserve = 0 }: { value: string; sel: [number, number]; focus: boolean; reserve?: number }) {
  const [ref, w] = useWidth(), chars = [...value], fit = Math.max(1, Math.floor((w - PAD * 2 - reserve - CW) / CW));
  const caret = Math.min(sel[1], chars.length), from = Math.max(0, Math.min(chars.length - fit, caret - Math.floor(fit / 2)), caret - fit);
  const shown = chars.slice(from, from + fit), a = Math.max(sel[0], from) - from, b = Math.min(sel[1], from + shown.length) - from;
  return <div className="dt" ref={ref} aria-hidden="true"><svg width={w} height={10 * P} viewBox={`0 ${-P} ${w} ${10 * P}`}>
    {focus && b > a ? <rect className="dt__sel" x={PAD + a * CW - P * .8} y={-P * .6} width={(b - a) * CW} height={9.2 * P} rx={3} /> : null}
    {shown.map((ch, n) => <Cell key={from + n + ch} dots={glyph(ch)} n={n} cls="dt__ch" />)}
    {focus && sel[0] === sel[1] ? <g className="dt__caret">{[0, 1, 2, 3, 4, 5, 6].map((r) => <circle key={r} cx={PAD + (caret - from) * CW - P * .6} cy={r * P + P / 2} r={P * .36} />)}</g> : null}
  </svg></div>;
}

type C = { id: number; dots: [number, number][] };
let cid = 0;
/** Password: celle di puntini a caso finche' e' nascosta, lettere a puntini quando si mostra. */
export function DotSecret({ value, show, sel, focus }: { value: string; show: boolean; sel: [number, number]; focus: boolean }) {
  const [ref, w] = useWidth(), [cells, setCells] = useState<C[]>([]), len = useRef(value.length), fit = Math.max(1, Math.floor((w - PAD * 2 - 44 - CW) / CW));
  useEffect(() => {
    const n = value.length, before = len.current; len.current = n; if (n === before) return;
    if (!n) { setCells([]); return; }
    if (n > before) { const k = n - before > 1 ? 5 + Math.floor(Math.random() * 6) : 1 + Math.floor(Math.random() * 3);
      // piene: un tasto riscrive celle a caso invece di aggiungerne
      setCells((l) => { const out = [...l]; for (let i = 0; i < k; i++) { if (out.length < fit) out.push({ id: ++cid, dots: noise() }); else out[Math.floor(Math.random() * out.length)] = { id: ++cid, dots: noise() }; } return out; });
    } else setCells((l) => { const out = [...l]; for (let k = 1 + Math.floor(Math.random() * 2); k > 0 && out.length > 1; k--) out.splice(Math.floor(Math.random() * out.length), 1); return out; });
  }, [value, fit]);
  useEffect(() => { if (value.length && !cells.length) setCells(Array.from({ length: Math.min(fit, 4 + Math.floor(Math.random() * 6)) }, () => ({ id: ++cid, dots: noise() }))); }, [fit]); // eslint-disable-line react-hooks/exhaustive-deps
  if (show) return <div className="dt dt--plain" aria-hidden="true" ref={ref}><DotText value={value} sel={sel} focus={focus} reserve={44} /></div>;
  const last = cells.at(-1)?.id;
  return <div className="dt" ref={ref} aria-hidden="true"><svg width={w} height={10 * P} viewBox={`0 ${-P} ${w} ${10 * P}`}>
    {focus && sel[1] > sel[0] && cells.length ? <rect className="dt__sel" x={PAD - P * .8} y={-P * .6} width={cells.length * CW} height={9.2 * P} rx={3} /> : null}
    {cells.map((c, n) => <Cell key={c.id} dots={c.dots} n={n} cls={`dt__cell${c.id === last ? " is-new" : ""}`} />)}
    {focus ? <g className="dt__caret">{[0, 1, 2, 3, 4, 5, 6].map((r) => <circle key={r} cx={PAD + cells.length * CW - P * .6} cy={r * P + P / 2} r={P * .36} />)}</g> : null}
  </svg></div>;
}

/** Valore in sola lettura a puntini (scheda e anteprima, 21/12/2026: "stesso aspetto del login"). Va a capo come il testo;
 *  `hidden` mostra celle a caso fisse al posto della password, che si decifrano lettera per lettera quando si mostra. */
export function DotRead({ value, hidden = false, label }: { value: string; hidden?: boolean; label?: string }) {
  const veil = useMemo(() => Array.from({ length: 12 }, noise), []), chars = [...value];
  const cells = hidden ? veil.map((d, i) => ({ k: `v${i}`, dots: d, cls: "dt__cell" })) : chars.map((ch, i) => ({ k: `c${i}${ch}`, dots: glyph(ch), cls: `dt__ch${/\d/.test(ch) ? " c-d" : /[^\p{L}\d\s]/u.test(ch) ? " c-y" : ""}` }));
  return <span className="dr" role="img" aria-label={hidden ? (label ?? "nascosta") : value}>{cells.map((c, i) => <svg key={c.k} width=".62em" height="1.04em" viewBox={`0 0 ${CW} ${10 * P}`} aria-hidden="true"><g className={c.cls}>{c.dots.map(([x, y], k) => <circle key={k} cx={x * P + P / 2} cy={y * P + P / 2} r={P * .38} style={{ ["--d" as string]: `${i * 18 + ((k * 7) % 11) * 10}ms` }} />)}</g></svg>)}</span>;
}
