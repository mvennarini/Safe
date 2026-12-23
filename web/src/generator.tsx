// Generatore (21/12/2026, rifatto su richiesta di Michele: "piu' bello e personalizzabile, come Keeper, con la scelta
// dei simboli"). Tre tipi (caratteri, parole, PIN), modelli pronti, simboli da accendere uno per uno, minimi di numeri e
// simboli, caratteri esclusi; opzioni salvate nel browser. Le password generate restano in un elenco solo in memoria,
// legato alla sessione aperta: bloccando Safe spariscono.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ago, t } from "./i18n.ts";
import { newWith } from "./items.tsx";
import { Btn, CopyBtn, css, Icon, Seg, Toggle, useSafe, View } from "./ui.tsx";
import { COMMON_SYMBOLS, crackTime, generate, genPrefs, level, levelName, saveGenPrefs, SYMBOLS, type GenOptions } from "./util.ts";

type Made = { value: string; bits: number; at: number };
const history = new WeakMap<object, Made[]>(); // chiave: la sessione sbloccata (s.me); bloccando cambia e l'elenco si perde

const PRESETS: { k: string; l: string; o: Partial<GenOptions> }[] = [
  { k: "max", l: t("Massima", "Strongest"), o: { mode: "random", length: 32, lower: true, upper: true, digits: true, symbols: true, symbolSet: SYMBOLS, minDigits: 2, minSymbols: 2 } },
  { k: "safe", l: t("Compatibile", "Compatible"), o: { mode: "random", length: 20, lower: true, upper: true, digits: true, symbols: true, symbolSet: COMMON_SYMBOLS, minDigits: 1, minSymbols: 1 } },
  { k: "plain", l: t("Senza simboli", "No symbols"), o: { mode: "random", length: 20, lower: true, upper: true, digits: true, symbols: false } },
  { k: "words", l: t("Da ricordare", "Memorable"), o: { mode: "words", words: 5, sep: "-", caps: true, wordNum: true } },
  { k: "pin", l: "PIN", o: { mode: "pin", pin: 6 } },
];
const SEPS = [{ v: "-", l: "-" }, { v: ".", l: "." }, { v: "_", l: "_" }, { v: " ", l: t("spazio", "space") }, { v: "", l: t("niente", "none") }];

type Up = (p: Partial<GenOptions>) => void;
// i modelli pronti e le opzioni: le stesse nel Generatore e accanto alla password quando si crea o modifica una voce
export function Presets({ o, up }: { o: GenOptions; up: Up }) {
  const preset = PRESETS.find((p) => Object.entries(p.o).every(([k, v]) => o[k as keyof GenOptions] === v))?.k;
  return <div className="gen2__presets" role="group" aria-label={t("Modelli", "Presets")}>{PRESETS.map((p) => <button key={p.k} type="button" className={`chip${preset === p.k ? " is-on" : ""}`} aria-pressed={preset === p.k} onClick={() => up(p.o)}>{p.l}</button>)}</div>;
}

export function GenControls({ o, up }: { o: GenOptions; up: Up }) {
  const n = o.mode === "words" ? o.words : o.mode === "pin" ? o.pin : o.length, [min, max] = o.mode === "words" ? [3, 12] : o.mode === "pin" ? [4, 12] : [8, 64];
  const setN = (v: number) => up(o.mode === "words" ? { words: v } : o.mode === "pin" ? { pin: v } : { length: v });
  const kinds = [o.lower, o.upper, o.digits, o.symbols].filter(Boolean).length;
  return <>
        <Seg label={t("Tipo", "Type")} value={o.mode} set={(mode) => up({ mode })} options={[{ v: "random", l: t("Caratteri", "Characters") }, { v: "words", l: t("Parole", "Words") }, { v: "pin", l: "PIN" }]} />
        <label className="range"><span>{o.mode === "words" ? t("Parole", "Words") : o.mode === "pin" ? t("Cifre", "Digits") : t("Lunghezza", "Length")}<b>{n}</b></span><input type="range" min={min} max={max} value={n} style={css({ "--v": (n - min) / (max - min) })} onChange={(e) => setN(+e.target.value)} /></label>

        {o.mode === "random" ? <>
          <div className="gen2__sets" role="group" aria-label={t("Caratteri da usare", "Characters to use")}>
            {([["lower", "abc", t("Minuscole", "Lowercase")], ["upper", "ABC", t("Maiuscole", "Uppercase")], ["digits", "123", t("Numeri", "Numbers")], ["symbols", "#$&", t("Simboli", "Symbols")]] as const).map(([k, g, l]) => <button key={k} type="button" className={`gset${o[k] ? " is-on" : ""}`} aria-pressed={o[k]} disabled={o[k] && kinds === 1} onClick={() => up({ [k]: !o[k] })}><span className="gset__g">{g}</span><span>{l}</span></button>)}
          </div>
          {o.symbols ? <div className="gen2__sym">
            <div className="gen2__symhead"><span>{t("Simboli ammessi", "Allowed symbols")} <em>{o.symbolSet.length}</em></span><span className="gen2__quick"><button type="button" className="hlink" onClick={() => up({ symbolSet: SYMBOLS })}>{t("Tutti", "All")}</button><button type="button" className="hlink" onClick={() => up({ symbolSet: COMMON_SYMBOLS })}>{t("Solo i più comuni", "Common only")}</button></span></div>
            <div className="symgrid">{[...SYMBOLS].map((c) => { const on = o.symbolSet.includes(c); return <button key={c} type="button" className={`symk${on ? " is-on" : ""}`} aria-pressed={on} aria-label={c} onClick={() => { const next = on ? o.symbolSet.replace(c, "") : [...SYMBOLS].filter((x) => x === c || o.symbolSet.includes(x)).join(""); up(next ? { symbolSet: next } : { symbolSet: next, symbols: false }); }}>{c}</button>; })}</div>
          </div> : null}
          <div className="gen2__mins">
            {o.digits ? <Stepper label={t("Almeno quanti numeri", "At least this many numbers")} value={o.minDigits} max={Math.min(9, Math.floor(o.length / 3))} set={(minDigits) => up({ minDigits })} /> : null}
            {o.symbols ? <Stepper label={t("Almeno quanti simboli", "At least this many symbols")} value={o.minSymbols} max={Math.min(9, Math.floor(o.length / 3))} set={(minSymbols) => up({ minSymbols })} /> : null}
          </div>
          <div className="toggles"><Toggle label={t("Evita caratteri simili", "Avoid look-alikes")} hint="I l 1 O 0 o |" on={o.clear} set={(clear) => up({ clear })} />
            <label className="gen2__ex"><span><b>{t("Non usare mai", "Never use")}</b><small>{t("Caratteri che un sito rifiuta", "Characters a site rejects")}</small></span><input className="mono" value={o.exclude} maxLength={40} spellCheck={false} autoComplete="off" placeholder={t("es. \" ' \\", "e.g. \" ' \\")} onChange={(e) => up({ exclude: [...new Set(e.target.value)].join("") })} /></label></div>
        </> : o.mode === "words" ? <>
          <div className="gen2__row"><span className="gen2__lbl">{t("Fra le parole", "Between words")}</span><div className="gen2__seps">{SEPS.map((x) => <button key={x.l} type="button" className={`chip chip--mono${o.sep === x.v ? " is-on" : ""}`} aria-pressed={o.sep === x.v} onClick={() => up({ sep: x.v })}>{x.l}</button>)}</div></div>
          <div className="toggles"><Toggle label={t("Iniziale maiuscola", "Capitalise")} hint={t("Lampone-Vascello", "Harbor-Velvet")} on={o.caps} set={(caps) => up({ caps })} /><Toggle label={t("Aggiungi un numero", "Add a number")} hint={t("lampone-vascello7", "harbor-velvet7")} on={o.wordNum} set={(wordNum) => up({ wordNum })} /></div>
          <p className="muted small">{t("Parole italiane prese a caso da un elenco di migliaia: facili da scrivere a mano e da dettare.", "English words picked at random from the EFF list of 7,776: easy to type and to read out.")}</p>
        </> : <p className="muted small">{t("Solo cifre, per lucchetti, carte e telefoni. Per un sito usa i caratteri o le parole.", "Digits only, for locks, cards and phones. For a website use characters or words.")}</p>}
  </>;
}

export function Generator({ go }: { go: (p: "items") => void }) {
  const s = useSafe(), [o, setO] = useState<GenOptions>(genPrefs), [r, setR] = useState<Made>({ value: "", bits: 0, at: 0 }), [, bump] = useState(0);
  const made = history.get(s.me!) ?? [];
  const up = (p: Partial<GenOptions>) => setO((x) => { const n = { ...x, ...p }; saveGenPrefs(n); return n; });
  const again = useCallback(() => void generate(o).then((x) => { const m = { ...x, at: Date.now() }; setR(m); const l = history.get(s.me!) ?? []; history.set(s.me!, [m, ...l.filter((y) => y.value !== m.value)].slice(0, 20)); bump((n) => n + 1); }), [o]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(again, [again]);
  const lv = level(r.bits * 0.301);
  const save = () => { newWith({ password: r.value, passwordAt: Date.now() }); go("items"); };

  return <View title={t("Generatore", "Generator")} lead={t("Password casuali create qui, sul tuo dispositivo, con il generatore crittografico del browser.", "Random passwords made here, on your device, with the browser's cryptographic generator.")}>
    <div className="gen2">
      <section className="card gen2__main">
        <Presets o={o} up={up} />
        <Out value={r.value} />
        <div className={`gen2__meter l${lv}`} aria-hidden="true">{[0, 1, 2, 3, 4].map((i) => <i key={i} className={i <= lv ? "on" : ""} />)}</div>
        <div className="gen2__acts">
          <p className="gen2__info"><b>{levelName(lv)}</b><span>{Math.round(r.bits)} bit · {t("per indovinarla servirebbero", "it would take")} {crackTime(r.bits)}</span></p>
          <Btn icon="refresh" onClick={again}>{t("Un'altra", "Another")}</Btn>
          <CopyBtn value={r.value} secret label={t("Copia", "Copy")} />
          <Btn icon="plus" onClick={save}>{t("Salva in una voce", "Save as item")}</Btn>
        </div>
        <GenControls o={o} up={up} />
      </section>

      <section className="card gen2__hist" aria-labelledby="gh-h">
        <div className="hcard__head"><h2 id="gh-h">{t("Generate ora", "Just generated")}</h2>{made.length > 1 ? <button type="button" className="hlink" onClick={() => { history.set(s.me!, [made[0]]); bump((x) => x + 1); }}>{t("Svuota", "Clear")}</button> : null}</div>
        <p className="muted small">{t("Restano solo in memoria e spariscono quando blocchi Safe.", "Kept in memory only; they disappear when you lock Safe.")}</p>
        <ul className="ghist">{made.map((m, i) => <li key={m.at + m.value} style={css({ "--i": Math.min(i, 8) })} className={i === 0 ? "is-new" : ""}><span className="ghist__v mono"><Colored text={m.value} /></span><span className="ghist__t muted">{ago(m.at)}</span><CopyBtn value={m.value} secret small label={t("Copia", "Copy")} /></li>)}</ul>
      </section>
    </div>
  </View>;
}

/** Caratteri colorati per tipo: numeri, simboli, maiuscole. */
function Colored({ text }: { text: string }) { return <>{[...text].map((c, i) => <span key={i} className={/\d/.test(c) ? "c-d" : /[a-z]/i.test(c) ? (/[A-Z]/.test(c) ? "c-u" : undefined) : c === " " ? "c-s" : "c-y"}>{c}</span>)}</>; }

/** La password nuova si decifra da sinistra a destra, ogni carattere col suo colore. */
function Out({ value }: { value: string }) {
  const [v, setV] = useState(value), raf = useRef(0);
  useEffect(() => {
    const from = performance.now(), A = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789#%&*+=?", dur = Math.min(620, 240 + value.length * 10);
    const step = (now: number) => { const k = Math.min(1, (now - from) / dur), n = Math.floor(k * value.length); setV(value.slice(0, n) + Array.from(value.slice(n), (c) => (c === " " ? c : A[(Math.random() * A.length) | 0])).join("")); if (k < 1) raf.current = requestAnimationFrame(step); };
    raf.current = requestAnimationFrame(step); return () => cancelAnimationFrame(raf.current);
  }, [value]);
  const size = useMemo(() => (value.length > 40 ? "is-s" : value.length > 26 ? "is-m" : ""), [value.length]);
  return <div className={`gen2__out mono ${size}`} aria-live="polite" aria-label={value}><span aria-hidden="true"><Colored text={v} /></span></div>;
}

function Stepper({ label, value, max, set }: { label: string; value: number; max: number; set: (v: number) => void }) {
  const v = Math.min(value, Math.max(1, max));
  return <div className="stepper"><span>{label}</span><div><button type="button" aria-label={t("Meno", "Less")} disabled={v <= 1} onClick={() => set(v - 1)}><Icon name="minus" size={16} /></button><b>{v}</b><button type="button" aria-label={t("Più", "More")} disabled={v >= max} onClick={() => set(v + 1)}><Icon name="plus" size={16} /></button></div></div>;
}
