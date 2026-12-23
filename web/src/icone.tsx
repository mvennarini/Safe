// Icone e siti di molte voci insieme (22/12/2026, Michele: "le icone giuste su tutte le password, e i link dove non ci sono").
// Si lavora qui, sul dispositivo: al server arriva solo il nome del sito di cui serve l'icona, come per una voce sola.
import { useMemo, useRef, useState } from "react";
import * as safe from "./engine.ts";
import { t } from "./i18n.ts";
import { CHOICES } from "./library.tsx";
import { luogo } from "./siti.ts";
import { resizeIcon } from "./tools.ts";
import { Btn, Dialog, Notice, Tile, toast, useAction, useSafe } from "./ui.tsx";
import { host, safeLink } from "./util.ts";
import type { Entry, Item } from "./types.ts";

/** Solo servizi che non si possono confondere: un sito sbagliato proporrebbe la password nel posto sbagliato. */
const KNOWN: Record<string, string> = Object.fromEntries("adobe.com airbnb.com aliexpress.com amazon.it apple.com aruba.it atlassian.com autodesk.com bitbucket.org booking.com canva.com cloudflare.com contabo.com coursera.org decathlon.it deepl.com digitalocean.com discord.com docker.com dropbox.com duckdns.org ebay.it elevenlabs.io epicgames.com facebook.com figma.com fineco.it flickr.com freepik.com github.com gitlab.com glovoapp.com godaddy.com google.com grafana.com hetzner.com hubspot.com iliad.it immobiliare.it instagram.com iubenda.com jetbrains.com kaggle.com linkedin.com mailchimp.com mediaworld.it microsoft.com netflix.com namecheap.com npmjs.com nvidia.com openai.com oracle.com ovhcloud.com patreon.com paypal.com pinterest.com postman.com reddit.com revolut.com ring.com roblox.com satispay.com sentry.io shopify.com signal.org skype.com slack.com sonarcloud.io spotify.com stackoverflow.com steampowered.com stripe.com subito.it supabase.com telegram.org tiktok.com trello.com trenitalia.com twilio.com twingate.com twitch.tv udemy.com unsplash.com vercel.com vimeo.com vinted.it vodafone.it wetransfer.com whatsapp.com wordpress.com zalando.it zoom.us".split(" ").map((d) => [d === "steampowered.com" ? "steam" : d === "glovoapp.com" ? "glovo" : d === "ovhcloud.com" ? "ovh" : d.split(".")[0], d]));
/** Il sito che si capisce dal nome della voce: il nome e' gia' un dominio, oppure e' solo quello di un servizio noto. */
export function guessSite(title: string): string {
  const s = title.trim().toLowerCase();
  if (/^(https?:\/\/)?([a-z0-9-]+\.)+[a-z]{2,}(\/\S*)?$/.test(s)) return host(s);
  return KNOWN[s.replace(/[^a-z0-9]/g, "")] ?? "";
}
/** Dove cercare l'icona: il sito, poi il dominio del suo proprietario (mai quello di chi da' nomi a tutti, come duckdns.org). */
export function iconSites(url: string): string[] {
  const l = luogo(url), h = host(url); if (!l) return [];
  return [...new Set([h, ...(l.r ? [l.r, `www.${l.r}`] : [])])];
}
const siteOf = (d: Item) => d.urls?.find((u) => host(u)) ?? (d.extra?.endpoint || d.extra?.host);
/** Da dove prenderla: un sito, il link di un'immagine, o il nome di un'icona di Safe. */
const own = (x: string) => (CHOICES as string[]).includes(x.trim().toLowerCase()) ? `i:${x.trim().toLowerCase()}` : "";
const direct = (x: string) => /^https?:\/\/[^/]+\/.+\.(png|jpe?g|webp|gif|ico)(\?|$)/i.test(x);
const usable = (x?: string) => !!x?.trim() && (!!own(x) || (!!luogo(x) && x.includes(".")));
const image = async (from: string) => { if (own(from)) return own(from); if (direct(from)) return resizeIcon(await safe.fetchIcon(from)); let last: unknown; for (const h of iconSites(from)) { try { return await resizeIcon(await safe.fetchIcon(`https://${h}/`)); } catch (e) { last = e; if ((e as { status?: number }).status === 429) break; } } throw last ?? new Error("sito"); };

export function SitesDialog({ list, close }: { list: Entry[]; close: () => void }) {
  const s = useSafe(), { busy, error, run } = useAction(), alive = useRef(true), [redo, setRedo] = useState(false), [step, setStep] = useState<{ n: number; of: number } | null>(null), [ran, setRan] = useState(false);
  const es = list.map((e) => s.items.get(e.id)).filter((e): e is Entry => !!e), sited = es.filter((e) => siteOf(e.data)), todo = sited.filter((e) => redo || !e.data.icon), left = es.filter((e) => e.data.type === "login" && (redo || !e.data.icon));
  const bare = useMemo(() => list.filter((e) => e.data.type === "login" && !siteOf(e.data)), []); // si decide aprendo: le righe non spariscono mentre si scrive
  const [urls, setUrls] = useState<Record<string, string>>(() => Object.fromEntries(bare.map((e) => [e.id, guessSite(e.data.title)]))), [from, setFrom] = useState<Record<string, string>>({});
  const quit = () => { alive.current = false; close(); };
  const put = async (id: string, f: (d: Item) => Item) => { const e = safe.getState().items.get(id); if (e) await safe.saveMany([{ e, data: f(e.data) }]); };
  /** Una richiesta per sito, quattro alla volta; si salva man mano, cosi' un'interruzione non butta via il lavoro. */
  const fetchAll = async (jobs: { id: string; site: string }[]) => {
    const by = new Map<string, string[]>(); for (const j of jobs) { const h = own(j.site) || direct(j.site) ? j.site : host(j.site); by.set(h, [...(by.get(h) ?? []), j.id]); }
    const q = [...by], bad: string[] = []; let n = 0, stop: unknown, line = Promise.resolve(); setStep({ n, of: jobs.length });
    await Promise.all([0, 1, 2, 3].map(async () => { for (let x; (x = q.shift()) && alive.current && !stop;) {
      const [h, ids] = x; let icon = "";
      try { icon = await image(h); } catch (e) { if ((e as { status?: number }).status === 429) stop = e; bad.push(...ids); }
      if (icon) { line = line.then(async () => { for (const id of ids) await put(id, (d) => ({ ...d, icon })); }); await line; }
      n += ids.length; if (alive.current) setStep({ n, of: jobs.length });
    } }));
    if (alive.current) { setStep(null); setRan(true); }
    if (stop) throw stop;
    const ok = jobs.length - bad.length; if (alive.current && ok) toast(ok === 1 ? t("1 icona messa", "1 icon set") : t(`${ok} icone messe`, `${ok} icons set`), "ok");
  };
  const good = bare.filter((e) => urls[e.id]?.trim() && host(urls[e.id].trim()).includes(".") && safeLink(urls[e.id].trim()) && !siteOf(s.items.get(e.id)?.data ?? e.data));
  const saveLinks = async () => { const jobs = good.map((e) => ({ id: e.id, site: urls[e.id].trim() })); for (const j of jobs) await put(j.id, (d) => ({ ...d, urls: [/^https?:\/\//i.test(j.site) ? j.site : `https://${j.site}`] })); toast(jobs.length === 1 ? t("1 sito aggiunto", "1 website added") : t(`${jobs.length} siti aggiunti`, `${jobs.length} websites added`), "ok"); await fetchAll(jobs.filter((j) => !s.items.get(j.id)?.data.icon)); };
  const row = (e: Entry, input: React.ReactNode) => <li key={e.id} className="line" data-id={e.id}><Tile e={s.items.get(e.id) ?? e} /><div className="line__txt"><div className="line__v">{e.data.title}</div><small>{e.data.username || "\u00a0"}</small></div>{input}</li>;
  return <Dialog wide title={t("Icone e siti", "Icons and websites")} close={quit}>
    <p className="muted small">{t("Il tuo server chiede l'icona a ogni sito, una volta sola, e la salva cifrata nella voce. Dei tuoi dati non parte altro.", "Your server asks each website for its icon, once, and saves it encrypted in the item. None of your other data is sent.")}</p>
    <div className="row"><Btn kind="primary" icon="globe" busy={busy} disabled={!todo.length} onClick={() => void run(() => fetchAll(todo.map((e) => ({ id: e.id, site: siteOf(e.data)! }))))}>{step ? t(`${step.n} di ${step.of}`, `${step.n} of ${step.of}`) : !todo.length ? t("Nessuna icona da mettere", "No icons to set") : todo.length === 1 ? t("Metti 1 icona", "Set 1 icon") : t(`Metti ${todo.length} icone`, `Set ${todo.length} icons`)}</Btn>
      {es.some((e) => e.data.icon) ? <label className="check"><input type="checkbox" checked={redo} disabled={busy} onChange={(ev) => setRedo(ev.target.checked)} /><span>{t("Rifai anche quelle che ci sono già", "Redo existing ones too")}</span></label> : null}</div>
    {error ? <Notice>{error}</Notice> : null}
    {left.length && (ran || redo || !todo.length) ? <section className="stack sites" data-part="mancanti"><h3>{redo ? t("Icona da un altro posto", "Icon from elsewhere") : t("Senza icona", "No icon")} <span className="n">{left.length}</span></h3><p className="muted small">{t("Scrivi un altro sito da cui prenderla, il link di un'immagine, o una di quelle di Safe (server, database, key...). Il sito della voce non cambia.", "Type another website to take it from, an image link, or one of Safe's own (server, database, key...). The item's website does not change.")}</p>
      <datalist id="icone-di-safe">{CHOICES.map((c) => <option key={c} value={c} />)}</datalist>
      <ul className="lines">{left.map((e) => row(e, <input className="sites__in" list="icone-di-safe" value={from[e.id] ?? ""} placeholder={siteOf(e.data) && luogo(siteOf(e.data)) ? host(siteOf(e.data)) : t("sito o icona", "website or icon")} aria-label={t(`Icona di ${e.data.title} da`, `Icon for ${e.data.title} from`)} autoComplete="off" spellCheck={false} onChange={(ev) => setFrom({ ...from, [e.id]: ev.target.value })} />))}</ul>
      <div className="dlg__acts"><Btn busy={busy} disabled={!left.some((e) => usable(from[e.id]))} onClick={() => void run(() => fetchAll(left.filter((e) => usable(from[e.id])).map((e) => ({ id: e.id, site: from[e.id].trim() }))))}>{t("Metti queste icone", "Set these icons")}</Btn></div></section> : null}
    {bare.length ? <section className="stack sites" data-part="siti"><h3>{t("Senza sito", "No website")} <span className="n">{bare.length}</span></h3><p className="muted small">{t("Controlla prima di salvare: Safe propone la password su quel sito e sui suoi sottodomini. Lascia vuoto dove non serve.", "Check before saving: Safe offers the password on that website and its subdomains. Leave blank where not needed.")}</p>
      <ul className="lines">{bare.map((e) => row(e, <input className="sites__in" value={urls[e.id] ?? ""} placeholder={t("sito", "website")} aria-label={t(`Sito di ${e.data.title}`, `Website for ${e.data.title}`)} inputMode="url" autoComplete="off" spellCheck={false} onChange={(ev) => setUrls({ ...urls, [e.id]: ev.target.value })} />))}</ul>
      <div className="dlg__acts"><Btn busy={busy} disabled={!good.length} onClick={() => void run(saveLinks)}>{good.length === 1 ? t("Salva 1 sito", "Save 1 website") : t(`Salva ${good.length} siti`, `Save ${good.length} websites`)}</Btn></div></section> : null}
  </Dialog>;
}
