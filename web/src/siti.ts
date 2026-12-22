// Quando una voce vale per una pagina. Lo usano l'estensione per i browser e l'elenco per il riempimento delle app.
// Conta chi possiede il dominio: ladro.duckdns.org e mio.duckdns.org sono di persone diverse anche se finiscono uguale. Lo dice
// la Public Suffix List (dentro tldts), con anche i domini privati come duckdns.org, github.io, wordpress.com.
import { parse } from "tldts";

/** h: il nome senza "www."; r: il dominio di un solo proprietario, null se non c'e' (indirizzi IP, "nas", "duckdns.org" stesso);
 *  p: si puo' riempire anche su una pagina http, che chi controlla la rete puo' leggere e cambiare. */
export interface Luogo { h: string; r: string | null; p: boolean }

/** L'indirizzo scritto in una voce, o quello di una pagina. Null se non e' un indirizzo web. */
export function luogo(u?: string): Luogo | null {
  const s = (u ?? "").trim(); if (!s) return null;
  // "nas:8080" e' un nome con la porta, non uno schema
  const scheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(s);
  let x: URL; try { x = new URL(scheme ? s : `https://${s}`); } catch { return null; }
  if ((x.protocol !== "https:" && x.protocol !== "http:") || !x.hostname) return null;
  const host = x.hostname.toLowerCase().replace(/\.$/, ""), d = parse(host, { allowPrivateDomains: true });
  // in casa (IP, nas.lan, localhost) l'https spesso non c'e': senza schema si accetta anche http. Per i siti pubblici no
  const home = !!d.isIp || (!d.isIcann && !d.isPrivate);
  return { h: host.replace(/^www\./, ""), r: d.isIp ? null : d.domain ?? null, p: x.protocol === "http:" || (!scheme && home) };
}
const under = (a: string, b: string) => a === b || a.endsWith(`.${b}`);
/** Lo stesso sito: uguale, o un sottodominio dell'altro, ma sempre dello stesso proprietario. */
export const stessoSito = (a: Luogo | null, b: Luogo | null) => !!a && !!b && (a.h === b.h || (!!a.r && a.r === b.r && (under(a.h, b.h) || under(b.h, a.h))));
/** La voce salvata vale per la pagina `page`? Una voce https non si propone su una pagina http. */
export const vale = (saved: string | undefined, page: string | undefined) => {
  const a = luogo(saved), b = luogo(page);
  return stessoSito(a, b) && (a!.p || !/^http:/i.test((page ?? "").trim()));
};
