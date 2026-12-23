import { Pace, touch } from "./ritmo.ts";
// Il caveau della home (21/12/2026). E' la porta dell'accesso (door.ts: stessi anelli, tacche, denti e serratura),
// ma i suoi puntini sono le voci, come le note sul cervello di Hippo: ogni voce accende un puntino degli anelli col colore
// della sua cartella, le cartelle occupano spicchi, le password deboli pulsano d'ambra e le ripetute di rosa.
// Entrando gli anelli girano e si allineano con le tacche in alto, come allo sblocco; poi oscillano appena, cosi' gli
// spicchi restano interi. Il puntatore accende la voce piu' vicina e ne dice il nome (onHover), il clic la apre (onPick);
// una cartella si puo' accendere da sola (setFocus).
const VS = `#version 300 es
precision highp float;
layout(location=0) in vec4 a; // anello, angolo, raggio, voce (indice) o -1
layout(location=1) in vec4 b; // r, g, b, stato (0 bene, 1 debole, 2 ripetuta)
layout(location=2) in vec3 c; // grandezza, caso, gruppo
uniform float T, R[6], S, D, F, Hi; uniform vec2 V;
out vec4 C; out float H;
void main() {
  int i = int(a.x); float an = a.y + R[i], k = c.y, item = a.w;
  float r = a.z * (1. + .01 * sin(T * .7));
  vec2 p = vec2(cos(an), sin(an)) * r;
  float sweep = pow(max(0., cos(an - T * .5 + a.x * .8)), 14.);
  float al, size = c.x; vec3 col = vec3(.79, .80, .82); H = 0.;
  if (item < 0.) { al = (.2 + .3 * k + sweep * .45) * (i == 0 ? 2.2 : 1.); col = mix(col, vec3(1.), sweep * .6); }
  else {
    // la voce si accende dopo l'allineamento, spicchio dopo spicchio
    float on = smoothstep(0., .5, T - 1.5 - c.z * .07 - k * .35);
    col = mix(col, b.rgb, on); size = mix(size, 5.4 + k * 1.8, on); al = mix(.4, .92, on) + sweep * .3;
    if (b.a > .5) { float pl = .5 + .5 * sin(T * 3. + k * 20.); col = mix(col, b.a > 1.5 ? vec3(.92, .55, .66) : vec3(.88, .76, .5), .8 * on); size *= 1. + pl * .35 * on; }
    if (F >= 0. && abs(c.z - F) > .5) { al *= .2; size *= .8; }
    if (F >= 0. && abs(c.z - F) < .5) { size *= 1.25; al = 1.; }
    if (abs(item - Hi) < .5) { size *= 2.1; al = 1.; H = 1.; }
  }
  vec2 q = p * S; q.x /= V.x / V.y;
  gl_Position = vec4(q, 0., 1.);
  gl_PointSize = size * D;
  C = vec4(col, al);
}`;
const FS = `#version 300 es
precision highp float; in vec4 C; in float H; out vec4 o;
void main() { float d = length(gl_PointCoord - .5); float core = smoothstep(.5, .26, d), halo = exp(-d * d * 22.) * .35 * H; float m = (core + halo) * C.a; o = vec4(mix(C.rgb, vec3(1.), H * .45) * m, m); }`;

export type CavPoint = { id: string; group: number; color: [number, number, number]; state: 0 | 1 | 2 };
const TAU = Math.PI * 2, RINGS = 6, GAP = [0, .34, .2, .16, .13, .1], RADIUS = [.13, .34, .52, .7, .88, 1.06], TOP = Math.PI / 2;

/** Il caveau a schermo in questo momento: la porta che si richiude al blocco parte da li'. */
export let liveCav: Caveau | null = null;
export class Caveau {
  private gl: WebGL2RenderingContext | null; private el: HTMLCanvasElement; private cw = 1; private ch = 1; private ro: ResizeObserver; private raf = 0; private last = 0; private t = 0; private u: Record<string, WebGLUniformLocation | null> = {};
  private n = 0; private items: { id: string; ring: number; an: number; r: number }[] = []; private hover = -1; private focus = -1; private seen = true; private io: IntersectionObserver;
  private rot = [0, 1.9, -2.4, .9, -1.2, 2.7]; private still = 1;
  onHover: ((id: string | null, x: number, y: number) => void) | null = null; onPick: ((id: string, x: number, y: number) => void) | null = null;
  constructor(el: HTMLCanvasElement, points: CavPoint[], groups: number) {
    liveCav = this; this.el = el; this.cw = el.clientWidth || 1; this.ch = el.clientHeight || 1;
    // misure solo quando cambiano: leggerle a ogni fotogramma forza il ricalcolo della pagina
    this.ro = new ResizeObserver(() => { this.cw = el.clientWidth || 1; this.ch = el.clientHeight || 1; this.size(); this.start(); /* ridimensionare svuota il disegno: se era fermo si rifa' */ }); this.ro.observe(el);
    const gl = (this.gl = el.getContext("webgl2", { alpha: true, antialias: false, premultipliedAlpha: true, powerPreference: "low-power" }));
    this.io = new IntersectionObserver(([e]) => { this.seen = e.isIntersecting; if (this.seen) this.start(); else this.stop(); }); this.io.observe(el);
    if (!gl) return;
    const sh = (t: number, s: string) => { const x = gl.createShader(t)!; gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(x)); return x; };
    const p = gl.createProgram()!; gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(p); gl.useProgram(p);
    for (const k of ["T", "R", "S", "D", "F", "Hi", "V"]) this.u[k] = gl.getUniformLocation(p, k);

    // i puntini delle corone, come nella porta (denti a parte)
    const dots: { ring: number; an: number; r: number; s: number }[] = [];
    for (let i = 1; i < RINGS; i++) {
      const rows = i === RINGS - 1 ? 7 : 5;
      for (let k = 0; k < rows; k++) { const r = RADIUS[i] + (k / (rows - 1) - .5) * .115, n = Math.round(r * 260); for (let j = 0; j < n; j++) { const an = (j / n) * TAU + k * .004, off = Math.abs(Math.atan2(Math.sin(an - TOP), Math.cos(an - TOP))); if (off < GAP[i]) continue; dots.push({ ring: i, an, r, s: k === 0 || k === rows - 1 ? 2.5 : 1.8 }); } }
    }
    // spicchi: ogni cartella un tratto d'angolo proporzionale alle sue voci, dalla tacca in senso orario
    const count = Array.from({ length: groups }, (_, g) => points.filter((x) => x.group === g).length), total = Math.max(1, points.length), SEP = groups > 1 ? .05 : 0;
    const free = TAU - .5 - SEP * groups, raw = count.map((c) => Math.max(.12, (c / total) * free)), sum = raw.reduce((x, y) => x + y, 0) || 1;
    const start: number[] = [], span: number[] = []; let a0 = TOP - .25;
    for (let g = 0; g < groups; g++) { const sp = (raw[g] / sum) * free; start.push(a0 - sp); span.push(sp); a0 -= sp + SEP; }
    const norm = (x: number) => ((x % TAU) + TAU) % TAU, inSpan = (an: number, g: number) => norm(an - start[g]) <= span[g];
    const hash = (x: number) => { const s = Math.sin(x * 12.9898) * 43758.5453; return s - Math.floor(s); };
    const owner = new Map<number, number>(), taken = new Set<number>();
    for (let g = 0; g < groups; g++) {
      const mine = points.map((pt, i) => [pt, i] as const).filter(([pt]) => pt.group === g);
      let cand = dots.map((d, k) => k).filter((k) => !taken.has(k) && inSpan(dots[k].an, g)).sort((x, y) => hash(x) - hash(y));
      if (cand.length < mine.length) { const have = new Set(cand); cand = [...cand, ...dots.map((_, k) => k).filter((k) => !taken.has(k) && !have.has(k))]; }
      mine.forEach(([, i], j) => { const k = cand[j]; if (k === undefined) return; taken.add(k); owner.set(k, i); });
    }

    const d: number[] = [], R = Math.random, add = (ring: number, an: number, r: number, item: number, col: number[], st: number, s: number, g: number) => d.push(ring, an, r, item, col[0], col[1], col[2], st, s, R(), g);
    const silver = [.79, .8, .82];
    dots.forEach((dt, k) => {
      const i = owner.get(k);
      if (i === undefined) add(dt.ring, dt.an, dt.r, -1, silver, 0, dt.s, -1);
      else { const pt = points[i]; this.items[i] = { id: pt.id, ring: dt.ring, an: dt.an, r: dt.r }; add(dt.ring, dt.an, dt.r, i, pt.color.map((c) => c / 255), pt.state, dt.s, pt.group); }
    });
    for (let i = 1; i < RINGS; i++) for (let j = 1; j < 24; j++) for (let k = 0; k < 4; k++) add(i, TOP + (j / 24) * TAU, RADIUS[i] - .075 - k * .011, -1, silver, 0, 2, -1); // denti
    // mozzo: la serratura del logo, polvere attorno e bordo acceso
    const hole = (x: number, y: number) => { const c = Math.hypot(x, y - .045) - .062, w = .026 + (.045 - y) * .16, k = Math.max(y - .045, -.125 - y, Math.abs(x) - w); return Math.min(c, k); };
    for (let j = 0; j < 1500; j++) { const r = Math.sqrt(j / 1500) * .225, an = j * 2.39996, x = Math.cos(an) * r, y = Math.sin(an) * r; if (hole(x, y) > .022) add(0, Math.atan2(y, x), Math.hypot(x, y), -1, silver, 0, 1.7, -1); }
    for (let j = 0, m = 0; m < 420 && j < 60000; j++) { const x = (R() - .5) * .3, y = (R() - .5) * .4, h = hole(x, y); if (h > .002 && h < .018) { add(0, Math.atan2(y, x), Math.hypot(x, y), -1, [1, 1, 1], 0, 2.5, -1); d[d.length - 2] = 1; m++; } }

    this.n = d.length / 11; gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(d), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 44, 0); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 44, 16); gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 44, 32);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    el.addEventListener("pointermove", this.move); el.addEventListener("pointerleave", this.leave); el.addEventListener("click", this.click); document.addEventListener("visibilitychange", this.vis);
  }
  /** Accende una cartella (indice del gruppo) o le spegne tutte (-1). */
  setFocus(g: number) { this.focus = g; this.start(); }
  private scale() { const w = this.cw, h = this.ch; return Math.min(.86, (.86 * w) / Math.max(1, h)) / 1.1; }
  private screen(it: { ring: number; an: number; r: number }) { const w = this.cw, h = this.ch, s = this.scale(), an = it.an + this.rot[it.ring]; return [((Math.cos(an) * it.r * s) / (w / h) + 1) / 2 * w, (1 - Math.sin(an) * it.r * s) / 2 * h]; }
  private move = (e: PointerEvent) => {
    const b = this.el.getBoundingClientRect(), mx = e.clientX - b.left, my = e.clientY - b.top; let best = -1, bd = 18 * 18;
    this.items.forEach((it, i) => { if (!it) return; const [x, y] = this.screen(it), dd = (x - mx) ** 2 + (y - my) ** 2; if (dd < bd) { bd = dd; best = i; } });
    if (best !== this.hover) { this.hover = best; this.el.style.cursor = best >= 0 ? "pointer" : ""; }
    if (best >= 0) { const [x, y] = this.screen(this.items[best]); this.onHover?.(this.items[best].id, x, y); } else this.onHover?.(null, 0, 0);
    this.start();
  };
  private leave = () => { this.hover = -1; this.onHover?.(null, 0, 0); };
  private click = () => { if (this.hover >= 0) { const [x, y] = this.screen(this.items[this.hover]); this.onPick?.(this.items[this.hover].id, x, y); } };
  private vis = () => { if (document.hidden) this.stop(); else if (this.seen) this.start(); };
  private size() { const d = Pace.ratio(), w = Math.round(this.cw * d), h = Math.round(this.ch * d); if (w && h && (this.el.width !== w || this.el.height !== h)) { this.el.width = w; this.el.height = h; } }
  start() { if (!this.raf && this.gl && this.seen && !document.hidden) { this.last = performance.now(); this.raf = requestAnimationFrame(this.frame); } }
  stop() { cancelAnimationFrame(this.raf); this.raf = 0; }
  /** Centro in px dello schermo, px per unita' di raggio, rotazione delle corone; null se non si vede. */
  pose() { const r = this.el.getBoundingClientRect(); if (!r.height || r.bottom < 0 || r.top > innerHeight) return null; return { x: r.left + r.width / 2, y: r.top + r.height / 2, px: this.scale() * r.height / 2, rot: [...this.rot] }; }
  destroy() { if (liveCav === this) liveCav = null; this.stop(); this.ro.disconnect(); this.io.disconnect(); this.el.removeEventListener("pointermove", this.move); this.el.removeEventListener("pointerleave", this.leave); this.el.removeEventListener("click", this.click); document.removeEventListener("visibilitychange", this.vis); }
  private pace = new Pace();
  private frame = (now: number) => {
    // a riposo gli anelli oscillano appena: al tocco basta meta' dei fotogrammi, e un telefono che non ce la fa si ferma del tutto
    const calm = this.t > 5 && this.hover < 0 && this.focus < 0; if (this.pace.skip(calm)) { this.raf = requestAnimationFrame(this.frame); return; }
    const gap = now - this.last, dt = Math.max(0, Math.min(.1, gap / 1000)), gl = this.gl!; this.last = now; this.pace.seen(calm && touch() ? gap / 2 : gap); this.t += dt; this.size();
    // gli anelli girano, poi uno dopo l'altro dal centro si fermano con la tacca in alto; poi oscillano appena (fermi se guardi)
    this.still += ((this.hover >= 0 || this.focus >= 0 ? 0 : 1) - this.still) * (1 - Math.exp(-3 * dt));
    for (let i = 1; i < RINGS; i++) {
      const go = this.t > .35 + (i - 1) * .12, goal = Math.sin(this.t * .18 + i * 1.7) * .035 * this.still;
      if (go) this.rot[i] += (goal - this.rot[i]) * (1 - Math.exp(-4.5 * dt)); else this.rot[i] += (i % 2 ? 1 : -1) * dt * 2.2;
    }
    const u = this.u, w = this.el.width, h = this.el.height; gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform1f(u.T, this.t); gl.uniform1fv(u.R, new Float32Array(this.rot)); gl.uniform1f(u.S, this.scale()); gl.uniform1f(u.D, h / 640); gl.uniform1f(u.F, this.focus); gl.uniform1f(u.Hi, this.hover); gl.uniform2f(u.V, w, h);
    gl.drawArrays(gl.POINTS, 0, this.n); this.raf = calm && Pace.tired ? 0 : requestAnimationFrame(this.frame);
  };
}
