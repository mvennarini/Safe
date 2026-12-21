// Il server di Safe dentro l'app: core.js (lo stesso codice di server/, impacchettato da ios/core come per iPhone) gira in
// una vista web nascosta, che nessuno vede e che non carica nient'altro. Qui le funzioni che in Node darebbero node:sqlite,
// node:crypto e node:fs: la pagina le chiama in modo sincrono (oggetto AN), tutte sul filo del ponte della vista web.
// SQLite e' quello incluso nell'app (androidx.sqlite bundled): quello di sistema dei telefoni piu' vecchi non conosce le
// tabelle STRICT che usa Safe.
package io.github.mvennarini.safe

import android.annotation.SuppressLint
import android.content.Context
import android.os.Handler
import android.os.Looper
import android.util.Base64
import android.util.Log
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.sqlite.SQLiteConnection
import androidx.sqlite.SQLiteStatement
import androidx.sqlite.driver.bundled.BundledSQLiteDriver
import androidx.sqlite.driver.bundled.SQLITE_OPEN_CREATE
import androidx.sqlite.driver.bundled.SQLITE_OPEN_FULLMUTEX
import androidx.sqlite.driver.bundled.SQLITE_OPEN_READWRITE
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import javax.crypto.Cipher
import javax.crypto.Mac
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec
import kotlin.concurrent.thread

class Engine(private val ctx: Context, private val cartella: Cartella? = null) {
  private val main = Handler(Looper.getMainLooper())
  private var web: WebView? = null
  private val requests = ConcurrentHashMap<Int, HttpRequest>()
  /** id della richiesta, tipo (head, data, end), contenuto */
  var respond: ((Int, String, String) -> Unit)? = null
  /** il nucleo si e' fermato da solo (la vista web nascosta e' stata chiusa dal sistema) */
  var onGone: (() -> Unit)? = null
  private val natives = Natives()

  /** Carica il nucleo e lo avvia con la configurazione. Sul filo principale; done riceve null o un errore. */
  @SuppressLint("SetJavaScriptEnabled", "JavascriptInterface")
  fun start(cfg: JSONObject, done: (String?) -> Unit) {
    val w = WebView(ctx)
    web = w
    w.settings.javaScriptEnabled = true
    w.settings.allowFileAccess = false
    w.settings.allowContentAccess = false
    w.addJavascriptInterface(natives, "AN")
    w.webViewClient = object : WebViewClient() {
      override fun shouldInterceptRequest(v: WebView, r: WebResourceRequest): WebResourceResponse? =
        if (r.url.toString() == "$BASE/core.js") WebResourceResponse("text/javascript", "utf-8", ctx.assets.open("core.js"))
        else if (r.isForMainFrame) null // la pagina stessa: e' quella data con loadDataWithBaseURL
        else WebResourceResponse("text/plain", "utf-8", 404, "No", emptyMap(), "".byteInputStream())
      override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest) = true
      override fun onPageFinished(v: WebView, url: String) {
        if (v !== web) return
        val json = JSONObject.quote(cfg.toString())
        v.evaluateJavascript("(() => { try { if (typeof safeStart !== 'function') return ${JSONObject.quote(ctx.getString(R.string.core_not_loaded))}; safeStart($json); return ''; } catch (e) { return String(e && e.stack || e); } })()") { r ->
          val err = JSONArray("[$r]").optString(0, "")
          done(err.ifEmpty { null })
        }
      }
      override fun onRenderProcessGone(v: WebView, d: RenderProcessGoneDetail): Boolean {
        if (v === web) { web = null; v.destroy(); onGone?.invoke() }
        return true
      }
    }
    val lang = if (java.util.Locale.getDefault().language == "it") "it" else "en"
    val boot = """
      <!doctype html><html><head><meta charset="utf-8"><script>
      // N: come in JavaScriptCore su iPhone. Le funzioni con risposta differita passano da un numero.
      const cbs = new Map(); let k = 0;
      globalThis.console = { log: (...a) => AN.log(a.map(String).join(' ')), info: (...a) => AN.log(a.map(String).join(' ')), warn: (...a) => AN.log('avviso: ' + a.map(String).join(' ')), error: (...a) => AN.log('errore: ' + a.map((x) => x && x.stack ? x.stack : String(x)).join(' ')) };
      globalThis.N = new Proxy({
        sqlOpen: (p) => { const r = AN.sqlOpen(p); return r.startsWith('!') ? r.slice(1) : Number(r); },
        gcmOpen: (a, b, c, d) => { const r = AN.gcmOpen(a, b, c, d); return r === '' ? null : r; },
        fetch: (u, h, max, cb) => { const id = ++k; cbs.set(id, cb); AN.fetch(u, h, max, id); },
      }, { get: (o, n) => o[n] ?? ((...a) => AN[n](...a)) });
      globalThis.__fetched = (id, r) => { const cb = cbs.get(id); cbs.delete(id); if (cb) cb(r); };
      // le richieste arrivano per numero: il resto (anche il corpo, che puo' essere grande) lo legge la pagina
      globalThis.__req = (id) => { const r = JSON.parse(AN.req(id)); safeRequest(id, r.m, r.p, JSON.stringify(r.h), AN.body(id)); };
      // la lingua dei messaggi del nucleo, come su iPhone: quella del telefono (italiano, altrimenti inglese)
      globalThis.SAFE_ENV = { SAFE_LANG: '$lang' };
      </script><script src="$BASE/core.js"></script></head><body></body></html>
    """.trimIndent()
    w.loadDataWithBaseURL("$BASE/", boot, "text/html", "utf-8", null)
  }

  fun request(r: HttpRequest) { requests[r.id] = r; main.post { web?.evaluateJavascript("__req(${r.id})", null) } }
  fun closed(id: Int) { requests.remove(id); main.post { web?.evaluateJavascript("safeClosed($id)", null) } }
  fun wake() { main.post { web?.evaluateJavascript("safeWake()", null) } }
  fun stop() {
    val w = web; web = null
    natives.timers.keys.toList().forEach { natives.stopTimer(it) }
    if (w != null) main.post {
      w.evaluateJavascript("safeStop()") { natives.closeAll(); w.destroy() }
    } else natives.closeAll()
  }

  // ---------- le funzioni native ----------
  inner class Natives {
    private val rnd = SecureRandom()
    private val dbs = ConcurrentHashMap<Int, SQLiteConnection>()
    private val stmts = ConcurrentHashMap<Int, HashMap<String, SQLiteStatement>>()
    private var nextDb = 1
    val timers = ConcurrentHashMap<Int, Runnable>()
    private fun b64(d: ByteArray) = Base64.encodeToString(d, Base64.NO_WRAP)
    private fun bytes(s: String): ByteArray = if (s.isEmpty()) ByteArray(0) else Base64.decode(s, Base64.DEFAULT)

    @JavascriptInterface fun log(s: String) { Log.i("SafeNucleo", s) }
    @JavascriptInterface fun req(id: Int): String { val r = requests[id] ?: return """{"m":"GET","p":"/","h":{}}"""; return JSONObject().put("m", r.method).put("p", r.path).put("h", JSONObject(r.headers as Map<*, *>)).toString() }
    @JavascriptInterface fun body(id: Int): String { val r = requests[id] ?: return ""; return if (r.body.isEmpty()) "" else b64(r.body) }
    @JavascriptInterface fun respond(id: Int, kind: String, data: String) { if (kind == "end") requests.remove(id); respond?.invoke(id, kind, data) }

    // crittografia
    @JavascriptInterface fun random(n: Int): String { val b = ByteArray(maxOf(0, n)); rnd.nextBytes(b); return b64(b) }
    @JavascriptInterface fun uuid(): String = UUID.randomUUID().toString()
    private fun jalg(a: String) = when (a) { "sha1" -> "SHA-1"; "sha256" -> "SHA-256"; else -> "SHA-512" }
    @JavascriptInterface fun digest(alg: String, d: String): String = b64(MessageDigest.getInstance(jalg(alg)).digest(bytes(d)))
    @JavascriptInterface fun hmac(alg: String, k: String, d: String): String {
      val name = when (alg) { "sha1" -> "HmacSHA1"; "sha256" -> "HmacSHA256"; else -> "HmacSHA512" }
      val key = bytes(k); val m = Mac.getInstance(name)
      // una chiave vuota non e' accettata da SecretKeySpec: HMAC la tratta come un byte zero, che da' lo stesso risultato
      m.init(SecretKeySpec(if (key.isEmpty()) ByteArray(1) else key, name)); return b64(m.doFinal(bytes(d)))
    }
    @JavascriptInterface fun gcmSeal(k: String, iv: String, aad: String, pt: String): String = try {
      val c = Cipher.getInstance("AES/GCM/NoPadding"); c.init(Cipher.ENCRYPT_MODE, SecretKeySpec(bytes(k), "AES"), GCMParameterSpec(128, bytes(iv)))
      val a = bytes(aad); if (a.isNotEmpty()) c.updateAAD(a); b64(c.doFinal(bytes(pt))) // testo cifrato seguito dall'etichetta, come CryptoKit
    } catch (_: Exception) { "" }
    @JavascriptInterface fun gcmOpen(k: String, iv: String, aad: String, ct: String): String = try {
      val c = Cipher.getInstance("AES/GCM/NoPadding"); c.init(Cipher.DECRYPT_MODE, SecretKeySpec(bytes(k), "AES"), GCMParameterSpec(128, bytes(iv)))
      val a = bytes(aad); if (a.isNotEmpty()) c.updateAAD(a); b64(c.doFinal(bytes(ct)))
    } catch (_: Exception) { "" }

    // SQLite
    @JavascriptInterface fun sqlOpen(path: String): String = try {
      val c = BundledSQLiteDriver().open(path, SQLITE_OPEN_READWRITE or SQLITE_OPEN_CREATE or SQLITE_OPEN_FULLMUTEX)
      synchronized(this) { val h = nextDb++; dbs[h] = c; stmts[h] = HashMap(); "$h" }
    } catch (e: Exception) { "!" + (e.message ?: "database non apribile") }
    @JavascriptInterface fun sqlExec(h: Int, sql: String): String {
      val db = dbs[h] ?: return "database chiuso"
      return try { for (one in splitSql(sql)) db.prepare(one).use { st -> while (st.step()) { /* righe di PRAGMA */ } }; "" } catch (e: Exception) { e.message ?: "errore" }
    }
    @JavascriptInterface fun sqlClose(h: Int) { stmts.remove(h)?.values?.forEach { runCatching { it.close() } }; dbs.remove(h)?.let { runCatching { it.close() } } }
    fun closeAll() { for (h in dbs.keys.toList()) sqlClose(h) }
    @JavascriptInterface fun sql(h: Int, sql: String, params: String, mode: String): String {
      val db = dbs[h] ?: return "!database chiuso"
      return try {
        val st = stmts[h]!!.getOrPut(sql) { db.prepare(sql) }
        try {
          val args = JSONArray(params)
          for (i in 0 until args.length()) {
            val k = i + 1
            when (val a = args.get(i)) {
              JSONObject.NULL -> st.bindNull(k)
              is Int -> st.bindLong(k, a.toLong())
              is Long -> st.bindLong(k, a)
              is Double -> if (a % 1.0 != 0.0 || a.isInfinite()) st.bindDouble(k, a) else st.bindLong(k, a.toLong())
              is Number -> st.bindDouble(k, a.toDouble())
              is Boolean -> st.bindLong(k, if (a) 1 else 0)
              is String -> st.bindText(k, a)
              is JSONObject -> st.bindBlob(k, bytes(a.optString("\$b", "")))
              else -> st.bindNull(k)
            }
          }
          val rows = JSONArray()
          while (st.step()) {
            if (mode == "run") continue
            val row = JSONObject()
            for (c in 0 until st.getColumnCount()) {
              val name = st.getColumnName(c)
              when (st.getColumnType(c)) {
                1 -> row.put(name, st.getLong(c))
                2 -> row.put(name, st.getDouble(c))
                3 -> row.put(name, st.getText(c))
                4 -> row.put(name, JSONObject().put("\$b", b64(st.getBlob(c))))
                else -> row.put(name, JSONObject.NULL)
              }
            }
            rows.put(row)
            if (mode == "get") break
          }
          when (mode) {
            "run" -> db.prepare("SELECT changes(), last_insert_rowid()").use { q -> q.step(); JSONObject().put("changes", q.getLong(0)).put("lastInsertRowid", q.getLong(1)).toString() }
            "get" -> if (rows.length() > 0) rows.getJSONObject(0).toString() else "null"
            else -> rows.toString()
          }
        } finally { runCatching { st.reset(); st.clearBindings() } }
      } catch (e: Exception) { "!" + (e.message ?: "errore SQLite") }
    }

    // file: i percorsi sotto /@cartella sono la cartella sincronizzata scelta con il selettore (vedi Cartella.kt)
    private fun err(e: Exception, p: String) = "!" + when { e is java.io.FileNotFoundException || (!saf(p) && !File(p).exists()) -> "ENOENT: "; e.message == "EEXIST" -> "EEXIST: "; else -> "EIO: " } + (e.message ?: "")
    private fun saf(p: String) = p == Cartella.ROOT || p.startsWith(Cartella.ROOT + "/")
    private fun c(p: String): Cartella = cartella ?: throw java.io.FileNotFoundException("cartella non disponibile: $p")
    @JavascriptInterface fun fsExists(p: String) = if (saf(p)) runCatching { c(p).exists(p) }.getOrDefault(false) else File(p).exists()
    @JavascriptInterface fun fsRead(p: String): String = try { b64(if (saf(p)) c(p).read(p) else File(p).readBytes()) } catch (e: Exception) { err(e, p) }
    @JavascriptInterface fun fsWrite(p: String, b: String, exclusive: Boolean): String = try {
      if (saf(p)) { c(p).write(p, bytes(b), exclusive); "" }
      else {
        val f = File(p)
        if (exclusive && f.exists()) "!EEXIST: il file c'è già"
        else { val tmp = File(f.parentFile, ".${f.name}.${System.nanoTime()}"); tmp.writeBytes(bytes(b)); if (!tmp.renameTo(f)) { f.writeBytes(bytes(b)); tmp.delete() }; "" }
      }
    } catch (e: Exception) { err(e, p) }
    @JavascriptInterface fun fsMkdir(p: String): String = try { if (saf(p)) { c(p).mkdirs(p); "" } else { val f = File(p); if (f.isDirectory || f.mkdirs()) "" else "!EIO: cartella non creata" } } catch (e: Exception) { err(e, p) }
    @JavascriptInterface fun fsList(p: String): String = try {
      val out = JSONArray()
      if (saf(p)) for ((n, d) in c(p).children(p)) out.put(JSONObject().put("name", n).put("dir", d))
      else for (f in File(p).listFiles() ?: return "!ENOENT: $p") out.put(JSONObject().put("name", f.name).put("dir", f.isDirectory))
      out.toString()
    } catch (e: Exception) { err(e, p) }
    @JavascriptInterface fun fsRemove(p: String): String = try {
      if (saf(p)) { c(p).remove(p); "" } else { val f = File(p); if (!f.exists()) "!ENOENT: $p" else if (f.deleteRecursively()) "" else "!EIO: non cancellato" }
    } catch (e: Exception) { err(e, p) }
    @JavascriptInterface fun fsRename(a: String, b: String): String = try {
      if (saf(a) || saf(b)) { c(a).rename(a, b) } else { File(a).copyTo(File(b), overwrite = true); File(a).delete() }; ""
    } catch (e: Exception) { err(e, a) }
    @JavascriptInterface fun fsStat(p: String): String = try {
      if (saf(p)) { val (d, size, m) = c(p).stat(p); JSONObject().put("dir", d).put("size", size).put("mtime", m.toDouble()).toString() }
      else { val f = File(p); if (!f.exists()) "!ENOENT: $p" else JSONObject().put("dir", f.isDirectory).put("size", f.length()).put("mtime", f.lastModified().toDouble()).toString() }
    } catch (e: Exception) { err(e, p) }
    @JavascriptInterface fun fsChmod(p: String, m: Int) { /* i file dell'app sono gia' solo dell'app */ }
    @JavascriptInterface fun download(p: String) {}

    // timer: li tiene il filo principale, e li porta alla pagina
    @JavascriptInterface fun timer(id: Int, ms: Double, repeating: Boolean) {
      val r = object : Runnable { override fun run() {
        if (timers[id] !== this) return
        if (repeating) main.postDelayed(this, maxOf(1L, ms.toLong())) else timers.remove(id)
        web?.evaluateJavascript("__fire($id)", null)
      } }
      timers[id] = r; main.postDelayed(r, maxOf(0L, ms.toLong()))
    }
    @JavascriptInterface fun timerStop(id: Int) = stopTimer(id)
    fun stopTimer(id: Int) { timers.remove(id)?.let { main.removeCallbacks(it) } }

    /** Solo https, niente redirect verso altri schemi, risposta non oltre max byte. */
    @JavascriptInterface fun fetch(url: String, headers: String, max: Int, cb: Int) {
      thread(name = "safe-fetch", isDaemon = true) {
        val res = try {
          val u = URL(url); if (u.protocol != "https") throw IllegalArgumentException("indirizzo")
          val c = u.openConnection() as HttpURLConnection
          c.connectTimeout = 8000; c.readTimeout = 8000; c.instanceFollowRedirects = true; c.useCaches = false
          c.setRequestProperty("User-Agent", "Safe")
          val h = JSONObject(headers); for (k in h.keys()) c.setRequestProperty(k, h.getString(k))
          val status = c.responseCode
          val s = if (status >= 400) c.errorStream else c.inputStream
          val buf = java.io.ByteArrayOutputStream(); val chunk = ByteArray(16384); var tooBig = false
          s?.use { while (true) { val n = it.read(chunk); if (n < 0) break; buf.write(chunk, 0, n); if (buf.size() > max) { tooBig = true; break } } }
          if (tooBig || c.url.protocol != "https") JSONObject().put("error", "servizio_esterno")
          else JSONObject().put("url", c.url.toString()).put("status", status).put("type", c.contentType ?: "").put("body", b64(buf.toByteArray()))
        } catch (e: IllegalArgumentException) { JSONObject().put("error", "indirizzo") } catch (_: Exception) { JSONObject().put("error", "servizio_esterno") }
        val arg = JSONObject.quote(res.toString())
        main.post { web?.evaluateJavascript("__fetched($cb, $arg)", null) }
      }
    }
  }

  companion object {
    const val BASE = "https://nucleo.safe.invalid"

    /** Divide un testo SQL nelle sue istruzioni: lo schema di Safe ne ha molte per volta, e SQLite le prepara una a una.
     *  Rispetta stringhe, nomi tra virgolette e commenti. (Safe non usa trigger, che hanno ; dentro BEGIN...END.) */
    fun splitSql(sql: String): List<String> {
      val out = ArrayList<String>(); val cur = StringBuilder(); var i = 0
      while (i < sql.length) {
        val ch = sql[i]
        when {
          ch == '\'' || ch == '"' || ch == '`' || ch == '[' -> {
            val close = if (ch == '[') ']' else ch
            cur.append(ch); i++
            while (i < sql.length) { cur.append(sql[i]); if (sql[i] == close) { if (close != ']' && i + 1 < sql.length && sql[i + 1] == close) { cur.append(sql[i + 1]); i += 2; continue }; break }; i++ }
          }
          ch == '-' && i + 1 < sql.length && sql[i + 1] == '-' -> { while (i < sql.length && sql[i] != '\n') i++ }
          ch == '/' && i + 1 < sql.length && sql[i + 1] == '*' -> { val e = sql.indexOf("*/", i + 2); i = if (e < 0) sql.length else e + 1 }
          ch == ';' -> { if (cur.isNotBlank()) out.add(cur.toString().trim()); cur.setLength(0) }
          else -> cur.append(ch)
        }
        i++
      }
      if (cur.isNotBlank()) out.add(cur.toString().trim())
      return out
    }
  }
}
