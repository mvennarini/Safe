// Solo se scelto nel popup (Chromium): il sito non puo' far comparire nel campo i suggerimenti di passkey del browser, che coprono
// il menu di Safe. Gira nel mondo della pagina e non sa niente di Safe. Le passkey chieste con un pulsante passano come sempre.
(() => {
  if (!window.PublicKeyCredential || !window.CredentialsContainer) return;
  const proto = CredentialsContainer.prototype, real = proto.get;
  proto.get = function get(o) {
    if (o?.mediation !== "conditional" || !o.publicKey) return Reflect.apply(real, this, arguments);
    // come se nessuno scegliesse mai il suggerimento: si resta in attesa finche' il sito non annulla
    return new Promise((_, no) => { const s = o.signal, end = () => no(s.reason); if (s?.aborted) end(); else s?.addEventListener("abort", end, { once: true }); });
  };
  PublicKeyCredential.isConditionalMediationAvailable = async () => false;
})();
