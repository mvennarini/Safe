// Il cuore dell'app, come Host.swift su iPhone: alla prima apertura la scelta della modalita' (nativa/scelta.html), poi il
// nucleo (o il ponte verso il server di casa), il server su 127.0.0.1 e la vista web con Safe. Blocca il caveau se l'app
// resta in secondo piano piu' di un minuto. La pagina chiede all'app le cose del telefono con window.safeNative.
package io.github.mvennarini.safe

import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.content.ClipData
import android.content.ClipDescription
import android.content.ClipboardManager
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PersistableBundle
import android.provider.Settings.Global
import android.util.Base64
import android.view.Gravity
import android.view.View
import android.view.WindowInsets
import android.view.WindowManager
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebStorage
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.TextView
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.SecureRandom
import kotlin.concurrent.thread

class MainActivity : Activity() {
  private val main = Handler(Looper.getMainLooper())
  private lateinit var settings: Settings
  private lateinit var bio: Biometria
  private lateinit var root: FrameLayout
  private var web: WebView? = null
  private var mode = Mode.LOCALE
  private var engine: Engine? = null
  private var proxy: Proxy? = null
  private var listener: Listener? = null
  private val replies = java.util.concurrent.ConcurrentHashMap<Int, Reply>()
  private var token = ""
  private var away = 0L
  private var ready = false
  private var pendingSave: ((Uri?) -> Unit)? = null
  private var pendingFolder: ((Boolean) -> Unit)? = null
  private var cartella: Cartella? = null
  private var pendingFiles: ValueCallback<Array<Uri>>? = null
  /** Una password da salvare proposta da Android dopo un accesso (ServizioRiempimento): si consegna alla pagina appena c'e'. */
  private var pendingOffer: JSONObject? = null
  private var pageReady = false

  override fun onCreate(b: Bundle?) {
    super.onCreate(b)
    settings = Settings(this); bio = Biometria(this, settings)
    // niente schermate ne' anteprima nelle app recenti (nelle build di prova si', per poterle guardare)
    if (!BuildConfig.DEBUG) window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
    root = FrameLayout(this).apply { setBackgroundColor(0xFF0A0B0B.toInt()) }
    // tutto lo schermo: la pagina sta fra la barra di stato, quella di navigazione e la tastiera
    root.setOnApplyWindowInsetsListener { v, ins ->
      val i = ins.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout() or WindowInsets.Type.ime())
      v.setPadding(i.left, i.top, i.right, i.bottom); WindowInsets.CONSUMED
    }
    setContentView(root)
    WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
    hideOverlays()
    pendingOffer = Offerte.take(intent?.getStringExtra(OFFERTA))
    val m = settings.mode
    if (m != null) launch(m) else showSetup()
  }

  // ---------- la scelta iniziale ----------
  @SuppressLint("SetJavaScriptEnabled", "JavascriptInterface")
  private fun showSetup() {
    shutdown(); ready = false
    val w = newWeb()
    w.addJavascriptInterface(SetupBridge(), "SafeSetupN")
    w.webViewClient = object : WebViewClient() {
      override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest) = !r.url.toString().startsWith("file:///android_asset/")
    }
    w.loadUrl("file:///android_asset/scelta/scelta.html")
    show(w)
  }
  inner class SetupBridge {
    @JavascriptInterface fun info(): String = JSONObject().put("device", deviceName()).put("folder", true).put("platform", "android").apply { if (bio.available) put("bio", "android") }.toString()
    @JavascriptInterface fun local() { main.post { settings.mode = Mode.LOCALE; settings.folder = null; launch(Mode.LOCALE) } }
    @JavascriptInterface fun folder() { main.post { pickFolder { ok -> if (ok) { settings.mode = Mode.LOCALE; launch(Mode.LOCALE) } else web?.evaluateJavascript("window.__folderDone && __folderDone(false)", null) } } }
    @JavascriptInterface fun server(u: String) {
      thread(isDaemon = true) {
        val err = try {
          val url = URL(u); if (url.protocol != "https") throw NeedsHttps()
          val c = URL(url, "/api/stato").openConnection() as HttpURLConnection
          c.connectTimeout = 10000; c.readTimeout = 10000; c.instanceFollowRedirects = false
          val ok = c.responseCode == 200 && JSONObject(c.inputStream.bufferedReader().readText()).has("version")
          if (ok) "" else getString(R.string.server_not_safe)
        } catch (_: NeedsHttps) { getString(R.string.server_https) } catch (e: Exception) { getString(R.string.server_no_answer, e.message ?: e.javaClass.simpleName) }
        main.post {
          if (err.isEmpty()) { settings.mode = Mode.SERVER; settings.server = URL(u).let { "${it.protocol}://${it.authority}" }; launch(Mode.SERVER) }
          else web?.evaluateJavascript("window.__setupDone && __setupDone(${JSONObject.quote(err)})", null)
        }
      }
    }
  }
  private fun deviceName(): String = Global.getString(contentResolver, Global.DEVICE_NAME)?.takeIf { it.isNotBlank() } ?: Build.MODEL ?: getString(R.string.device_phone)

  // ---------- avvio della modalita' ----------
  private fun launch(m: Mode) {
    shutdown(); mode = m; ready = false
    val b = ByteArray(32); SecureRandom().nextBytes(b); token = Base64.encodeToString(b, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
    val port = settings.port(m); val base = "http://127.0.0.1:$port"; val data = settings.data(m)
    val cfg = JSONObject().put("url", base).put("token", token).put("data", data.path).put("dist", dist().path).put("version", version())
    if (m == Mode.SERVER) { val s = settings.server ?: return showSetup(); cfg.put("remote", s); proxy = Proxy(s, data) }
    val u = if (m == Mode.LOCALE) settings.folder else null
    if (u == null) { if (m == Mode.LOCALE) File(data, "specchio").deleteRecursively(); return start(cfg, port, base) }
    // la cartella si legge fuori dal filo principale; la prima volta si aspetta, poi c'e' gia' la copia dell'ultima volta
    var with = false; lateinit var c: Cartella
    c = Cartella(this, Uri.parse(u), File(data, "specchio")) { main.post { if (cartella === c && engine != null) { if (with) engine?.wake() else if (c.ready) launch(m) } } }
    cartella = c
    fun go() { with = c.ready; if (with) cfg.put("folder", Cartella.ROOT); start(cfg, port, base) }
    if (c.ready) go() else waiting(getString(R.string.folder_reading))
    c.open { main.post { if (cartella === c && engine == null) go() } }
  }
  private var notice: TextView? = null
  private fun waiting(text: String?) {
    notice?.let { root.removeView(it) }; notice = null
    if (text != null) { web?.let { root.removeView(it); it.destroy() }; web = null
      notice = TextView(this).apply { this.text = text; setTextColor(0xFFB9BDBD.toInt()); textSize = 16f; gravity = Gravity.CENTER; setPadding(64, 64, 64, 64) }.also { root.addView(it, FrameLayout.LayoutParams(-1, -1)) } }
  }
  private fun start(cfg: JSONObject, port: Int, base: String) {
    val m = mode
    val e = Engine(this, cartella); engine = e
    e.respond = { id, kind, d -> deliver(id, kind, d) }
    e.onGone = { main.post { if (engine === e) launch(m) } }
    e.start(cfg) { err ->
      if (engine !== e) return@start
      if (err != null) return@start failed(getString(R.string.core_not_started, err))
      try { startListener(port) } catch (x: Exception) { return@start failed(getString(R.string.port_busy)) }
      waiting(null); openWeb(base)
    }
  }
  private fun version() = packageManager.getPackageInfo(packageName, 0).versionName ?: "0"
  /** Le pagine di Safe come file veri: il nucleo le legge da disco. Si copiano una volta per versione. */
  private fun dist(): File {
    val dir = File(filesDir, "dist-${version()}-${packageManager.getPackageInfo(packageName, 0).lastUpdateTime}")
    if (!File(dir, "index.html").exists()) {
      filesDir.listFiles()?.filter { it.name.startsWith("dist-") }?.forEach { it.deleteRecursively() }
      fun copy(a: String, to: File) {
        val list = assets.list(a) ?: emptyArray()
        if (list.isEmpty()) { to.parentFile?.mkdirs(); assets.open(a).use { i -> to.outputStream().use { i.copyTo(it) } } }
        else { to.mkdirs(); for (n in list) copy("$a/$n", File(to, n)) }
      }
      copy("dist", dir)
    }
    return dir
  }

  private fun startListener(port: Int) {
    val l = Listener(port) { req, reply -> route(req, reply) }
    l.start(); listener = l
  }
  private fun route(req: HttpRequest, reply: Reply) {
    val p = proxy
    if (p != null && req.path.startsWith("/api/") && req.path != "/api/aggiornamento") { // quella e' dell'app: la sa il nucleo
      if (!gate(req.headers["cookie"])) return reply.fail(403); return p.handle(req, reply) }
    val e = engine ?: return reply.fail(503)
    replies[req.id] = reply
    reply.onClose = { replies.remove(req.id); e.closed(req.id) }
    e.request(req)
  }
  /** Il gettone dell'app nel cookie, confrontato in tempo costante. */
  private fun gate(cookie: String?): Boolean {
    val c = (cookie ?: "").split("; ").firstOrNull { it.startsWith("safe-app=") }?.substring(9) ?: ""
    return java.security.MessageDigest.isEqual(c.toByteArray(), token.toByteArray())
  }
  private fun deliver(id: Int, kind: String, d: String) {
    val r = (if (kind == "end") replies.remove(id) else replies[id]) ?: return
    when (kind) {
      "head" -> { val o = JSONObject(d); val h = HashMap<String, String>(); o.optJSONObject("headers")?.let { j -> for (k in j.keys()) h[k] = j.get(k).toString() }; r.head(o.optInt("status", 500), h) }
      "data" -> r.data(Base64.decode(d, Base64.DEFAULT))
      else -> r.end(if (d.isEmpty()) ByteArray(0) else Base64.decode(d, Base64.DEFAULT))
    }
  }

  // ---------- la vista web ----------
  @SuppressLint("SetJavaScriptEnabled")
  private fun newWeb(): WebView = WebView(this).apply {
    setBackgroundColor(0xFF0A0B0B.toInt())
    settings.javaScriptEnabled = true
    settings.domStorageEnabled = true
    settings.allowFileAccess = false
    settings.allowContentAccess = false
    settings.setSupportZoom(false); settings.builtInZoomControls = false; settings.displayZoomControls = false
    settings.textZoom = 100
    settings.setSupportMultipleWindows(true)
    isLongClickable = true
    overScrollMode = View.OVER_SCROLL_NEVER
    isVerticalScrollBarEnabled = false; isHorizontalScrollBarEnabled = false
  }
  private fun show(w: WebView) {
    web?.let { root.removeView(it); it.destroy() }
    web = w; root.addView(w, FrameLayout.LayoutParams(-1, -1))
  }

  private fun openWeb(base: String) {
    val origin = base
    val w = newWeb()
    val info = JSONObject().put("autofill", true).put("mode", mode.key).put("touchId", bio.available).put("version", version()).put("platform", "android").put("device", deviceName()).put("folders", true)
    if (bio.available) info.put("bio", "android")
    if (mode == Mode.SERVER) info.put("origin", settings.server)
    cartella?.let { info.put("folderLabel", it.label()) }
    if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER) || !WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
      return failed(getString(R.string.webview_old))
    }
    // solo la pagina di Safe (127.0.0.1, questa porta) vede safeApp e safeNative
    WebViewCompat.addDocumentStartJavaScript(w, """
      Object.defineProperty(window, 'safeApp', { value: Object.freeze($info), writable: false, configurable: false });
      (() => { const ch = window.safeAndroid; if (!ch) return; const wait = new Map(); let n = 0;
        ch.onmessage = (e) => { const r = JSON.parse(e.data); const p = wait.get(r.id); if (!p) return; wait.delete(r.id); r.error ? p.no(new Error(r.error)) : p.ok(r.value); };
        Object.defineProperty(window, 'safeNative', { value: (m) => new Promise((ok, no) => { const id = ++n; wait.set(id, { ok, no }); ch.postMessage(JSON.stringify({ ...m, id })); }), writable: false, configurable: false });
      })();
    """.trimIndent(), setOf(origin))
    WebViewCompat.addWebMessageListener(w, "safeAndroid", setOf(origin)) { _, msg: WebMessageCompat, src, isMain, reply ->
      if (!isMain || src.toString().trimEnd('/') != origin) return@addWebMessageListener
      val m = runCatching { JSONObject(msg.data ?: "") }.getOrNull() ?: return@addWebMessageListener
      bridge(m, reply)
    }
    w.webViewClient = object : WebViewClient() {
      override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest): Boolean {
        val u = r.url
        if (u.host == "127.0.0.1" && u.port == settings.port(mode)) return u.path?.startsWith("/api/") == true // i dati non sono pagine
        external(u); return true
      }
      override fun onRenderProcessGone(v: WebView, d: RenderProcessGoneDetail): Boolean { if (v === web) main.post { launch(mode) }; return true }
      override fun onPageFinished(v: WebView, url: String) { if (v === web && Uri.parse(url).host == "127.0.0.1") { pageReady = true; deliverOffer() } }
    }
    pageReady = false
    w.webChromeClient = object : WebChromeClient() {
      override fun onShowFileChooser(v: WebView, cb: ValueCallback<Array<Uri>>, p: FileChooserParams): Boolean {
        pendingFiles?.onReceiveValue(null); pendingFiles = cb
        return try { startActivityForResult(p.createIntent().apply { if (p.mode == FileChooserParams.MODE_OPEN_MULTIPLE) putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true) }, FILES); true } catch (_: Exception) { pendingFiles = null; false }
      }
      override fun onCreateWindow(v: WebView, dialog: Boolean, user: Boolean, resultMsg: android.os.Message?): Boolean {
        // un link con target=_blank: si apre nel browser, mai dentro Safe
        val href = v.hitTestResult.extra; if (href != null) external(Uri.parse(href)); return false
      }
    }
    CookieManager.getInstance().apply {
      setAcceptCookie(true)
      setCookie(origin, "safe-app=$token; Path=/; HttpOnly; SameSite=Strict") { flush(); w.loadUrl("$origin/"); ready = true }
    }
    show(w)
  }
  private fun external(u: Uri) { if (u.scheme in setOf("http", "https", "mailto", "tel")) runCatching { startActivity(Intent(Intent.ACTION_VIEW, u).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } }

  // ---------- quello che la pagina puo' chiedere (vedi web/src/app.ts native) ----------
  private var clipText: String? = null
  private var clipChanged = false
  private val clipClear = Runnable { clearClip() }
  private val clipWatch = ClipboardManager.OnPrimaryClipChangedListener { clipChanged = true }

  /** Un avviso sull'account (nuovo accesso, tentativo fallito) come notifica di Android; il permesso si chiede la prima volta. */
  private fun notify(title: String, text: String) {
    if (android.os.Build.VERSION.SDK_INT >= 33 && checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
      requestPermissions(arrayOf(android.Manifest.permission.POST_NOTIFICATIONS), 41); return
    }
    val nm = getSystemService(android.app.NotificationManager::class.java)
    nm.createNotificationChannel(android.app.NotificationChannel("avvisi", getString(R.string.notices_channel), android.app.NotificationManager.IMPORTANCE_HIGH))
    val open = android.app.PendingIntent.getActivity(this, 0, android.content.Intent(this, MainActivity::class.java).addFlags(android.content.Intent.FLAG_ACTIVITY_SINGLE_TOP), android.app.PendingIntent.FLAG_IMMUTABLE)
    nm.notify((System.currentTimeMillis() % Int.MAX_VALUE).toInt(), android.app.Notification.Builder(this, "avvisi").setSmallIcon(R.drawable.ic_notifica).setContentTitle(title.take(120)).setContentText(text.take(300)).setStyle(android.app.Notification.BigTextStyle().bigText(text.take(300))).setContentIntent(open).setAutoCancel(true).build())
  }

  override fun onNewIntent(i: Intent) {
    super.onNewIntent(i); setIntent(i)
    Offerte.take(i.getStringExtra(OFFERTA))?.let { pendingOffer = it; deliverOffer() }
  }
  private fun deliverOffer() {
    val o = pendingOffer ?: return; val w = web ?: return
    if (!pageReady) return
    pendingOffer = null
    w.evaluateJavascript("dispatchEvent(new CustomEvent('safe-salva-password', { detail: $o }))", null)
  }

  // ---------- riempimento automatico (Riempimento, ServizioRiempimento, SceltaRiempimento) ----------
  private fun autofillOn(): Boolean = runCatching { getSystemService(android.view.autofill.AutofillManager::class.java)?.hasEnabledAutofillServices() == true }.getOrDefault(false)
  private fun autofillState(): JSONObject {
    val o = JSONObject().put("supported", bio.available).put("enabled", bio.available && autofillOn())
    if (!bio.available) o.put("why", getString(R.string.af_no_bio))
    return o
  }

  private fun bridge(m: JSONObject, r: JavaScriptReplyProxy) {
    val id = m.optInt("id")
    var answered = false
    fun ok(v: Any?) { if (answered) return; answered = true; r.postMessage(JSONObject().put("id", id).put("value", v ?: JSONObject.NULL).toString()) }
    fun no(e: String) { if (answered) return; answered = true; r.postMessage(JSONObject().put("id", id).put("error", e).toString()) }
    val user = m.optString("user")
    when (m.optString("op")) {
      "touchid-stato" -> ok(bio.available && bio.has(mode, user))
      "avviso" -> { notify(m.optString("title", "Safe"), m.optString("body")); ok(true) }
      "touchid-salva" -> {
        val k = runCatching { Base64.decode(m.optString("key"), Base64.URL_SAFE) }.getOrNull()
        if (!bio.available || k == null || k.size != 32) return no(getString(R.string.bio_unavailable))
        try { bio.save(mode, user, k); ok(true) } catch (e: Exception) { no(e.message ?: getString(R.string.error)) }
      }
      "touchid-apri" -> bio.open(mode, user) { res -> res.fold({ ok(Base64.encodeToString(it, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)) }, { no(it.message ?: getString(R.string.error)) }) }
      "touchid-togli" -> { bio.forget(mode); ok(true) }
      "riempimento" -> {
        // si tiene solo se Safe e' il servizio scelto e c'e' un'impronta: altrimenti niente elenco sul telefono
        val list = m.optJSONArray("list") ?: return no(getString(R.string.error))
        val store = Riempimento(this)
        if (!bio.available || !autofillOn()) { store.clear(); return ok(false) }
        thread(isDaemon = true) { val e = runCatching { store.write(list) }.exceptionOrNull(); main.post { if (e == null) ok(true) else no(e.message ?: getString(R.string.error)) } }
      }
      "riempimento-togli" -> { Riempimento(this).clear(); ok(true) }
      "riempimento-stato" -> ok(autofillState())
      "riempimento-attiva" -> {
        runCatching { startActivity(Intent(android.provider.Settings.ACTION_REQUEST_SET_AUTOFILL_SERVICE).setData(Uri.parse("package:$packageName"))) }
          .onFailure { runCatching { startActivity(Intent(android.provider.Settings.ACTION_SETTINGS)) } }
        ok(true)
      }
      "appunti" -> {
        // un segreto copiato e' segnato come sensibile (la tastiera e l'anteprima di Android non lo mostrano) e si toglie
        // dopo il tempo scelto, ma solo se nel frattempo non hai copiato altro
        val text = m.optString("text"); val secret = m.optBoolean("secret"); val after = m.optDouble("after", 0.0)
        val cm = getSystemService(ClipboardManager::class.java)
        val clip = ClipData.newPlainText("Safe", text)
        if (secret) clip.description.extras = PersistableBundle().apply { putBoolean(ClipDescription.EXTRA_IS_SENSITIVE, true) }
        cm.removePrimaryClipChangedListener(clipWatch)
        cm.setPrimaryClip(clip)
        main.removeCallbacks(clipClear); clipText = if (secret) text else null; clipChanged = false
        if (secret) { cm.addPrimaryClipChangedListener(clipWatch); if (after > 0) main.postDelayed(clipClear, (after * 1000).toLong()) }
        ok(true)
      }
      "appunti-svuota" -> { clearClip(); ok(true) }
      "salva" -> {
        val bytes = runCatching { Base64.decode(m.optString("data"), Base64.DEFAULT) }.getOrNull() ?: return no(getString(R.string.file_invalid))
        pendingSave = { uri ->
          if (uri == null) ok(false) else try { contentResolver.openOutputStream(uri, "wt")!!.use { it.write(bytes) }; ok(true) } catch (e: Exception) { no(e.message ?: getString(R.string.not_saved)) }
        }
        startActivityForResult(Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(m.optString("type", "application/octet-stream")).putExtra(Intent.EXTRA_TITLE, m.optString("name", "safe")), SAVE)
      }
      "cartella-scegli" -> pickFolder { chosen -> ok(chosen); if (chosen) main.postDelayed({ launch(Mode.LOCALE) }, 100) }
      "cartella-togli" -> {
        settings.folder?.let { u -> runCatching { contentResolver.releasePersistableUriPermission(Uri.parse(u), Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION) } }
        settings.folder = null; ok(true); main.postDelayed({ launch(Mode.LOCALE) }, 100)
      }
      "modalita" -> { ok(true); main.post { clearClip(); Riempimento(this).clear(); settings.mode = null; showSetup() } }
      "caveau-elimina" -> {
        if (mode != Mode.LOCALE) return no(getString(R.string.local_vault_only))
        ok(true); main.postDelayed({ eraseLocal() }, 300)
      }
      else -> no(getString(R.string.unknown_operation))
    }
  }
  /** Il selettore di Android per una cartella: il permesso resta anche dopo il riavvio del telefono. */
  private fun pickFolder(done: (Boolean) -> Unit) {
    pendingFolder = done
    try { startActivityForResult(Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION), FOLDER) }
    catch (_: Exception) { pendingFolder = null; done(false) }
  }
  private fun clearClip() {
    main.removeCallbacks(clipClear)
    val cm = getSystemService(ClipboardManager::class.java)
    cm.removePrimaryClipChangedListener(clipWatch)
    if (clipText != null && !clipChanged) runCatching { cm.clearPrimaryClip() }
    clipText = null
  }

  /** Dalle impostazioni: cancella il caveau di questo telefono e torna alla prima apertura. */
  private fun eraseLocal() {
    shutdown()
    bio.forget(Mode.LOCALE)
    Riempimento(this).clear()
    settings.data(Mode.LOCALE).deleteRecursively()
    WebStorage.getInstance().deleteOrigin("http://127.0.0.1:${settings.port(Mode.LOCALE)}")
    WebStorage.getInstance().deleteAllData()
    settings.folder?.let { u -> runCatching { contentResolver.releasePersistableUriPermission(Uri.parse(u), Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION) } }
    settings.mode = null; settings.folder = null; showSetup()
  }

  private fun failed(why: String) {
    shutdown()
    AlertDialog.Builder(this).setTitle(R.string.start_failed_title).setMessage(getString(R.string.start_failed_message, why)).setCancelable(false)
      .setPositiveButton(R.string.retry) { _, _ -> settings.mode?.let { launch(it) } ?: showSetup() }
      .setNegativeButton(R.string.change_mode) { _, _ -> settings.mode = null; showSetup() }.show()
  }

  private fun shutdown() {
    listener?.stop(); listener = null
    engine?.stop(); engine = null; proxy = null
    cartella?.close(); cartella = null; waiting(null)
    for (r in replies.values) r.cancel(); replies.clear()
  }

  // ---------- primo piano e sfondo ----------
  override fun onStop() { super.onStop(); away = System.currentTimeMillis(); cartella?.front = false }
  override fun onStart() {
    super.onStart()
    cartella?.let { it.front = true; it.poke() }
    if (!ready || away == 0L) return
    // Android puo' aver chiuso la porta mentre l'app era ferma: si riapre sulla stessa, cosi' la pagina non cambia indirizzo
    if (listener?.running != true) {
      listener?.stop(); listener = null
      try { startListener(settings.port(mode)) } catch (_: Exception) { return failed(getString(R.string.port_busy)) }
    }
    engine?.wake()
    if (System.currentTimeMillis() - away > 60_000) web?.evaluateJavascript("dispatchEvent(new Event('safe-blocca'))", null)
    away = 0L
  }
  override fun onDestroy() { clearClip(); shutdown(); web?.destroy(); super.onDestroy() }
  @Deprecated("Deprecated in Java")
  override fun onBackPressed() { val w = web; if (w != null && w.canGoBack()) w.goBack() else moveTaskToBack(true) }

  @Deprecated("Deprecated in Java")
  override fun onActivityResult(req: Int, res: Int, data: Intent?) {
    super.onActivityResult(req, res, data)
    when (req) {
      SAVE -> { val f = pendingSave; pendingSave = null; f?.invoke(if (res == RESULT_OK) data?.data else null) }
      FOLDER -> {
        val f = pendingFolder; pendingFolder = null
        val u = if (res == RESULT_OK) data?.data else null
        if (u == null) { f?.invoke(false); return }
        try { contentResolver.takePersistableUriPermission(u, Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION) } catch (_: Exception) {}
        settings.folder = u.toString(); f?.invoke(true)
      }
      FILES -> { val cb = pendingFiles; pendingFiles = null; cb?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(res, data) ?: data?.clipData?.let { c -> Array(c.itemCount) { c.getItemAt(it).uri } }) }
    }
  }

  companion object { const val SAVE = 1; const val FILES = 2; const val FOLDER = 3; const val OFFERTA = "offerta" }
}

/** Mentre Safe e' davanti, nessun'altra app puo' disegnarci sopra per farti toccare qualcosa senza vederlo. */
fun Activity.hideOverlays() {
  // Android 11 non sa nasconderle: li' un tocco passato sotto un'altra finestra si ignora
  if (Build.VERSION.SDK_INT >= 31) window.setHideOverlayWindows(true) else window.decorView.filterTouchesWhenObscured = true
}

/** Indirizzo senza https nella scelta del server: si riconosce dal tipo, non dal testo, che cambia con la lingua. */
private class NeedsHttps : Exception()
