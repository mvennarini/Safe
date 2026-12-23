// "Cifra": un file o un testo diventa un file age, e la chiave una voce del caveau. Prima si salva la voce, poi si
// consegna il file: al contrario un errore lascerebbe un file che nessuno puo' riaprire. Tutto qui sul dispositivo (cifra.ts, nel worker).
import { useEffect, useRef, useState } from "react";
import { APP } from "./app.ts";
import { isArmored, isSealed, newKey, newName, type Sealed, sealId, type Why } from "./cifra.ts";
import CifraUrl from "./cifra.worker.ts?worker&url";
import * as safe from "./engine.ts";
import { t } from "./i18n.ts";
import { openItem } from "./items.tsx";
import { getFilter, Where } from "./library.tsx";
import { scriptUrl } from "./trust.ts";
import type { Entry, Item } from "./types.ts";
import { Btn, CopyBtn, Field, Icon, Notice, toast, useAction, useSafe, View } from "./ui.tsx";
import { cleanName, emptyItem, saveBlob } from "./util.ts";

/** Il file cifrato e quello aperto stanno in memoria: oltre, un telefono chiude l'app a meta'. */
const MB = 1048576, MAX = APP?.platform === "android" ? 50 * MB : /iPhone|iPad/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1) ? 300 * MB : 1024 * MB, TEXT_MAX = MB;
const size = (n: number) => (n < 1024 ? `${n} B` : n < MB ? `${(n / 1024).toFixed(0)} KB` : `${(n / MB).toFixed(1)} MB`);
const WHY: Record<Why, string> = {
  chiave: t("Questa chiave non apre il file, oppure il file è stato modificato.", "This key does not open the file, or the file has been altered."),
  rovinato: t("Il file è rovinato o incompleto: Safe non ne consegna nemmeno una parte. Prova con un'altra copia.", "The file is damaged or incomplete: Safe will not hand over any part of it. Try another copy."),
  formato: t("Questo non è un file cifrato da Safe o da age.", "This is not a file encrypted by Safe or age."),
  pesante: t("Questo file chiede troppa memoria per essere aperto: Safe non lo prova.", "This file asks for too much memory to open: Safe will not try."),
  pubblica: t("Questo file è cifrato per una chiave pubblica age: si apre con il programma age e la sua chiave privata.", "This file is encrypted to an age public key: open it with the age program and its private key."),
  lettura: t("Il file non si legge, o è cambiato mentre lo cifravo. Riprova.", "The file cannot be read, or it changed while being encrypted. Try again."),
};
const why = (w: Why) => Object.assign(safe.fail(WHY[w] ?? WHY.lettura), { why: w });
/** Gli errori di sealId sono parole del modulo, non frasi. */
const idOf = (b: Blob) => sealId(b).catch((e) => { throw why(e?.why ?? "lettura"); });

/** Una voce chiede di riaprire il suo file: la pagina Cifra lo sa e lo dice. */
let asked: string | null = null;
export const openSealed = (id: string) => { asked = id; dispatchEvent(new Event("safe-cifra")); };

type Opened = { blob: Blob; name: string; text?: string };
type Step = { at: "start" } | { at: "name"; blob: Blob; file: string | null } | { at: "done"; id: string; out: Sealed; file: string; was: string | null } | { at: "key"; blob: Blob; name: string; tried: boolean } | { at: "open"; got: Opened };

export function Cipher({ go }: { go: (p: "items") => void }) {
  const s = useSafe(), [st, setSt] = useState<Step>({ at: "start" }), [text, setText] = useState(""), [over, setOver] = useState(false), [part, setPart] = useState<number | null>(null), { busy, error, setError, run } = useAction(), pick = useRef<HTMLInputElement>(null), job = useRef<Worker | null>(null);
  const [hint] = useState(() => { const x = asked ? s.items.get(asked)?.data : undefined; return x?.seal ? { title: x.title, file: x.seal.file, text: x.seal.kind === "text" } : null; });
  const from = useRef(asked);
  useEffect(() => { asked = null; return () => { job.current?.terminate(); job.current = null; }; }, []);

  /** Un lavoro per volta; se la pagina si chiude o Safe si blocca il worker si spegne e non resta niente. */
  const work = <T,>(m: object): Promise<T> => new Promise<T>((ok, no) => {
    const w = new Worker(scriptUrl(CifraUrl), { type: "module" }), end = () => { w.terminate(); if (job.current === w) job.current = null; setPart(null); }; job.current?.terminate(); job.current = w; setPart(0);
    w.onmessage = (e) => { if ("part" in e.data) return setPart(e.data.part); end(); if (e.data.why) no(why(e.data.why)); else ok(e.data.out); };
    w.onerror = () => { end(); no(why("lettura")); }; w.postMessage(m);
  });
  const reset = () => { setSt({ at: "start" }); setText(""); setError(""); };

  const take = (blob: Blob, name: string | null) => void run(async () => {
    let is = false; try { is = await isSealed(blob); } catch { throw why("lettura"); }
    // cifrato pesa un po' di piu': cio' che si e' chiuso qui si deve anche riaprire qui
    if (blob.size > (is ? MAX + MAX / 1000 + 65536 : MAX)) throw safe.fail(t(`Su questo dispositivo si arriva a ${size(MAX)}.`, `On this device the limit is ${size(MAX)}.`));
    if (!is && name === null && blob.size > TEXT_MAX) throw safe.fail(t("Il testo supera 1 MB: mettilo in un file e cifra quello.", "The text is over 1 MB: put it in a file and encrypt that."));
    if (!is) { setText(""); return setSt({ at: "name", blob, file: name }); }
    const id = await idOf(blob), label = name ?? "", now = safe.getState(), mine = new Set(now.vaults.filter((v) => v.kind === "personal").map((v) => v.id)), rank = (e: Entry) => (e.id === from.current ? 0 : mine.has(e.vault) ? 1 : 2);
    // in una cassaforte condivisa altri possono scrivere voci che dicono di aprire questo file: prima quella da cui si arriva, poi le proprie
    const all = [...now.items.values()].filter((e) => e.data.seal?.id === id).sort((a, b) => rank(a) - rank(b)), keys = all.filter((e, i) => all.findIndex((x) => x.data.seal!.key === e.data.seal!.key) === i).slice(0, 12);
    if (!keys.length) return setSt({ at: "key", blob, name: label, tried: false });
    try { await open(blob, label, keys.map((e) => e.data)); } catch (e) { if ((e as { why?: Why }).why !== "chiave") throw e; setSt({ at: "key", blob, name: label, tried: true }); }
  });
  /** Nome e tipo veri stanno nella voce; senza voce si toglie solo ".age" dal nome. */
  const open = async (blob: Blob, name: string, from: Item[], typed?: string) => {
    const r = await work<{ blob: Blob; used: number }>({ op: "unseal", blob, keys: typed ? [typed] : from.map((d) => d.seal!.key) }), info = typed ? undefined : from[r.used]?.seal;
    let txt: string | undefined;
    if ((info ? info.kind === "text" : !name) && r.blob.size <= TEXT_MAX * 4) try { txt = new TextDecoder("utf-8", { fatal: true }).decode(await r.blob.arrayBuffer()); } catch { /* non e' un testo: si salva come file */ }
    setText(""); setSt({ at: "open", got: { blob: r.blob, name: cleanName(info?.name || name.replace(/\.age$/i, "") || "file"), text: txt } });
  };
  const drop = (d: DataTransfer) => {
    if (busy) return;
    if (d.items[0]?.webkitGetAsEntry?.()?.isDirectory) return setError(t("Una cartella intera non si può cifrare: comprimila in uno zip e trascina quello.", "A whole folder cannot be encrypted: compress it into a zip and drop that."));
    if (d.files.length > 1) return setError(t("Un file per volta: per cifrarne tanti insieme mettili in uno zip.", "One file at a time: to encrypt many together, put them in a zip."));
    if (d.files[0]) take(d.files[0], d.files[0].name);
  };

  return <View title={t("Cifra", "Encrypt")} lead={t("Chiudi un file o un testo con una chiave casuale, che resta nel tuo caveau. Tutto avviene su questo dispositivo.", "Lock a file or some text with a random key, kept in your vault. Everything happens on this device.")}>
    <div className="narrow"><section className="card seal">
      {st.at === "start" ? <>
        {hint ? <Notice kind="info">{hint.text ? t(`Per aprire "${hint.title}" incolla qui sotto il blocco cifrato.`, `To open "${hint.title}" paste the encrypted block below.`) : t(`Per aprire "${hint.title}" trascina o scegli il file cifrato. Quando l'hai creato si chiamava ${hint.file}.`, `To open "${hint.title}" drop or choose the encrypted file. When you made it, it was called ${hint.file}.`)}</Notice> : null}
        <button type="button" className={`drop${over ? " is-over" : ""}`} disabled={busy} onClick={() => pick.current?.click()} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); drop(e.dataTransfer); }}><Icon name="seal" size={32} /><b>{matchMedia("(pointer: coarse)").matches ? t("Scegli un file", "Choose a file") : t("Trascina qui un file, o sceglilo", "Drop a file here, or choose one")}</b><span className="muted small">{t("Se è già cifrato, Safe trova la chiave e lo apre.", "If it is already encrypted, Safe finds the key and opens it.")}</span></button>
        <input ref={pick} type="file" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) take(f, f.name); }} />
        <form className="stack" onSubmit={(e) => { e.preventDefault(); if (text.trim()) take(new Blob([isArmored(text) ? text.trim() : text]), null); }}>
          <div className="field"><label htmlFor="seal-t">{t("Oppure un testo, o un blocco cifrato da aprire", "Or some text, or an encrypted block to open")}</label><textarea id="seal-t" rows={5} maxLength={TEXT_MAX * 3} className={isArmored(text) ? "mono" : ""} value={text} spellCheck={false} autoComplete="off" autoCorrect="off" autoCapitalize="off" onChange={(e) => setText(e.target.value)} /></div>
          <div className="row"><Btn kind="primary" type="submit" busy={busy} disabled={!text.trim()}>{isArmored(text) ? t("Apri", "Open") : t("Cifra il testo", "Encrypt the text")}</Btn></div>
        </form></> : null}
      {st.at === "name" ? <Name st={st} busy={busy} back={reset} seal={(title, vault, path) => void run(async () => {
        const key = newKey(), out = await work<Sealed>({ op: "seal", blob: st.blob, key, text: !st.file }), file = newName(), at = Date.now();
        const id = await safe.save(vault, null, { ...emptyItem("note"), title, folder: path || undefined, icon: "i:lock",
          // i campi si leggono anche nelle versioni di Safe che non conoscono ancora "seal"
          fields: [...(st.file ? [{ label: t("File originale", "Original file"), value: st.file, hidden: false }, { label: t("File cifrato", "Encrypted file"), value: file, hidden: false }] : []), { label: t("Chiave", "Key"), value: key, hidden: true }],
          seal: { id: out.id, key, kind: st.file ? "file" : "text", name: st.file ?? "", size: st.blob.size, file: st.file ? file : "", at } });
        // la voce e' scritta su questo dispositivo: solo adesso il file esce
        if (!safe.getState().items.has(id)) throw safe.fail(t("La chiave non è stata salvata, quindi non ti do il file cifrato. Riprova.", "The key was not saved, so the encrypted file is not handed over. Try again."));
        setSt({ at: "done", id, out, file, was: st.file });
        if (st.file && !(await saveBlob(file, out.blob))) setError(t("Non hai scelto dove salvare il file cifrato: usa \"Scarica di nuovo\".", "You did not choose where to save the encrypted file: use \"Download again\"."));
      })} /> : null}
      {st.at === "done" ? <Done st={st} again={reset} show={() => { openItem(st.id); go("items"); }} /> : null}
      {st.at === "key" ? <Key tried={st.tried} busy={busy} back={reset} open={(k) => void run(() => open(st.blob, st.name, [], k))} /> : null}
      {st.at === "open" ? <Result got={st.got} again={reset} /> : null}
      {part !== null ? <div className="seal__bar" role="progressbar" aria-label={t("Avanzamento", "Progress")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(part * 100)}><i style={{ transform: `scaleX(${Math.max(.02, part)})` }} /></div> : null}
      {error ? <Notice>{error}</Notice> : null}
    </section></div>
  </View>;
}

function Name({ st, busy, back, seal }: { st: Extract<Step, { at: "name" }>; busy: boolean; back: () => void; seal: (title: string, vault: string, path: string) => void }) {
  const [title, setTitle] = useState(st.file ?? ""), [at, setAt] = useState(() => { const w = safe.writable(), f = getFilter(), here = f.k === "vault" || f.k === "folder" ? w.find((v) => v.id === f.vault) : undefined; return here ? { vault: here.id, path: f.k === "folder" ? f.path : "" } : { vault: (w.find((v) => v.kind === "personal") ?? w[0])!.id, path: "" }; });
  return <form className="stack" onSubmit={(e) => { e.preventDefault(); if (title.trim()) seal(title.trim(), at.vault, at.path); }}>
    <div className="line"><Icon name={st.file ? "document" : "note"} size={20} /><div className="line__txt"><div className="line__v">{st.file ?? t("Testo", "Text")}</div><small>{size(st.blob.size)}</small></div></div>
    <Field label={t("Nome della voce con la chiave", "Name of the item holding the key")} value={title} autoFocus maxLength={200} autoComplete="off" onChange={(e) => setTitle(e.target.value)} />
    <Where vault={at.vault} path={at.path} done={(vault, path) => setAt({ vault, path })} title={t("Dove metto la chiave?", "Where should the key go?")} />
    <p className="muted small">{t("La chiave la crea Safe: 160 bit casuali, che nessuno può indovinare. Chi apre questa voce può aprire il file.", "Safe makes the key: 160 random bits nobody can guess. Whoever can open this item can open the file.")}</p>
    <div className="row"><Btn disabled={busy} onClick={back}>{t("Annulla", "Cancel")}</Btn><Btn kind="primary" icon="lock" type="submit" busy={busy} disabled={!title.trim()}>{t("Cifra e salva la chiave", "Encrypt and save the key")}</Btn></div>
  </form>;
}
function Done({ st, again, show }: { st: Extract<Step, { at: "done" }>; again: () => void; show: () => void }) {
  const wait = useSafe().items.get(st.id)?.pending;
  return <div className="stack">
    <Notice kind="ok">{st.was ? t(`Cifrato e riaperto per prova: tutto torna. Il file si chiama ${st.file}.`, `Encrypted, then opened again as a check: everything matches. The file is called ${st.file}.`) : t("Cifrato e riaperto per prova: tutto torna. Copia il blocco e mettilo dove vuoi.", "Encrypted, then opened again as a check: everything matches. Copy the block and put it wherever you like.")}</Notice>
    {st.out.text ? <div className="seal__txt"><pre className="mono keytext">{st.out.text}</pre><CopyBtn value={st.out.text} label={t("Copia il blocco", "Copy the block")} /></div> : null}
    <p className="muted small">{st.was ? t(`L'originale "${st.was}" è ancora dov'era, in chiaro: se non ti serve più, eliminalo tu.`, `The original "${st.was}" is still where it was, unencrypted: delete it yourself if you no longer need it.`) : t("Se il testo era scritto anche altrove, lì è ancora in chiaro.", "If the text was also written elsewhere, it is still readable there.")} {t("La chiave sta solo in questa voce: senza, il contenuto è perso per sempre.", "The key lives only in this item: without it, the content is lost for good.")}</p>
    {wait ? <Notice kind="info">{t("La voce non è ancora arrivata al server: per ora la chiave è solo su questo dispositivo.", "The item has not reached the server yet: for now the key is only on this device.")}</Notice> : null}
    <div className="row"><Btn onClick={again}>{t("Cifra altro", "Encrypt more")}</Btn><Btn onClick={show}>{t("Vai alla voce", "Go to the item")}</Btn>{st.was ? <Btn icon="down" onClick={() => void saveBlob(st.file, st.out.blob).catch((e) => toast(safe.message(e), "err"))}>{t("Scarica di nuovo", "Download again")}</Btn> : null}</div>
  </div>;
}
function Key({ tried, busy, back, open }: { tried: boolean; busy: boolean; back: () => void; open: (k: string) => void }) {
  const [k, setK] = useState("");
  return <form className="stack" onSubmit={(e) => { e.preventDefault(); if (k.trim()) open(k.trim()); }}>
    {tried ? <Notice>{t("Le voci che dicono di avere la chiave non aprono questo contenuto: è stato modificato, o la chiave è sbagliata. Se ne hai un'altra, scrivila qui.", "The items that claim to hold the key do not open this content: it has been altered, or the key is wrong. If you have another one, type it here.")}</Notice> : <Notice kind="info">{t("Nel tuo caveau non c'è la chiave di questo contenuto. Se te l'hanno data, scrivila qui.", "Your vault does not have the key to this content. If someone gave it to you, type it here.")}</Notice>}
    <Field label={t("Chiave", "Key")} type="password" value={k} autoFocus autoComplete="off" onChange={(e) => setK(e.target.value)} />
    <div className="row"><Btn disabled={busy} onClick={back}>{t("Annulla", "Cancel")}</Btn><Btn kind="primary" type="submit" busy={busy} disabled={!k.trim()}>{t("Apri", "Open")}</Btn></div>
  </form>;
}
function Result({ got, again }: { got: Opened; again: () => void }) {
  return <div className="stack">
    {got.text !== undefined ? <div className="seal__txt"><pre className="keytext">{got.text}</pre><CopyBtn value={got.text} secret /></div>
      : <div className="line"><Icon name="document" size={20} /><div className="line__txt"><div className="line__v">{got.name}</div><small>{size(got.blob.size)}</small></div></div>}
    <p className="muted small">{got.text !== undefined ? t("Resta solo sullo schermo: chiudendo la pagina sparisce.", "It is only on screen: leave the page and it is gone.") : t("Il file è intatto. Salvandolo ne crei una copia in chiaro: quello cifrato resta com'è.", "The file is intact. Saving it makes an unencrypted copy: the encrypted one stays as it is.")}</p>
    <div className="row"><Btn onClick={again}>{t("Chiudi", "Close")}</Btn>{got.text === undefined ? <Btn kind="primary" icon="down" onClick={() => void saveBlob(got.name, got.blob).catch((e) => toast(safe.message(e), "err"))}>{t("Salva il file", "Save the file")}</Btn> : null}</div>
  </div>;
}
