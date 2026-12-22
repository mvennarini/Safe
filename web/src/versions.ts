// Confronto tra numeri di versione, senza niente del browser: lo usano update.ts e le prove.
export function newer(a: string, b: string): boolean {
  const x = a.split(".").map(Number), y = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
}
/** La piu' recente tra quelle dopo la mia. Conta come "di sicurezza" se lo e' anche solo una di quelle saltate. */
export function pick(list: { v: string; security: boolean }[], mine: string): { v: string; security: boolean } | null {
  const after = list.filter((r) => newer(r.v, mine)); if (!after.length) return null;
  return { v: after.reduce((m, r) => (newer(r.v, m) ? r.v : m), mine), security: after.some((r) => r.security) };
}
