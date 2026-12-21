// Decrittazione (21/12/2026, richiesta di Michele: "qualcosa in stile decriptazione informatica" al posto della luce).
// Il testo di un elemento diventa simboli cifrati che cambiano di continuo e poi si fissano, lettera per lettera, sul
// testo vero (decrypt); oppure fa il contrario (encrypt). Tocca solo i nodi di testo e li rimette com'erano: se nel
// frattempo React cambia un nodo, quel nodo non lo tocca piu'.
const GLYPHS = "ABCDEFHKLMNPRSTVXYZ0123456789#%&*+<>/=?$@";
const glyph = () => GLYPHS[(Math.random() * GLYPHS.length) | 0];

const running = new WeakMap<HTMLElement, () => void>(); // un effetto alla volta per elemento, se no il secondo prende per vero il testo cifrato
type Opts = { delay?: number; dur?: number; encrypt?: boolean; skip?: string };
/** Avvia l'effetto su `root`; restituisce la funzione che lo ferma e rimette il testo vero. */
export function cipher(root: HTMLElement, { delay = 0, dur = 560, encrypt = false, skip }: Opts = {}): () => void {
  running.get(root)?.();
  const nodes: { n: Text; orig: string; last: string; at: number[]; live: boolean }[] = [];
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (skip && n.parentElement?.closest(skip)) || !n.textContent?.trim() ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
  let total = 0;
  for (let n = walk.nextNode() as Text | null; n; n = walk.nextNode() as Text | null) { nodes.push({ n, orig: n.data, last: n.data, at: [], live: true }); total += n.data.length; }
  if (!total) return () => {};
  // quando ogni carattere cambia stato: da sinistra a destra per decifrare, da destra a sinistra per cifrare
  let c = 0;
  for (const x of nodes) for (let i = 0; i < x.orig.length; i++, c++) { const pos = encrypt ? (total - c) / total : c / total; x.at.push(delay + pos * dur * .62 + Math.random() * dur * .38); }
  const t0 = performance.now(); let raf = 0, tick = -1;
  const paint = (now: number) => {
    const t = now - t0, step = Math.floor(t / 42); // i simboli cambiano a scatti, non a ogni fotogramma
    if (step === tick && t < delay + dur) { raf = requestAnimationFrame(paint); return; }
    tick = step; let busy = false;
    for (const x of nodes) {
      if (!x.live) continue;
      if (!x.n.isConnected || x.n.data !== x.last) { x.live = false; continue; } // React l'ha cambiato: suo
      let s = "";
      for (let i = 0; i < x.orig.length; i++) { const ch = x.orig[i], ready = t >= x.at[i]; if (ch === " " || ch === "\u00a0") { s += ch; continue; } const plain = encrypt ? !ready : ready; s += plain ? ch : glyph(); if (!ready) busy = true; }
      if (s !== x.n.data) { x.n.data = s; x.last = s; }
    }
    if (busy || encrypt && t < delay + dur) raf = requestAnimationFrame(paint); else if (!encrypt) restore();
  };
  const restore = () => { cancelAnimationFrame(raf); for (const x of nodes) { if (x.live && x.n.data === x.last && x.n.data !== x.orig) x.n.data = x.orig; x.live = false; } if (running.get(root) === restore) running.delete(root); };
  running.set(root, restore);
  paint(t0);
  return restore;
}
