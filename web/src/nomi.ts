// Nomi di siti e cartelle: funzioni pure, usate anche dove l'app non c'e' (importazione, prove).
export function host(u?: string) { if (!u) return ""; try { return new URL(/^[a-z]+:\/\//i.test(u) ? u : `https://${u}`).hostname.replace(/^www\./, ""); } catch { return u; } }
/** Percorso di cartella pulito: pezzi senza spazi ai lati, niente pezzi vuoti. */
export const cleanPath = (p: string) => p.split("/").map((x) => x.trim()).filter(Boolean).join("/").slice(0, 300);
