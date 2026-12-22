// I testi degli avvisi sull'account, in italiano e in inglese. Senza React: li usa anche il motore dell'estensione.
import type { Notice as N } from "./engine.ts";
import { t } from "./i18n.ts";
import type { IconName } from "./ui.tsx";

/** Quelli da guardare subito: qualcuno ha provato a entrare, o e' entrato in un modo insolito. */
export const WARN = new Set(["accesso_fallito", "codice_errato", "kit_usato", "chiavi_cambiate", "password_reimpostata", "sospensione"]);

export function noticeText(n: N): { title: string; body: string; icon: IconName } {
  const dev = n.device || t("un dispositivo", "a device"), where = `${n.device ? `${n.device} · ` : ""}IP ${n.ip}`;
  switch (n.kind) {
    case "accesso": return { title: t("Nuovo accesso al tuo account", "New sign-in to your account"), body: t(`${dev}, IP ${n.ip}${n.detail === "passkey" ? ", con una passkey" : ""}.`, `${dev}, IP ${n.ip}${n.detail === "passkey" ? ", with a passkey" : ""}.`), icon: "device" };
    case "kit_usato": return { title: t("Accesso con il kit di recupero", "Signed in with the recovery kit"), body: t(`${where}. Se non sei stato tu, cambia subito la password.`, `${where}. If it was not you, change your password now.`), icon: "warn" };
    case "accesso_fallito": return { title: t("Tentativo di accesso non riuscito", "Failed sign-in attempt"), body: t(`Password sbagliata, da IP ${n.ip}.`, `Wrong password, from IP ${n.ip}.`), icon: "warn" };
    case "codice_errato": return { title: t("Password giusta, codice sbagliato", "Right password, wrong code"), body: t(`Da IP ${n.ip}. Se non eri tu, qualcuno conosce la tua password: cambiala.`, `From IP ${n.ip}. If it was not you, someone knows your password: change it.`), icon: "warn" };
    case "password_cambiata": return { title: t("Password principale cambiata", "Master password changed"), body: where, icon: "key" };
    case "2fa_cambiata": return { title: t("Verifica in due passaggi spostata", "Two-step verification moved"), body: where, icon: "shield" };
    case "codici_nuovi": return { title: t("Nuovi codici di riserva", "New backup codes"), body: where, icon: "shield" };
    case "chiavi_cambiate": return { title: t("Tutte le chiavi dell'account cambiate", "All account keys changed"), body: where, icon: "key" };
    case "kit_nuovo": return { title: t("Nuovo kit di recupero", "New recovery kit"), body: where, icon: "shield" };
    case "passkey_aggiunta": return { title: t("Passkey aggiunta", "Passkey added"), body: where, icon: "finger" };
    case "passkey_tolta": return { title: t("Passkey tolta", "Passkey removed"), body: where, icon: "finger" };
    case "dispositivo_revocato": return { title: t("Un dispositivo è stato scollegato", "A device was signed out"), body: where, icon: "device" };
    case "password_reimpostata": return { title: t("La tua password è stata reimpostata", "Your password was reset"), body: t("Da un amministratore.", "By an administrator."), icon: "warn" };
    case "sospensione": return { title: t("Account sospeso", "Account suspended"), body: t("Da un amministratore.", "By an administrator."), icon: "warn" };
    case "riattivazione": return { title: t("Account riattivato", "Account reactivated"), body: t("Da un amministratore.", "By an administrator."), icon: "shield" };
    case "ruolo": return { title: t("Il tuo ruolo è cambiato", "Your role changed"), body: n.detail === "admin" ? t("Ora sei amministratore.", "You are now an administrator.") : t("Ora sei un utente normale.", "You are now a regular user."), icon: "shield" };
    default: return { title: n.kind, body: where, icon: "shield" };
  }
}
