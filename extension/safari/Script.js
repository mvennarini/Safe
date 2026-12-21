// La pagina dell'app che contiene l'estensione di Safari: dice se e' attiva e porta alle impostazioni. Italiano o inglese.
const it = /^it\b/i.test(navigator.language);
for (const el of document.querySelectorAll("[data-it]")) el.textContent = it ? el.dataset.it : el.dataset.en;
function show(enabled) {
  if (typeof enabled === "boolean") { document.body.classList.toggle("state-on", enabled); document.body.classList.toggle("state-off", !enabled); }
  else { document.body.classList.remove("state-on"); document.body.classList.remove("state-off"); }
}
document.querySelector("button.open-preferences").addEventListener("click", () => webkit.messageHandlers.controller.postMessage("open-preferences"));
