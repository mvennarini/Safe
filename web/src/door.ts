import { Pace } from "./ritmo.ts";
// La porta di Safe: cinque anelli di punti con una tacca ciascuno attorno alla serratura del logo. Da chiusa le tacche sono sparse; quando la
// chiave e' giusta gli anelli girano finche' si allineano, poi la porta si apre e ci si passa attraverso.
const VS = `#version 300 es
precision highp float;
layout(location=0) in vec4 a; // anello, angolo, raggio, profondita'
layout(location=1) in vec2 b; // grandezza, caso
uniform float T, O, B, E, R[6]; uniform vec2 V, C; uniform float S, D;
out float A; out float W;
void main() {
  int i = int(a.x); float an = a.y + R[i], k = b.y;
  float o = O * O * (3. - 2. * O);
  float breathe = 1. + .012 * sin(T * .7);
  float r = a.z * breathe;
  // sempre piatta. Aprendosi si entra nella serratura: tutto si ingrandisce attorno al buco, che resta fermo e riempie lo schermo
  float zoom = exp(o * o * 6.2); vec2 kc = vec2(0., .045);
  vec3 p = vec3(kc + (vec2(cos(an), sin(an)) * r - kc) * zoom, 0.);
  p.x += E * sin(T * 60.) * .035;
  float z = 3.4 - p.z; float f = 2.1 / max(z, .05);
  vec2 q = p.xy * f * S; q.x /= V.x / V.y;
  gl_Position = vec4(q + C, 0., z > .06 ? 1. : 0.);
  gl_PointSize = b.x * 1.22 * D * f * (1. + o * 2.6) * (.85 + S * .2);
  float sweep = pow(max(0., cos(an - T * .5 + a.x * .8)), 14.);
  W = sweep * .8 + B * .5 * pow(max(0., sin(an * 2. - T * 7. + a.x)), 6.);
  A = (.42 + .5 * k + W * .6) * (.55 + .45 * smoothstep(-.4, .5, a.w + .2)) * (1. - smoothstep(.6, 1., O));
}`;
const FS = `#version 300 es
precision highp float; in float A; in float W; uniform float E; out vec4 c;
void main() { float d = length(gl_PointCoord - .5); float m = smoothstep(.5, .28, d) * A; vec3 k = mix(vec3(.79, .80, .82), vec3(1.), min(1., W)); k = mix(k, vec3(.91, .63, .58), E); c = vec4(k * m, m); }`;

export type Mood = "idle" | "busy" | "open" | "error";
const RINGS = 6, GAP = [0, .34, .2, .16, .13, .1], RADIUS = [.13, .34, .52, .7, .88, 1.06], TOP = Math.PI / 2;

export class Door {
  private gl: WebGL2RenderingContext | null; private n = 0; private raf = 0; private last = 0; private t = 0;
  private rot = [0, 1.9, -2.4, .9, -1.2, 2.7]; private vel = [0, .1, -.07, .055, -.045, .035]; private open = 1; private busy = 0; private err = 0; private settle = 0;
  private center = [0, 0]; private centerTo = [0, 0]; private scale = 1; private scaleTo = 1; private u: Record<string, WebGLUniformLocation | null> = {}; private el: HTMLCanvasElement; private box = { left: 0, top: 0, width: 1, height: 1 }; private ro: ResizeObserver | null = null;
  mood: Mood = "idle";
  /** Si risolve al primo fotogramma disegnato. */
  ready: Promise<void>; private shown: () => void = () => {};
  /** Durante l'apertura, a ogni fotogramma: centro della serratura in px dello schermo, px per unita' (gia' con lo zoom), avanzamento 0-1. */
  onKey: ((x: number, y: number, s: number, o: number) => void) | null = null;
  constructor(el: HTMLCanvasElement) {
    this.ready = new Promise((r) => { this.shown = r; }); this.el = el; const gl = (this.gl = el.getContext("webgl2", { alpha: true, antialias: false, premultipliedAlpha: true, powerPreference: "low-power" }));
    if (!gl) { this.shown(); return; }
    const sh = (t: number, s: string) => { const x = gl.createShader(t)!; gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(x)); return x; };
    const p = gl.createProgram()!; gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) console.error(gl.getProgramInfoLog(p)); gl.useProgram(p);
    for (const k of ["T", "O", "B", "E", "R", "V", "C", "S", "D"]) this.u[k] = gl.getUniformLocation(p, k);
    const d: number[] = [], add = (i: number, an: number, r: number, z: number, s: number) => d.push(i, an, r, z, s, Math.random());
    for (let i = 1; i < RINGS; i++) { // corone: file fitte di punti, con la tacca in alto
      const rows = i === RINGS - 1 ? 7 : 5;
      for (let k = 0; k < rows; k++) { const r = RADIUS[i] + (k / (rows - 1) - .5) * .115, n = Math.round(r * 260); for (let j = 0; j < n; j++) { const an = (j / n) * Math.PI * 2 + k * .004, off = Math.abs(Math.atan2(Math.sin(an - TOP), Math.cos(an - TOP))); if (off < GAP[i]) continue; add(i, an, r, (i - 3) * -.06 + (k === 0 || k === rows - 1 ? .03 : 0), k === 0 || k === rows - 1 ? 2.5 : 1.8); } }
      for (let j = 0; j < 24; j++) for (let k = 0; k < 4; k++) { const an = TOP + (j / 24) * Math.PI * 2; if (j) add(i, an, RADIUS[i] - .075 - k * .011, (i - 3) * -.06 + .05, 2); } // denti
    }
    // Mozzo: la serratura del logo. Polvere fitta attorno, bordo luminoso, buco vuoto.
    const hole = (x: number, y: number) => { const c = Math.hypot(x, y - .045) - .062, w = .026 + (.045 - y) * .16, k = Math.max(y - .045, -.125 - y, Math.abs(x) - w); return Math.min(c, k); };
    const put = (x: number, y: number, z: number, s: number, lit: boolean) => { add(0, Math.atan2(y, x), Math.hypot(x, y), z, s); d[d.length - 1] = lit ? 1 : Math.random() * .45; };
    for (let j = 0; j < 1500; j++) { const r = Math.sqrt(j / 1500) * .225, an = j * 2.39996, x = Math.cos(an) * r, y = Math.sin(an) * r; if (hole(x, y) > .022) put(x, y, .1 * (1 - r / .225) + .03, 1.7, false); }
    for (let j = 0, n = 0; n < 420 && j < 60000; j++) { const x = (Math.random() - .5) * .3, y = (Math.random() - .5) * .4, h = hole(x, y); if (h > .002 && h < .018) { put(x, y, .15, 2.5, true); n++; } }
    this.n = d.length / 6; gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(d), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 24, 0); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 24, 16);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    // misure lette solo quando cambiano, mai a ogni fotogramma (leggerle costringe il browser a ricalcolare la pagina)
    this.ro = new ResizeObserver(() => this.size()); this.ro.observe(el); addEventListener("resize", this.size); addEventListener("scroll", this.size, { passive: true }); this.size();
  }
  private size = () => { const b = this.el.getBoundingClientRect(); this.box = { left: b.left, top: b.top, width: b.width || 1, height: b.height || 1 };
    // sui telefoni 1,5 pixel per punto bastano (i punti sono morbidi), e se arrancano si scende ancora (ritmo.ts)
    const d = Pace.ratio(), w = Math.round(b.width * d), h = Math.round(b.height * d); if (w && h && (this.el.width !== w || this.el.height !== h)) { this.el.width = w; this.el.height = h; } };
  /** Dove sta la porta nello schermo (coordinate da -1 a 1) e quanto e' grande. */
  place(x: number, y: number, s: number, now = false) { this.centerTo = [x, y]; this.scaleTo = s; if (now) { this.center = [x, y]; this.scale = s; } }
  /** Mette subito la porta su un punto dello schermo (px), con px per unita' di raggio, le corone girate come rot e l'apertura o. */
  pose(x: number, y: number, px: number, rot?: number[], o = 0) { this.size(); const r = this.box, f = 2.1 / 3.4; this.place(2 * (x - r.left) / r.width - 1, 1 - 2 * (y - r.top) / r.height, px / (f * r.height / 2), true); if (rot) this.rot = [...rot]; this.open = o; }
  set(m: Mood) { if (m === this.mood) return; this.mood = m; this.settle = 0; if (m === "error") { this.err = 1; this.mood = "idle"; } }
  start() { if (!this.raf && this.gl) { this.last = performance.now(); this.raf = requestAnimationFrame(this.frame); } }
  stop() { cancelAnimationFrame(this.raf); this.raf = 0; }
  destroy() { this.stop(); this.ro?.disconnect(); removeEventListener("resize", this.size); removeEventListener("scroll", this.size); }
  private pace = new Pace();
  private frame = (now: number) => {
    const gap = now - this.last, dt = Math.min(.1, gap / 1000), gl = this.gl!; this.last = now; if (this.pace.seen(gap)) this.size(); this.t += dt;
    const ease = (k: number) => 1 - Math.exp(-k * dt);
    if (this.mood === "open") this.settle += dt;
    this.busy += ((this.mood === "busy" ? 1 : 0) - this.busy) * ease(5); this.err *= Math.exp(-3.2 * dt);
    for (let i = 1; i < RINGS; i++) {
      if (this.mood === "open") { // dal centro verso fuori ogni tacca va in alto
        const go = this.settle > (i - 1) * .07; const goal = Math.round(this.rot[i] / (Math.PI * 2)) * Math.PI * 2;
        if (go) this.rot[i] += (goal - this.rot[i]) * ease(11); else this.rot[i] += this.vel[i] * dt * 14;
      } else this.rot[i] += this.vel[i] * dt * (1 + this.busy * (22 + 14 * Math.sin(this.t * 2.1 + i * 2)));
    }
    // aprendosi segue un tempo fisso, non un inseguimento: cosi' porta e app restano agganciate
    if (this.mood === "open") this.open = Math.min(1, Math.max(0, (this.settle - .46) / 1.2)); else this.open += (0 - this.open) * ease(2.6);
    for (const k of [0, 1]) { this.center[k] += (this.centerTo[k] - this.center[k]) * ease(4); } this.scale += (this.scaleTo - this.scale) * ease(4);
    const u = this.u; gl.viewport(0, 0, this.el.width, this.el.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform1f(u.T, this.t); gl.uniform1f(u.O, this.open); gl.uniform1f(u.B, this.busy); gl.uniform1f(u.E, this.err); gl.uniform1fv(u.R, new Float32Array(this.rot)); gl.uniform2f(u.V, this.el.width, this.el.height);
    gl.uniform2f(u.C, this.center[0], this.center[1]); gl.uniform1f(u.S, this.scale); gl.uniform1f(u.D, this.el.height / 620);
    gl.drawArrays(gl.POINTS, 0, this.n); this.shown();
    if (this.mood === "open" && this.onKey) { // stessi conti dello shader, per il punto fermo della serratura
      const r = this.box, O = this.open, o = O * O * (3 - 2 * O), f = 2.1 / 3.4, unit = f * this.scale * r.height / 2;
      this.onKey(r.left + (this.center[0] + 1) / 2 * r.width, r.top + (1 - this.center[1] - .045 * f * this.scale) / 2 * r.height, unit * Math.exp(o * o * 6.2), O);
    }
    this.raf = requestAnimationFrame(this.frame);
  };
}
