// Nelle app, appena si entra: Safe propone lo sblocco con il volto o l'impronta e il riempimento automatico, un passo alla volta.
// Stanno anche nelle impostazioni, ma chi non sa che ci sono non li cerca. "Non ora" vale per sempre su questo dispositivo.
import { useEffect, useState } from "react";
import { APP, BIO, BIO_WITH, DEVICE, native } from "./app.ts";
import { APPLE, AUTOFILL, autofillState, openAutofillSettings, refreshAutofill } from "./autofill.ts";
import * as safe from "./engine.ts";
import { t } from "./i18n.ts";
import { Btn, Dialog, toast, useAction, useSafe } from "./ui.tsx";

type Step = "volto" | "riempi";
const said = (k: Step) => { try { return localStorage.getItem(`${k}-no`) === "1"; } catch { return false; } };
const no = (k: Step) => { try { localStorage.setItem(`${k}-no`, "1"); } catch { /* si richiede la prossima volta */ } };

/** Il primo passo ancora da proporre, o niente. */
async function next(me: string): Promise<Step | null> {
  if (APP?.touchId && !said("volto") && !(await native<boolean>("touchid-stato", { user: me }))) return "volto";
  if (AUTOFILL && !said("riempi")) { const a = await autofillState(); if (a.supported && !a.enabled) return "riempi"; }
  return null;
}

export function Comodo({ ready }: { ready: boolean }) {
  const s = useSafe(), me = s.me!.id, [step, setStep] = useState<Step | null>(null), { busy, error, run } = useAction();
  const look = () => next(me).then(setStep).catch(() => setStep(null));
  // si aspetta che la porta sia aperta, e non si copre un'altra finestra: in quel caso se ne riparla al prossimo sblocco
  useEffect(() => { if (!ready || !APP) return; let on = true; void next(me).then((n) => { if (on && !document.querySelector("dialog[open]")) setStep(n); }).catch(() => {}); return () => { on = false; }; }, [ready, me]);
  // acceso dalle impostazioni del sistema mentre la finestra era aperta: tornando qui non serve piu'
  useEffect(() => { if (step !== "riempi") return; const v = () => { if (!document.hidden) void autofillState().then((a) => { if (a.enabled) setStep(null); }).catch(() => {}); }; document.addEventListener("visibilitychange", v); return () => document.removeEventListener("visibilitychange", v); }, [step]);
  if (!step) return null;
  const skip = () => { no(step); void look(); }, face = step === "volto";
  const go = () => void run(async () => {
    if (face) { await safe.setTouchId(true); toast(t(`Sblocco con ${BIO} attivo`, `Unlock with ${BIO} on`)); return look(); }
    await openAutofillSettings();
    if ((await autofillState()).enabled) { await refreshAutofill(); toast(t("Riempimento automatico attivo", "AutoFill on")); }
    setStep(null);
  });
  return <Dialog key={step} title={face ? t(`Vuoi aprire Safe ${BIO_WITH[0]}?`, `Open Safe ${BIO_WITH[1]}?`) : t("Vuoi usare Safe nelle app e nei siti?", "Use Safe in apps and websites?")} close={skip}>
    <p>{face ? t("Entri senza scrivere ogni volta la password principale, che resta valida e serve se cambiano i dati registrati.", "You get in without typing your master password every time. It still works, and you need it if the enrolled data changes.")
      : t(`Quando un'app o un sito chiede di accedere, Safe propone ${APPLE ? "password e passkey" : "le password"} lì sul posto: confermi ${BIO_WITH[0]}, senza aprire Safe.`, `When an app or website asks you to sign in, Safe offers your passwords${APPLE ? " and passkeys" : ""} right there: you confirm ${BIO_WITH[1]}, without opening Safe.`)}</p>
    <p className="muted small">{t(`Vale per questo ${DEVICE}. Puoi cambiare idea nelle impostazioni.`, `This is for this ${DEVICE}. You can change your mind in the settings.`)}</p>
    {error ? <p className="danger" role="alert">{error}</p> : null}
    <div className="dlg__acts"><Btn disabled={busy} onClick={skip}>{t("Non ora", "Not now")}</Btn><Btn kind="primary" busy={busy} onClick={go}>{t("Attiva", "Turn on")}</Btn></div>
  </Dialog>;
}
