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
    val f = Campi.trova(s)
    // Safe non riempie se stessa (tranne la schermata di prova delle build debug)
    val self = f.pkg == packageName && !s.activityComponent.className.endsWith(".ProvaAccesso")
    if (self || (f.passwords.isEmpty() && f.user == null)) return cb.onSuccess(null)
    val r = FillResponse.Builder()
    // la voce "Safe" sotto il campo: senza dati dentro, si riempie dopo l'impronta in SceltaRiempimento
    if (Riempimento(this).present) {
      val ids = listOfNotNull(f.user) + f.passwords
      val i = Intent(this, SceltaRiempimento::class.java)
        .putExtra(SceltaRiempimento.UTENTE, f.user).putExtra(SceltaRiempimento.PASSWORD, f.passwords.toTypedArray())
        .putExtra(SceltaRiempimento.SITO, f.domain).putExtra(SceltaRiempimento.APP, f.pkg)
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
    val f = Campi.trova(s)
    val pw = f.values[f.passwords.firstOrNull()]?.takeIf { it.isNotEmpty() } ?: return cb.onSuccess()
    val user = f.user?.let { f.values[it] } ?: ""
    val label = runCatching { packageManager.getApplicationLabel(packageManager.getApplicationInfo(f.pkg, 0)).toString() }.getOrNull()
    val i = Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
      .putExtra(MainActivity.OFFERTA, org.json.JSONObject().put("username", user).put("password", pw).apply {
        if (f.domain != null) put("site", f.domain) else { put("pkg", f.pkg); if (label != null) put("app", label) }
      }.toString())
    // da Android 14 un'app si apre dal sistema solo se chi ha creato l'intento lo permette (altrimenti "Salva" non fa niente)
    val opts = if (android.os.Build.VERSION.SDK_INT >= 34) android.app.ActivityOptions.makeBasic().apply {
      @Suppress("DEPRECATION") setPendingIntentCreatorBackgroundActivityStartMode(
        if (android.os.Build.VERSION.SDK_INT >= 36) android.app.ActivityOptions.MODE_BACKGROUND_ACTIVITY_START_ALLOW_ALWAYS else android.app.ActivityOptions.MODE_BACKGROUND_ACTIVITY_START_ALLOWED)
    }.toBundle() else null
    cb.onSuccess(PendingIntent.getActivity(this, req.hashCode(), i, PendingIntent.FLAG_CANCEL_CURRENT or PendingIntent.FLAG_IMMUTABLE, opts).intentSender)
  }

  private fun vista(text: String) = RemoteViews(packageName, R.layout.riempimento_voce).apply { setTextViewText(R.id.testo, text) }
}

/** I campi di un modulo di accesso, riconosciuti dai suggerimenti dell'app, dal tipo e dai nomi. */
class Campi(val pkg: String, val domain: String?, val user: AutofillId?, val passwords: List<AutofillId>, val values: Map<AutofillId, String>) {
  companion object {
    private val USER = Regex("user|email|e-mail|login|account|utente|mail|phone|telefono|accedi|nome", RegexOption.IGNORE_CASE)
    private val PASS = Regex("pass|pwd|parola|pin", RegexOption.IGNORE_CASE)

    fun trova(s: AssistStructure): Campi {
      val pkg = s.activityComponent.packageName
      var web: String? = null
      val users = ArrayList<AutofillId>(); val pws = ArrayList<AutofillId>(); val texts = ArrayList<AutofillId>(); val values = HashMap<AutofillId, String>()
      var firstPwAt = -1
      fun visit(n: AssistStructure.ViewNode) {
        n.webDomain?.takeIf { it.isNotBlank() }?.let { if (web == null) web = it }
        val id = n.autofillId
        if (id != null && n.autofillType == View.AUTOFILL_TYPE_TEXT && n.visibility == View.VISIBLE) {
          n.autofillValue?.takeIf { it.isText }?.let { values[id] = it.textValue.toString() }
          when (kind(n)) {
            2 -> { if (firstPwAt < 0) firstPwAt = texts.size; pws.add(id) }
            1 -> users.add(id)
            else -> {}
          }
          texts.add(id)
        }
        for (i in 0 until n.childCount) visit(n.getChildAt(i))
      }
      for (i in 0 until s.windowNodeCount) visit(s.getWindowNodeAt(i).rootViewNode)
      // senza un campo riconosciuto per il nome utente, quello di testo subito prima della password
      val user = users.firstOrNull() ?: if (firstPwAt > 0) texts[firstPwAt - 1].takeIf { it !in pws } else null
      val domain = if (pkg in Riempimento.BROWSERS) web?.lowercase()?.removePrefix("www.") else null
      return Campi(pkg, domain, user, pws, values)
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
