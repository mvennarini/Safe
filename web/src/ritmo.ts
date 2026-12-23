// Quanto disegnare: i disegni 3D (porta e caveau) si adattano al dispositivo. Se i fotogrammi arrivano in ritardo si scende di
// risoluzione, un passo per volta; se non basta, chi disegna puo' fermarsi quando non succede niente (`tired`).
// sotto 1 i puntini si sgranano: all'ultimo passo non si scende piu', ma chi puo' si ferma a riposo
const STEPS = [1.5, 1, 1], SLOW = 26, TRY = 24;
export const touch = () => matchMedia("(max-width: 860px), (pointer: coarse)").matches;
// il passo trovato vale per tutta la sessione: la porta lo trova, il caveau parte gia' da li'
let step = 0;
export class Pace {
  private n = 0; private sum = 0; private odd = false;
  /** Pixel del disegno per punto dello schermo. */
  static ratio(max = 2) { const d = devicePixelRatio || 1; return Math.min(d, touch() ? STEPS[step] : step ? STEPS[step] : max); }
  static get tired() { return step === STEPS.length - 1; }
  /** Il tempo passato dall'ultimo fotogramma, in ms. Vero se la risoluzione e' appena scesa. */
  seen(ms: number) {
    if (ms <= 0 || ms > 250) return false; // la scheda era nascosta o la pagina occupata in altro: non dice niente
    this.sum += ms; if (++this.n < TRY) return false;
    const slow = this.sum / this.n > SLOW; this.n = this.sum = 0; if (!slow || step === STEPS.length - 1) return false; step++; return true;
  }
  /** A riposo, al tocco, basta un fotogramma ogni due. */
  skip(calm: boolean) { this.odd = calm && touch() && !this.odd; return this.odd; }
  /** Solo per le prove. */
  static reset(k = 0) { step = k; }
}
