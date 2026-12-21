// Lingua dei messaggi del server. Le app passano SAFE_LANG (it o en) con la lingua del sistema;
// senza (Docker, server a mano) i messaggi escono in entrambe le lingue, inglese prima.
const l = process.env.SAFE_LANG;
export const say = (it: string, en: string, sep = " / ") => (l === "it" ? it : l === "en" ? en : `${en}${sep}${it}`);
