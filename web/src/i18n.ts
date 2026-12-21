// Italiano e inglese scritti insieme, uno accanto all'altro: nessun testo resta senza traduzione.
export type Lang = "it" | "en";
const saved = localStorage.getItem("lingua");
// la scelta fatta nelle impostazioni; senza scelta, la lingua del sistema: italiano per chi lo usa, inglese per tutti gli altri
export const lang: Lang = saved === "en" || saved === "it" ? saved : /^it\b/i.test(navigator.language) ? "it" : "en";
document.documentElement.lang = lang;
export const t = (it: string, en: string) => (lang === "it" ? it : en);
export function setLang(l: Lang) { localStorage.setItem("lingua", l); location.reload(); }
const locale = lang === "it" ? "it-IT" : "en-GB";
export const date = (ms: number) => new Date(ms).toLocaleDateString(locale, { day: "numeric", month: "long", year: "numeric" });
export const dateTime = (ms: number) => new Date(ms).toLocaleString(locale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
export function ago(ms: number) {
  const s = (ms - Date.now()) / 1000, f = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  for (const [u, n] of [["year", 31536000], ["month", 2592000], ["day", 86400], ["hour", 3600], ["minute", 60]] as const) if (Math.abs(s) >= n) return f.format(Math.round(s / n), u);
  return t("adesso", "just now");
}
