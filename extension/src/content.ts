// Nelle pagine dei siti: un piccolo pulsante di Safe nei campi di accesso, il riempimento, e dopo un accesso la proposta di
// salvare o aggiornare la password. Tutto quello che disegna sta in uno shadow DOM chiuso: la pagina non lo legge e non lo cambia.
// Le password arrivano qui solo per le voci di questo stesso sito (lo controlla il motore, non questo script).
import { ask, api, type Proposta, type Riga } from "./msg.ts";

const IT = /^it\b/i.test(navigator.language), t = (it: string, en: string) => (IT ? it : en);
/** La serratura di Safe, costruita elemento per elemento (niente innerHTML in pagine altrui). */
function key() {
  const ns = "http://www.w3.org/2000/svg", svg = document.createElementNS(ns, "svg"), path = document.createElementNS(ns, "path");
  for (const [k, v] of [["viewBox", "0 0 24 24"], ["width", "16"], ["height", "16"], ["fill", "currentColor"], ["aria-hidden", "true"]]) svg.setAttribute(k, v);
  path.setAttribute("d", "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm2.6 15.5H9.4l1.25-5.06A2.8 2.8 0 0 1 12 7.2a2.8 2.8 0 0 1 1.35 5.24z"); svg.append(path); return svg;
}
const FINGER = "M12 11v3.5a9 9 0 0 1-1.2 4.5M8.5 17.5a7 7 0 0 0 .5-3V11a3 3 0 0 1 6 0v3a14 14 0 0 1-.7 4.5M5.5 14.5a12 12 0 0 0 .5-3.5 6 6 0 0 1 9.6-4.8M18 11v2.5a16 16 0 0 1-.4 3.5", OPEN = "M7 10V7.5a5 5 0 0 1 9.6-2M5.5 10h13v10h-13z", SHUT = "M7 10V7.500a5 5 0 0 1 10 0V10M5.500 10h13v10h-13z", PLUS = "M12 5v14M5 12h14", STAR = "M12 3.5 13.8 9l5.7 2-5.7 2L12 18.5 10.2 13 4.500 11l5.700-2z";
function line(d: string) { const s = key(), p = s.firstElementChild!; p.setAttribute("d", d); s.setAttribute("fill", "none"); for (const [k, v] of [["stroke", "currentColor"], ["stroke-width", "1.7"], ["stroke-linecap", "round"], ["stroke-linejoin", "round"]]) s.setAttribute(k!, v!); return s; }
const el = (tag: string, cls: string, text = "") => { const e = document.createElement(tag); e.className = cls; e.textContent = text; return e; };

// ---------- trovare i campi ----------
const visible = (el: HTMLElement) => { const r = el.getBoundingClientRect(), s = getComputedStyle(el); return r.width > 30 && r.height > 12 && s.visibility !== "hidden" && s.display !== "none"; };
const passwords = () => [...document.querySelectorAll<HTMLInputElement>('input[type="password"]')].filter((i) => !i.disabled && !i.readOnly && visible(i));
const isUser = (i: HTMLInputElement) => /^(text|email|tel|)$/.test(i.type) && !i.disabled && !i.readOnly && visible(i);
/** Il campo del nome utente: il primo testo prima della password, nello stesso modulo se c'e'. */
function userFor(pw: HTMLInputElement): HTMLInputElement | null {
  const scope = pw.form ?? document, all = [...scope.querySelectorAll<HTMLInputElement>("input")], at = all.indexOf(pw);
  for (let i = at - 1; i >= 0; i--) if (isUser(all[i]!)) return all[i]!;
  // pagine in due passaggi: prima solo l'email
  return null;
}
const loginFields = () => { const pws = passwords(); const users = pws.map(userFor).filter(Boolean) as HTMLInputElement[]; if (!pws.length) { const lone = [...document.querySelectorAll<HTMLInputElement>('input[autocomplete~="username"], input[type="email"]')].filter(isUser); return { pws, users: lone }; } return { pws, users }; };

// ---------- riempire: come se lo scrivesse la persona, cosi' anche React e simili se ne accorgono ----------
function setValue(i: HTMLInputElement, v: string) {
  i.focus(); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!; set.call(i, v);
  i.dispatchEvent(new Event("input", { bubbles: true })); i.dispatchEvent(new Event("change", { bubbles: true }));
}
/** Si sta creando un account (o cambiando password): il sito lo dichiara, oppure ci sono due password, la seconda per conferma. */
const isNew = (pw?: HTMLInputElement | null) => !!pw && (/new-password/.test(pw.autocomplete) || passwords().filter((p) => p.form === pw.form).length > 1);
/** In un modulo: i campi della password nuova e quello della vecchia. Se il sito non li dichiara, con tre campi il primo e' la vecchia. */
function split(form: HTMLFormElement | null, list = passwords()) {
  const ps = list.filter((p) => p.form === form), said = ps.filter((p) => /new-password/.test(p.autocomplete)), rest = ps.filter((p) => !/current-password/.test(p.autocomplete));
  const news = said.length ? said : rest.length > 2 ? rest.slice(1) : rest;
  return { news, old: ps.find((p) => !news.includes(p)) ?? null };
}
function fill(username: string, password: string, near?: HTMLInputElement, all = false) {
  const { pws, users } = loginFields(), at = (near && near.type === "password" ? near : null) ?? (near?.form ? pws.find((p) => p.form === near.form) : null) ?? pws[0], s = at ? split(at.form, pws) : null, pw = !all && s?.old && s.news.includes(at!) ? s.old : at, user = pw ? userFor(pw) : (near && isUser(near) ? near : users[0]);
  if (user && username) setValue(user, username);
  if (pw && password) for (const p of all && s ? s.news : [pw]) setValue(p, password);
  return !!(user || pw);
}

// ---------- il pulsante nel campo e il menu ----------
const box = document.createElement("safe-ext"), root = box.attachShadow({ mode: "closed" });
const style = document.createElement("style"); root.append(style); style.textContent = `
  :host { all: initial !important; } * { box-sizing: border-box; font: 500 13px/1.35 "Red Hat Text", system-ui, sans-serif; }
  .chip { position: fixed; z-index: 2147483646; width: 24px; height: 24px; display: grid; place-items: center; border: 1px solid #33383a; border-radius: 7px; background: #141616; color: #c9cdd1; cursor: pointer; padding: 0; transition: transform .2s cubic-bezier(.34,1.36,.64,1), background-color .2s; }
  .chip:hover { background: #242828; transform: scale(1.08); } .chip:active { transform: scale(.94); }
  .menu, .ask { position: fixed; z-index: 2147483647; min-width: 240px; max-width: 340px; border: 1px solid #33383a; border-radius: 12px; background: #141616; color: #eceeed; box-shadow: 0 18px 50px rgba(0,0,0,.45); padding: 6px; animation: in .28s cubic-bezier(.16,1,.3,1) both; }
  @keyframes in { from { opacity: 0; transform: translateY(-4px) scale(.98); } }
  .row { display: grid; width: 100%; text-align: left; padding: 8px 10px; border: 0; border-radius: 8px; background: none; color: inherit; cursor: pointer; }
  .row:hover, .row:focus-visible { background: #242828; outline: none; } .row small { color: #959a99; font-weight: 400; }
  .row--a { display: flex; align-items: center; gap: 8px; } .row--a svg { flex: none; color: #c9cdd1; } .sep { height: 1px; margin: 5px 4px; background: #262a2b; } .code { display: block; margin: 0 10px 4px; padding: 7px 9px; border-radius: 8px; background: #1c1f1f; font: 500 12.5px/1.4 "IBM Plex Mono", ui-monospace, monospace; overflow-wrap: anywhere; }
  .note { padding: 8px 10px; color: #c4c8c7; } .head { display: flex; align-items: center; gap: 6px; padding: 6px 10px 4px; color: #959a99; font-size: 12px; }
  .picks { max-height: 230px; overflow-y: auto; scrollbar-width: none; margin: 0 -6px 12px; } .picks::-webkit-scrollbar { display: none; }
  .ask { top: 16px; right: 16px; padding: 14px; width: 320px; } .ask b { display: block; font: 600 14px/1.3 "Red Hat Display", system-ui, sans-serif; margin: 2px 0 4px; } .ask p { margin: 0 0 12px; color: #959a99; font-weight: 400; overflow-wrap: anywhere; }
  .acts { display: flex; gap: 8px; justify-content: flex-end; } .btn { border: 1px solid #33383a; border-radius: 9px; padding: 7px 12px; background: none; color: #eceeed; cursor: pointer; transition: transform .15s, background-color .2s; }
  .btn:hover { background: #242828; } .btn:active { transform: scale(.96); } .btn--p { background: #eceeed; color: #0a0b0b; border-color: #eceeed; } .btn--p:hover { background: #ffffff; }
`;
let chip: HTMLButtonElement | null = null, menu: HTMLDivElement | null = null, target: HTMLInputElement | null = null;
const mount = () => { if (!box.isConnected) document.documentElement.append(box); };
const closeMenu = () => { menu?.remove(); menu = null; };

// ---------- clic veri, su qualcosa che si vede ----------
// La pagina non puo' leggere lo shadow DOM chiuso, ma potrebbe rendere trasparente o coprire questo elemento e far cliccare
// alla cieca ("clickjacking"). Un clic vale solo se lo fa la persona e se quello che ha cliccato si vedeva da un po'.
// Chrome lo sa dire con certezza (IntersectionObserver con trackVisibility: niente trasparenze, filtri o cose sopra).
const V2 = typeof IntersectionObserverEntry !== "undefined" && "isVisible" in IntersectionObserverEntry.prototype, STILL = 400;
const since = new WeakMap<Element, number>();
const eye = new IntersectionObserver((list) => { for (const x of list) { const ok = x.isIntersecting && (!V2 || (x as any).isVisible === true); if (!ok) since.delete(x.target); else if (!since.has(x.target)) since.set(x.target, performance.now()); } }, { threshold: [0.95], ...(V2 ? { trackVisibility: true, delay: 100 } : {}) } as IntersectionObserverInit);
const watch = <T extends Element>(e: T) => { eye.observe(e); return e; };
/** Dove il browser non sa dirlo (Firefox, Safari): si guardano gli stili di tutto cio' che contiene l'elemento e cosa c'e' in cima. */
function plain(e: MouseEvent) {
  for (let n: Element | null = box; n; n = n.parentElement) { const s = getComputedStyle(n); if (Number(s.opacity) < 0.99 || s.visibility !== "visible" || s.filter !== "none" || s.transform !== "none" || s.clipPath !== "none" || (s.mixBlendMode && s.mixBlendMode !== "normal")) return false; }
  return !e.detail || document.elementFromPoint(e.clientX, e.clientY) === box;
}
/** Se non si puo' essere certi si chiede con la finestra del browser, che la pagina non puo' nascondere ne' cliccare. */
function sure(e: MouseEvent, what: string) {
  if (!e.isTrusted) return false;
  const at = since.get(e.currentTarget as Element);
  if (at !== undefined && performance.now() - at >= STILL && (V2 || plain(e))) return true;
  return window.confirm(`Safe\n\n${what}`);
}
function place(el: HTMLElement, input: HTMLInputElement, below = false) {
  const r = input.getBoundingClientRect();
  if (below) { el.style.left = `${Math.max(8, Math.min(r.left, innerWidth - 348))}px`; el.style.top = `${r.bottom + 6}px`; }
  else { el.style.left = `${r.right - 30}px`; el.style.top = `${r.top + (r.height - 24) / 2}px`; }
}
function showChip(input: HTMLInputElement) {
  mount(); target = input;
  if (!chip) { chip = document.createElement("button"); chip.className = "chip"; chip.append(key()); chip.title = "Safe"; chip.setAttribute("aria-label", t("Riempi con Safe", "Fill with Safe")); chip.addEventListener("mousedown", (e) => e.preventDefault()); chip.addEventListener("click", () => void openMenu()); root.append(chip); }
  place(chip, input);
}
const hideChip = () => { chip?.remove(); chip = null; };
async function openMenu() {
  if (!target) return; closeMenu(); const input = target;
  menu = document.createElement("div"); menu.className = "menu"; menu.setAttribute("role", "menu"); root.append(menu); place(menu, input, true);
  const head = el("div", "head"); head.append(key(), el("span", "", "Safe")); menu.append(head);
  const note = (m: string) => menu?.append(el("div", "note", m));
  let r: { locked: boolean; rows: Riga[]; impronta?: boolean };
  try { r = await ask("voci", {}); } catch { note(t("Collega Safe dal pulsante dell'estensione.", "Connect Safe from the extension button.")); return; }
  if (!menu) return;
  // un'azione del menu: icona e testo, solo con un clic vero
  const act = (d: string, label: string, f: () => void) => { const b = document.createElement("button"); b.className = "row row--a"; b.setAttribute("role", "menuitem"); b.append(line(d), el("span", "", label)); b.addEventListener("mousedown", (e) => e.preventDefault()); b.addEventListener("click", (e) => { if (e.isTrusted) f(); }); menu?.append(b); return b; };
  const pw = input.type === "password" ? input : passwords().find((p) => p.form === input.form) ?? null, fresh = isNew(pw), typed = () => ({ username: (pw ? userFor(pw)?.value : input.value) ?? "", password: pw?.value ?? "" });
  // Safe si apre in una finestra sua: la password principale non si scrive mai dentro la pagina di un sito
  const window_ = (what: "sblocca" | "nuova", impronta = false) => { closeMenu(); void ask("finestra", { what, impronta, nuova: fresh, ...(what === "nuova" ? typed() : {}) }).catch(() => {}); };
  if (r.locked) {
    // il dito si chiede subito: la finestrella serve solo perche' un sito non puo' usare la passkey dell'estensione
    if (r.impronta) act(FINGER, t("Sblocca con l'impronta", "Unlock with fingerprint"), () => window_("sblocca", true));
    act(OPEN, r.impronta ? t("Usa la password", "Use your password") : t("Sblocca Safe", "Unlock Safe"), () => window_("sblocca")); return;
  }
  if (fresh && pw) {
    const gen = await ask<string>("genera").catch(() => ""); if (!menu) return;
    if (gen) { const b = act(STAR, t("Usa questa password nuova", "Use this new password"), () => { fill("", gen, pw, true); closeMenu(); }); menu.insertBefore(el("span", "code", gen), b); }
  } else if (!r.rows.length) note(t("Nessuna voce per questo sito.", "No items for this site."));
  for (const x of r.rows.slice(0, 6)) {
    const b = document.createElement("button"); b.className = "row"; b.setAttribute("role", "menuitem");
    const n = document.createElement("span"), s = document.createElement("small"); n.textContent = x.title; s.textContent = x.username || x.site; b.append(n, s);
    b.addEventListener("mousedown", (e) => e.preventDefault());
    b.addEventListener("click", (e) => { if (!sure(e, t(`Riempire "${x.title}" su ${location.host}?`, `Fill "${x.title}" on ${location.host}?`))) return closeMenu(); void ask<{ username: string; password: string }>("riempi", { id: x.id, solo: !passwords().length }).then((c) => { fill(c.username, c.password, input); closeMenu(); }).catch(() => closeMenu()); });
    menu.append(watch(b));
  }
  menu.append(el("div", "sep"));
  act(PLUS, t("Crea una voce...", "Create an item..."), () => window_("nuova"));
  act(SHUT, t("Blocca Safe", "Lock Safe"), () => { closeMenu(); void ask("blocca").catch(() => {}); });
}
document.addEventListener("focusin", (e) => {
  const i = e.target;
  if (!(i instanceof HTMLInputElement)) return;
  const { pws, users } = loginFields();
  if (pws.includes(i) || users.includes(i)) showChip(i); else { hideChip(); closeMenu(); }
}, true);
document.addEventListener("mousedown", (e) => { if (e.composedPath().includes(box)) return; closeMenu(); }, true);
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeMenu(); }, true);
addEventListener("scroll", () => { if (chip && target) place(chip, target); if (menu && target) place(menu, target, true); }, true);
addEventListener("resize", () => { if (chip && target) place(chip, target); });
document.addEventListener("focusout", () => setTimeout(() => { if (!menu && !(document.activeElement instanceof HTMLInputElement)) hideChip(); }, 150), true);

// ---------- dal popup: "riempi questa pagina" ----------
// Il popup manda solo quale voce, mai la password: ogni riquadro della pagina che ha un modulo la chiede al motore, che la da'
// solo se la voce e' del sito di QUEL riquadro. Con `origin` la persona ha gia' detto di si' a un sito diverso: allora i dati
// arrivano gia' nel messaggio, solo alla pagina principale, e valgono solo se e' ancora quella.
api.runtime.onMessage.addListener((m: any, _s: any, reply: (r: unknown) => void) => {
  if (m?.to !== "page") return;
  if (m.op === "menu") { void offer().then((on) => { if (!on && target?.isConnected) { showChip(target); void openMenu(); } }); reply(true); return false; }
  if (m.op !== "riempi") return;
  const f = loginFields(), near = document.activeElement instanceof HTMLInputElement ? document.activeElement : undefined;
  if (m.origin !== undefined) { reply(window === window.top && m.origin === location.origin && fill(String(m.username ?? ""), String(m.password ?? ""), near)); return false; }
  if (!f.pws.length && !f.users.length) return; // risponde solo chi riempie
  void ask<{ username: string; password: string }>("riempi", { id: String(m.id), solo: !f.pws.length }).then((c) => { if (fill(c.username, c.password, near, m.tutte === true)) reply(true); }).catch(() => { /* riquadro di un altro sito: niente */ });
  return true;
});

// ---------- dopo un accesso: salvare o aggiornare ----------
let last = 0;
function capture() {
  const pw = passwords().find((p) => p.value) ?? [...document.querySelectorAll<HTMLInputElement>('input[type="password"]')].find((p) => p.value);
  if (!pw || Date.now() - last < 800) return; last = Date.now();
  // cambio password: conta quella nuova; la vecchia dice al motore quale voce aggiornare
  const user = userFor(pw), all = [...document.querySelectorAll<HTMLInputElement>('input[type="password"]')].filter((p) => p.form === pw.form && p.value), s = split(pw.form, all), many = all.length > 1;
  const fresh = many ? s.news.at(-1) ?? pw : pw, old = many ? s.old?.value ?? (all[0]!.value !== fresh.value ? all[0]!.value : "") : "";
  void ask("visto", { username: user?.value ?? "", password: fresh.value, old, nuova: many || isNew(pw) }).catch(() => {});
  // le pagine che non cambiano indirizzo (app a pagina singola): si chiede dopo un attimo
  setTimeout(() => void offer(), 2500);
}
document.addEventListener("submit", (e) => { if (e.isTrusted) capture(); }, true);
document.addEventListener("click", (e) => { if (!e.isTrusted) return; const b = (e.target as Element | null)?.closest?.('button, input[type="submit"], [role="button"]'); if (b && passwords().some((p) => p.value)) capture(); }, true);
document.addEventListener("keydown", (e) => { if (e.isTrusted && e.key === "Enter" && e.target instanceof HTMLInputElement && (e.target.type === "password" || isUser(e.target))) capture(); }, true);

let asking = false;
async function offer() {
  if (asking || window !== window.top) return false;
  const p = await ask<Proposta | null>("proposta").catch(() => null);
  if (!p) return false;
  asking = true; mount();
  const el = document.createElement("div"); el.className = "ask"; el.setAttribute("role", "dialog");
  const b = document.createElement("b"), d = document.createElement("p");
  b.textContent = p.kind === "scegli" ? t("Quale voce aggiorno con la password nuova?", "Which item gets the new password?") : p.kind === "aggiorna" ? t("Aggiornare la password in Safe?", "Update the password in Safe?") : t("Salvare questa password in Safe?", "Save this password in Safe?");
  d.textContent = p.kind === "aggiorna" ? `${p.title ?? p.site}${p.username ? ` · ${p.username}` : ""}` : `${p.site}${p.username ? ` · ${p.username}` : ""}`;
  const acts = document.createElement("div"); acts.className = "acts";
  const more = document.createElement("button"), no = document.createElement("button"), yes = document.createElement("button");
  no.className = "btn"; no.textContent = t("Non ora", "Not now"); yes.className = "btn btn--p"; yes.textContent = p.kind === "aggiorna" ? p.locked ? t("Sblocca e aggiorna", "Unlock and update") : t("Aggiorna", "Update") : p.locked ? t("Sblocca e salva", "Unlock and save") : t("Salva", "Save");
  more.className = "btn"; more.textContent = p.kind === "scegli" ? t("Voce nuova...", "New item...") : t("Scegli...", "Choose..."); more.title = t("Tipo, cassaforte, cartella e tutto il resto", "Type, vault, folder and everything else");
  const close = () => { el.remove(); asking = false; };
  no.addEventListener("click", () => { void ask("salva", { choice: "no", n: p.n }).catch(() => {}); close(); });
  // la scheda completa, in una finestra di Safe, gia' compilata con quello che si e' inviato
  const whole = (e: MouseEvent) => { if (!e.isTrusted) return; void ask("finestra", { what: "nuova", n: p.n, impronta: !!p.locked }).catch(() => {}); close(); };
  more.addEventListener("click", whole);
  // bloccata, e la password e' cambiata: si sblocca e la domanda torna qui, con la voce giusta
  const unlock = (e: MouseEvent) => { if (!e.isTrusted) return; void ask("finestra", { what: "sblocca", nuova: true, impronta: true }).catch(() => {}); close(); };
  const save = (e: MouseEvent, id?: string, name = d.textContent) => { if (p.locked) return p.kind === "aggiorna" ? unlock(e) : whole(e); if (!sure(e, `${b.textContent}\n${name}`)) return; yes.disabled = true; void ask<string>("salva", { choice: "si", n: p.n, id }).then(() => { list.remove(); b.textContent = p.kind !== "salva" ? t("Password aggiornata.", "Password updated.") : t("Salvata in Safe.", "Saved in Safe."); d.textContent = ""; acts.remove(); setTimeout(close, 1800); }).catch((e) => { d.textContent = String(e.message ?? e); yes.disabled = false; }); };
  yes.addEventListener("click", (e) => save(e));
  const list = document.createElement("div"); list.className = "picks";
  for (const x of p.rows ?? []) { const r = document.createElement("button"), s = document.createElement("span"); r.className = "row"; r.textContent = x.title; s.textContent = x.username; r.append(s); r.addEventListener("click", (e) => save(e, x.id, x.title)); list.append(watch(r)); }
  acts.append(no, ...(p.kind !== "aggiorna" && !p.locked ? [more] : []), ...(p.kind === "scegli" ? [] : [watch(yes)])); el.append(b, d, ...(p.rows ? [list] : []), acts); root.append(el);
  setTimeout(() => { if (el.isConnected && !yes.disabled) close(); }, 60000);
  return true;
}
if (window === window.top) setTimeout(() => void offer(), 600);
