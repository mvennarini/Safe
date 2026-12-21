// Unico punto in cui un indirizzo diventa codice eseguibile (Trusted Types): solo file di questa stessa app.
const check = (u: string) => { const x = new URL(u, location.href); if (x.origin !== location.origin) throw new TypeError("script"); return x.href; };
const tt = (globalThis as any).trustedTypes;
const policy = tt ? tt.createPolicy("safe", { createScriptURL: check }) : { createScriptURL: check };
export const scriptUrl = (u: string): string => policy.createScriptURL(u);
