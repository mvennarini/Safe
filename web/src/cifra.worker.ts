// La cifratura dei file lavora qui, fuori dalla pagina, che resta fluida. Chiudendo la pagina o bloccando Safe il worker si spegne.
import { seal, SealError, unseal } from "./cifra.ts";
self.onmessage = async (e: MessageEvent) => {
  const m = e.data; let last = 0;
  const step = (part: number) => { const now = Date.now(); if (now - last > 80) { last = now; self.postMessage({ part }); } };
  try { self.postMessage({ out: m.op === "seal" ? await seal(m.blob, m.key, m.text, step) : await unseal(m.blob, m.keys, step) }); }
  catch (x) { self.postMessage({ why: x instanceof SealError ? x.why : "lettura" }); }
};
