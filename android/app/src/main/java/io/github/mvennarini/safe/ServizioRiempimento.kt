// Il servizio di riempimento automatico: Android lo chiama quando si tocca un campo di accesso in un'altra app o in un
// browser. Qui non si apre niente: si riconoscono i campi (nome utente, password) e si propone "Safe", che quando lo tocchi
// apre SceltaRiempimento (impronta, poi la voce da usare). Dopo un accesso nuovo Android chiede se salvare: "Salva" apre
// Safe con una voce nuova gia' compilata.
package io.github.mvennarini.safe

import android.app.PendingIntent
import android.app.assist.AssistStructure
import android.content.Intent
import android.os.CancellationSignal
import android.service.autofill.AutofillService
import android.service.autofill.Dataset
import android.service.autofill.FillCallback
import android.service.autofill.FillRequest
import android.service.autofill.FillResponse
import android.service.autofill.SaveCallback
import android.service.autofill.SaveInfo
import android.service.autofill.SaveRequest
import android.text.InputType
import android.view.View
import android.view.autofill.AutofillId
import android.widget.RemoteViews

class ServizioRiempimento : AutofillService() {
  override fun onFillRequest(req: FillRequest, cancel: CancellationSignal, cb: FillCallback) {
    val s = req.fillContexts.lastOrNull()?.structure ?: return cb.onSuccess(null)
    val f = Campi.trova(s) { Riempimento.trusted(this, it) }
    // Safe non riempie se stessa (tranne la schermata di prova delle build debug)
    val self = f.pkg == packageName && !s.activityComponent.className.endsWith(".ProvaAccesso")
    if (self || (f.passwords.isEmpty() && f.user == null)) return cb.onSuccess(null)
    val r = FillResponse.Builder()
    // la voce "Safe" sotto il campo: senza dati dentro, si riempie dopo l'impronta in SceltaRiempimento
    if (Riempimento(this).present) {
      val ids = listOfNotNull(f.user) + f.passwords
      val i = Intent(this, SceltaRiempimento::class.java)
        .putExtra(SceltaRiempimento.UTENTE, f.user).putExtra(SceltaRiempimento.PASSWORD, f.passwords.toTypedArray())
        .putExtra(SceltaRiempimento.SITO, f.domain).putExtra(SceltaRiempimento.CHIARO, f.plain).putExtra(SceltaRiempimento.APP, f.pkg)
      val pi = PendingIntent.getActivity(this, req.id, i, PendingIntent.FLAG_CANCEL_CURRENT or PendingIntent.FLAG_MUTABLE)
      val d = Dataset.Builder(vista(getString(R.string.af_fill)))
      for (id in ids) d.setValue(id, null)
      r.addDataset(d.setAuthentication(pi.intentSender).build())
    }
    if (f.passwords.isNotEmpty()) {
      val type = SaveInfo.SAVE_DATA_TYPE_PASSWORD or (if (f.user != null) SaveInfo.SAVE_DATA_TYPE_USERNAME else 0)
      val si = SaveInfo.Builder(type, f.passwords.toTypedArray()).setFlags(SaveInfo.FLAG_SAVE_ON_ALL_VIEWS_INVISIBLE)
      f.user?.let { si.setOptionalIds(arrayOf(it)) }
      r.setSaveInfo(si.build())
    }
    cb.onSuccess(r.build())
  }

  override fun onSaveRequest(req: SaveRequest, cb: SaveCallback) {
    val s = req.fillContexts.lastOrNull()?.structure ?: return cb.onSuccess()
    val f = Campi.trova(s) { Riempimento.trusted(this, it) }
    val pw = f.values[f.passwords.firstOrNull()]?.takeIf { it.isNotEmpty() } ?: return cb.onSuccess()
    val user = f.user?.let { f.values[it] } ?: ""
    val label = runCatching { packageManager.getApplicationLabel(packageManager.getApplicationInfo(f.pkg, 0)).toString() }.getOrNull()
    val i = Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
      // la password resta nella memoria di Safe: nell'intento, che passa dal sistema, va solo un numero a caso per ritrovarla
      .putExtra(MainActivity.OFFERTA, Offerte.add(org.json.JSONObject().put("username", user).put("password", pw).apply {
        if (f.domain != null) put("site", if (f.plain) "http://${f.domain}" else f.domain) else { put("pkg", f.pkg); if (label != null) put("app", label) }
      }))
    // da Android 14 un'app si apre dal sistema solo se chi ha creato l'intento lo permette (altrimenti "Salva" non fa niente)
    val opts = if (android.os.Build.VERSION.SDK_INT >= 34) android.app.ActivityOptions.makeBasic().apply {
      @Suppress("DEPRECATION") setPendingIntentCreatorBackgroundActivityStartMode(
        if (android.os.Build.VERSION.SDK_INT >= 36) android.app.ActivityOptions.MODE_BACKGROUND_ACTIVITY_START_ALLOW_ALWAYS else android.app.ActivityOptions.MODE_BACKGROUND_ACTIVITY_START_ALLOWED)
    }.toBundle() else null
    cb.onSuccess(PendingIntent.getActivity(this, req.hashCode(), i, PendingIntent.FLAG_CANCEL_CURRENT or PendingIntent.FLAG_IMMUTABLE, opts).intentSender)
  }

  private fun vista(text: String) = RemoteViews(packageName, R.layout.riempimento_voce).apply { setTextViewText(R.id.testo, text) }
}

/** Le password da salvare in attesa che Safe si apra: in memoria, una volta sola, per due minuti. MainActivity si puo' avviare
 *  da qualunque app, ma senza il numero giusto non riceve (e non consegna alla pagina) niente. */
object Offerte {
  private val held = HashMap<String, Pair<Long, org.json.JSONObject>>()
  @Synchronized fun add(o: org.json.JSONObject): String { sweep(); return java.util.UUID.randomUUID().toString().also { held[it] = System.currentTimeMillis() to o } }
  @Synchronized fun take(id: String?): org.json.JSONObject? { sweep(); return id?.let { held.remove(it)?.second } }
  private fun sweep() { val now = System.currentTimeMillis(); held.entries.removeAll { now - it.value.first > 120_000 } }
}

/** I campi di un modulo di accesso, riconosciuti dai suggerimenti dell'app, dal tipo e dai nomi. In un browser sono tutti dello
 *  stesso documento: quelli di un riquadro di un altro sito non si mescolano. `plain`: la pagina e' http. */
class Campi(val pkg: String, val domain: String?, val plain: Boolean, val user: AutofillId?, val passwords: List<AutofillId>, val values: Map<AutofillId, String>) {
  companion object {
    private val USER = Regex("user|email|e-mail|login|account|utente|mail|phone|telefono|accedi|nome", RegexOption.IGNORE_CASE)
    private val PASS = Regex("pass|pwd|parola|pin", RegexOption.IGNORE_CASE)

    private class Campo(val id: AutofillId, val kind: Int, val web: String?, val http: Boolean)

    fun trova(s: AssistStructure, trusted: (String) -> Boolean): Campi {
      val pkg = s.activityComponent.packageName
      val all = ArrayList<Campo>(); val values = HashMap<AutofillId, String>()
      // il sito si dichiara sul nodo della pagina (o del riquadro) e vale per tutto cio' che contiene
      fun visit(n: AssistStructure.ViewNode, web: String?, http: Boolean) {
        val own = n.webDomain?.takeIf { it.isNotBlank() }?.lowercase()?.removePrefix("www.")
        val at = own ?: web; val plain = if (own != null) n.webScheme.equals("http", true) else http
        val id = n.autofillId
        if (id != null && n.autofillType == View.AUTOFILL_TYPE_TEXT && n.visibility == View.VISIBLE) {
          n.autofillValue?.takeIf { it.isText }?.let { values[id] = it.textValue.toString() }
          all.add(Campo(id, kind(n), at, plain))
        }
        for (i in 0 until n.childCount) visit(n.getChildAt(i), at, plain)
      }
      for (i in 0 until s.windowNodeCount) visit(s.getWindowNodeAt(i).rootViewNode, null, false)
      // conta il documento del campo toccato, altrimenti quello della prima password o del primo nome utente
      val lead = all.firstOrNull { it.id == s.focused() && it.kind > 0 } ?: all.firstOrNull { it.kind == 2 } ?: all.firstOrNull { it.kind == 1 }
      val mine = all.filter { it.web == lead?.web && it.http == lead?.http }
      val pws = mine.filter { it.kind == 2 }.map { it.id }; val at = mine.indexOfFirst { it.kind == 2 }
      // senza un campo riconosciuto per il nome utente, quello di testo subito prima della password
      val user = mine.firstOrNull { it.kind == 1 }?.id ?: if (at > 0) mine[at - 1].id else null
      val web = if (lead?.web != null && trusted(pkg)) lead.web else null
      return Campi(pkg, web, web != null && lead!!.http, user, pws, values)
    }
    private fun AssistStructure.focused(): AutofillId? {
      fun look(n: AssistStructure.ViewNode): AutofillId? { if (n.isFocused && n.childCount == 0) return n.autofillId; for (i in 0 until n.childCount) look(n.getChildAt(i))?.let { return it }; return null }
      for (i in 0 until windowNodeCount) look(getWindowNodeAt(i).rootViewNode)?.let { return it }
      return null
    }

    /** 2 password, 1 nome utente o email, 0 altro. */
    private fun kind(n: AssistStructure.ViewNode): Int {
      val hints = n.autofillHints?.map { it.lowercase() } ?: emptyList()
      if (hints.any { it.contains("password") }) return 2
      if (hints.any { it == View.AUTOFILL_HINT_USERNAME.lowercase() || it == View.AUTOFILL_HINT_EMAIL_ADDRESS.lowercase() || it.contains("username") || it.contains("email") }) return 1
      val html = n.htmlInfo
      if (html != null && html.tag.equals("input", true)) {
        val a = html.attributes?.associate { it.first.lowercase() to (it.second ?: "") } ?: emptyMap()
        val type = a["type"]?.lowercase() ?: "text"
        if (type == "password") return 2
        if (type in setOf("hidden", "submit", "button", "checkbox", "radio", "search")) return 0
        val ac = a["autocomplete"]?.lowercase() ?: ""
        if (ac.contains("password")) return 2
        if (ac.contains("username") || ac.contains("email") || type == "email") return 1
        val name = "${a["name"] ?: ""} ${a["id"] ?: ""} ${a["placeholder"] ?: ""}"
        if (PASS.containsMatchIn(name)) return 2
        if (USER.containsMatchIn(name)) return 1
      }
      val t = n.inputType
      if (t and InputType.TYPE_MASK_CLASS == InputType.TYPE_CLASS_TEXT) {
        when (t and InputType.TYPE_MASK_VARIATION) {
          InputType.TYPE_TEXT_VARIATION_PASSWORD, InputType.TYPE_TEXT_VARIATION_WEB_PASSWORD, InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD -> return 2
          InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS, InputType.TYPE_TEXT_VARIATION_WEB_EMAIL_ADDRESS -> return 1
        }
      }
      if (t and InputType.TYPE_MASK_CLASS == InputType.TYPE_CLASS_NUMBER && t and InputType.TYPE_MASK_VARIATION == InputType.TYPE_NUMBER_VARIATION_PASSWORD) return 2
      val text = "${n.idEntry ?: ""} ${n.hint ?: ""} ${n.contentDescription ?: ""}"
      if (PASS.containsMatchIn(text)) return 2
      if (USER.containsMatchIn(text)) return 1
      return 0
    }
  }
}
