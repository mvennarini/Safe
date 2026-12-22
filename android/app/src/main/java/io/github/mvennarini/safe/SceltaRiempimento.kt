// Si apre toccando "Safe" sotto un campo di accesso: chiede l'impronta, apre l'elenco (Riempimento) e fa scegliere la voce.
// In cima quelle dell'app o del sito che chiede, poi la ricerca fra tutte; in fondo "Genera una password nuova" per le
// registrazioni. Niente si riempie senza una scelta. La voce scelta torna ad Android, che compila i campi.
package io.github.mvennarini.safe

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.hardware.biometrics.BiometricManager
import android.hardware.biometrics.BiometricPrompt
import android.os.Bundle
import android.os.CancellationSignal
import android.service.autofill.Dataset
import android.text.Editable
import android.text.TextWatcher
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowInsets
import android.view.WindowManager
import android.view.autofill.AutofillId
import android.view.autofill.AutofillManager
import android.view.autofill.AutofillValue
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.RemoteViews
import android.widget.ScrollView
import android.widget.TextView

class SceltaRiempimento : Activity() {
  private var all: List<Credenziale> = emptyList()
  private lateinit var list: LinearLayout
  private var domain: String? = null
  private var plain = false
  private var pkg: String? = null
  private var label: String? = null

  override fun onCreate(b: Bundle?) {
    super.onCreate(b)
    if (!BuildConfig.DEBUG) window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
    hideOverlays(); Riempimento.load(this); plain = intent.getBooleanExtra(CHIARO, false)
    domain = intent.getStringExtra(SITO); pkg = intent.getStringExtra(APP)
    label = pkg?.let { p -> runCatching { packageManager.getApplicationLabel(packageManager.getApplicationInfo(p, 0)).toString() }.getOrNull() }
    val store = Riempimento(this)
    val c = try { store.cipher() } catch (_: Exception) { null }
    if (c == null) return say(getString(R.string.af_missing))
    val ok = getSystemService(BiometricManager::class.java)?.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG) == BiometricManager.BIOMETRIC_SUCCESS
    if (!ok) return say(getString(R.string.af_no_bio))
    val ex = mainExecutor
    BiometricPrompt.Builder(this).setTitle("Safe").setSubtitle(getString(R.string.af_prompt, who()))
      .setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG)
      .setNegativeButton(getString(R.string.af_cancel), ex) { _, _ -> done(null) }.build()
      .authenticate(BiometricPrompt.CryptoObject(c), CancellationSignal(), ex, object : BiometricPrompt.AuthenticationCallback() {
        override fun onAuthenticationSucceeded(r: BiometricPrompt.AuthenticationResult) {
          all = try { store.read(r.cryptoObject!!.cipher!!) } catch (_: Exception) { store.clear(); return say(getString(R.string.af_changed)) }
          show()
        }
        override fun onAuthenticationError(code: Int, msg: CharSequence) { done(null) }
      })
  }

  /** "Instagram", "esempio.it" */
  private fun who() = domain ?: label ?: pkg ?: "?"

  // ---------- la scelta ----------
  private fun dp(v: Int) = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v.toFloat(), resources.displayMetrics).toInt()
  private fun text(s: String, size: Float, color: Int, bold: Boolean = false) = TextView(this).apply {
    this.text = s; setTextSize(TypedValue.COMPLEX_UNIT_SP, size); setTextColor(color); if (bold) typeface = Typeface.DEFAULT_BOLD
  }
  private fun box(color: Int, stroke: Int = 0) = GradientDrawable().apply { setColor(color); cornerRadius = dp(14).toFloat(); if (stroke != 0) setStroke(dp(1), stroke) }

  private fun show() {
    val root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setBackgroundColor(BG); setPadding(dp(20), dp(20), dp(20), dp(12)) }
    root.setOnApplyWindowInsetsListener { v, ins ->
      val i = ins.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.ime() or WindowInsets.Type.displayCutout())
      v.setPadding(dp(20) + i.left, dp(20) + i.top, dp(20) + i.right, dp(12) + i.bottom); WindowInsets.CONSUMED
    }
    root.addView(text("Safe", 22f, INK, true))
    root.addView(text(getString(R.string.af_for, who()), 14f, MUTED).apply { setPadding(0, dp(4), 0, dp(14)) })
    val q = EditText(this).apply {
      hint = getString(R.string.af_search); setHintTextColor(MUTED); setTextColor(INK); setSingleLine(); background = box(SURFACE, LINE)
      setPadding(dp(14), dp(12), dp(14), dp(12)); importantForAutofill = View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS
    }
    root.addView(q, LinearLayout.LayoutParams(-1, -2))
    list = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
    val scroll = ScrollView(this).apply { isVerticalScrollBarEnabled = false; overScrollMode = View.OVER_SCROLL_NEVER; addView(list) }
    root.addView(scroll, LinearLayout.LayoutParams(-1, 0, 1f).apply { topMargin = dp(10) })
    if (passwords().isNotEmpty()) {
      val gen = text(getString(R.string.af_generate), 15f, INK, true).apply {
        gravity = Gravity.CENTER; background = box(SURFACE, LINE); setPadding(dp(14), dp(14), dp(14), dp(14)); minHeight = dp(48)
        setOnClickListener { val p = Riempimento.generate(); done(Credenziale("", "", "", p, emptyList()), onlyPassword = true) }
      }
      root.addView(gen, LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(10) })
    }
    setContentView(root)
    q.addTextChangedListener(object : TextWatcher {
      override fun afterTextChanged(e: Editable?) { fill(e?.toString() ?: "") }
      override fun beforeTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
      override fun onTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
    })
    fill("")
  }

  private fun fill(q: String) {
    list.removeAllViews()
    val needle = q.trim().lowercase()
    val scored = all.map { it to Riempimento.score(it, domain, pkg, plain) }
    val here = scored.filter { it.second > 0 }.sortedByDescending { it.second }.map { it.first }
    val found = if (needle.isEmpty()) emptyList() else all.filter { c -> c.title.lowercase().contains(needle) || c.username.lowercase().contains(needle) || c.sites.any { it.contains(needle) } }
    fun section(title: String, items: List<Credenziale>) {
      if (items.isEmpty()) return
      list.addView(text(title.uppercase(), 12f, MUTED).apply { letterSpacing = .06f; setPadding(dp(4), dp(14), 0, dp(6)) })
      for (c in items.take(60)) list.addView(row(c))
    }
    if (needle.isEmpty()) {
      section(getString(R.string.af_here), here)
      if (here.isEmpty()) list.addView(text(getString(if (all.isEmpty()) R.string.af_empty else R.string.af_none_here), 14f, MUTED).apply { setPadding(dp(4), dp(16), dp(4), 0) })
    } else {
      section(getString(R.string.af_results), found)
      if (found.isEmpty()) list.addView(text(getString(R.string.af_no_results), 14f, MUTED).apply { setPadding(dp(4), dp(16), dp(4), 0) })
    }
  }

  private fun row(c: Credenziale): View = LinearLayout(this).apply {
    orientation = LinearLayout.VERTICAL; background = box(SURFACE); setPadding(dp(16), dp(12), dp(16), dp(12)); minimumHeight = dp(56)
    isClickable = true; isFocusable = true
    addView(text(c.title.ifBlank { c.sites.firstOrNull() ?: "?" }, 16f, INK, true))
    val sub = listOf(c.username, c.sites.firstOrNull { !it.startsWith("androidapp://") } ?: "").filter { it.isNotBlank() }.joinToString("  ·  ")
    if (sub.isNotEmpty()) addView(text(sub, 13f, MUTED).apply { setPadding(0, dp(2), 0, 0) })
    layoutParams = LinearLayout.LayoutParams(-1, -2).apply { bottomMargin = dp(8) }
    setOnClickListener { if (Riempimento.score(c, domain, pkg, plain) == 2) done(c) else ask(c) }
  }

  /** La voce non e' di questo sito o di questa app (o non si puo' sapere): prima di darla si chiede. */
  private fun ask(c: Credenziale) {
    val from = c.sites.firstOrNull { !it.startsWith("androidapp://") } ?: getString(R.string.af_no_site)
    AlertDialog.Builder(this).setTitle(R.string.af_other_title)
      .setMessage(getString(R.string.af_other_text, c.title.ifBlank { from }, from, (if (plain) "http://" else "") + who()))
      .setNegativeButton(R.string.af_cancel, null).setPositiveButton(R.string.af_other_fill) { _, _ -> done(c) }.show()
  }

  // ---------- la risposta ad Android ----------
  private fun done(c: Credenziale?, onlyPassword: Boolean = false) {
    if (c == null) { setResult(RESULT_CANCELED); finish(); return }
    @Suppress("DEPRECATION") val user = intent.getParcelableExtra<AutofillId>(UTENTE)
    val pws = passwords()
    val v = RemoteViews(packageName, R.layout.riempimento_voce).apply { setTextViewText(R.id.testo, c.title.ifBlank { "Safe" }) }
    val d = Dataset.Builder(v)
    if (user != null && !onlyPassword) d.setValue(user, AutofillValue.forText(c.username))
    for (p in pws) d.setValue(p, AutofillValue.forText(c.password))
    if (user == null && pws.isEmpty()) { setResult(RESULT_CANCELED); finish(); return }
    // solo il nome utente (primo passo di un accesso in due tempi): basta quello
    if (pws.isEmpty() && user != null && onlyPassword) { setResult(RESULT_CANCELED); finish(); return }
    setResult(RESULT_OK, Intent().putExtra(AutofillManager.EXTRA_AUTHENTICATION_RESULT, d.build()))
    finish()
  }

  @Suppress("DEPRECATION")
  private fun passwords(): List<AutofillId> = intent.getParcelableArrayExtra(PASSWORD)?.mapNotNull { it as? AutofillId } ?: emptyList()

  /** Un messaggio e via: il campo resta com'era. */
  private fun say(m: String) {
    val t = text(m, 16f, INK).apply { setPadding(dp(24), dp(24), dp(24), dp(24)); gravity = Gravity.CENTER; setBackgroundColor(BG) }
    setContentView(t, ViewGroup.LayoutParams(-1, -1)); t.setOnClickListener { done(null) }
    t.postDelayed({ if (!isFinishing) done(null) }, 3500)
  }

  companion object {
    const val UTENTE = "utente"; const val PASSWORD = "password"; const val SITO = "sito"; const val APP = "app"; const val CHIARO = "chiaro"
    private const val BG = 0xFF0A0B0B.toInt(); private const val SURFACE = 0xFF161818.toInt(); private const val LINE = 0xFF2A2D2D.toInt()
    private const val INK = 0xFFECEEED.toInt(); private const val MUTED = 0xFF9BA1A0.toInt()
  }
}
