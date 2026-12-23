// Nomi di siti e cartelle: funzioni pure, usate anche dove l'app non c'e' (importazione, prove).
export function host(u?: string) { if (!u) return ""; try { return new URL(/^[a-z]+:\/\//i.test(u) ? u : `https://${u}`).hostname.replace(/^www\./, ""); } catch { return u; } }
/** Percorso di cartella pulito: pezzi senza spazi ai lati, niente pezzi vuoti. */
export const cleanPath = (p: string) => p.split("/").map((x) => x.trim()).filter(Boolean).join("/").slice(0, 300);
/** Il nome di un file puo' averlo scritto un'altra persona: via le barre, i caratteri invisibili e quelli che girano il testo ("fdp.exe" letto al contrario). */
export const cleanName = (s: string) => { const n = s.replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, "").replace(/[/\\:*?"<>|]/g, "_").replace(/^\s+|[.\s]+$/g, ""); if (n.length <= 180) return n || "file"; const dot = n.lastIndexOf("."), ext = dot > 0 && n.length - dot <= 12 ? n.slice(dot) : ""; return n.slice(0, 180 - ext.length) + ext; };
