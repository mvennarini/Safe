// L'app con un server Safe di casa. Le pagine arrivano dall'app, sempre le stesse: non dal server, che cosi' non puo'
// cambiare il codice che legge la password. Le chiamate /api passano da qui al server vero (come Proxy.swift su iPhone).
// Il cookie della sessione resta in un file dell'app, mai nella vista web.
package io.github.mvennarini.safe

import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

class Proxy(private val remote: String, data: File) {
  private val jarFile = File(data, "sessione")
  private val name = if (remote.startsWith("https:")) "__Host-safe" else "safe"
  @Volatile private var jar = runCatching { jarFile.readText().trim() }.getOrDefault("")
  private fun keep(v: String) { jar = v; jarFile.writeText(v) }

  fun handle(req: HttpRequest, reply: Reply) {
    thread(name = "safe-ponte", isDaemon = true) {
      var c: HttpURLConnection? = null
      try {
        c = URL(remote.trimEnd('/') + req.path).openConnection() as HttpURLConnection
        val conn = c
        reply.onClose = { runCatching { conn.disconnect() } }
        conn.requestMethod = req.method
        conn.instanceFollowRedirects = false // il server di Safe non ne fa, e uno inatteso porterebbe il cookie altrove
        conn.useCaches = false
        conn.connectTimeout = 15000
        conn.readTimeout = if (req.path.startsWith("/api/live")) 0 else 300000
        conn.setRequestProperty("User-Agent", "Safe per Android")
        conn.setRequestProperty("Accept", req.headers["accept"] ?: "*/*")
        req.headers["content-type"]?.let { conn.setRequestProperty("Content-Type", it) }
        if (req.method != "GET") conn.setRequestProperty("Origin", remote.trimEnd('/')) // il server controlla che le scritture arrivino dal suo indirizzo
        val j = jar; if (j.isNotEmpty()) conn.setRequestProperty("Cookie", "$name=$j")
        if (req.body.isNotEmpty() || req.method in setOf("POST", "PUT", "PATCH")) { conn.doOutput = true; conn.setFixedLengthStreamingMode(req.body.size); conn.outputStream.use { it.write(req.body) } }
        val status = conn.responseCode
        for ((k, vs) in conn.headerFields) if (k != null && k.equals("set-cookie", true)) for (v in vs) {
          if (!v.startsWith("$name=")) continue
          val value = v.substring(name.length + 1).substringBefore(';')
          keep(if (v.lowercase().contains("max-age=0") || value.isEmpty()) "" else value)
        }
        val out = HashMap(BASE_HEADERS)
        out.putAll(onlyData(conn.getHeaderField("Content-Type"))); conn.getHeaderField("Cache-Control")?.let { out["Cache-Control"] = it }
        reply.head(status, out)
        val s = if (status >= 400) conn.errorStream else conn.inputStream
        if (s == null) { reply.end(); return@thread }
        s.use { val b = ByteArray(16384); while (true) { val n = it.read(b); if (n < 0) break; reply.data(b.copyOf(n)) } }
        reply.end()
      } catch (_: Exception) {
        reply.fail(502) // per l'app e' come essere offline: legge la sua copia e riprova
      } finally { runCatching { c?.disconnect() } }
    }
  }

  companion object {
    /** Dal server solo dati, mai pagine o programmi: avrebbero la stessa origine delle pagine di Safe (come onlyData in server/ponte.ts). */
    fun onlyData(type: String?): Map<String, String> {
      val t = (type ?: "").substringBefore(';').trim().lowercase()
      if (t == "application/json" || t == "text/event-stream") return mapOf("Content-Type" to "$t; charset=utf-8")
      val image = t in setOf("image/png", "image/jpeg", "image/gif", "image/webp", "image/x-icon", "image/vnd.microsoft.icon")
      return mapOf("Content-Type" to if (image) t else "application/octet-stream", "Content-Disposition" to "attachment")
    }
    /** Le stesse intestazioni di server/http.ts headers(false). */
    val BASE_HEADERS: Map<String, String> = mapOf(
      "Content-Security-Policy" to listOf("default-src 'none'", "script-src 'self' 'wasm-unsafe-eval'", "style-src 'self'", "font-src 'self'", "img-src 'self' data: blob:", "connect-src 'self'", "worker-src 'self'", "manifest-src 'self'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'", "require-trusted-types-for 'script'", "trusted-types safe").joinToString("; "),
      "X-Content-Type-Options" to "nosniff", "X-Frame-Options" to "DENY", "Referrer-Policy" to "no-referrer", "Cross-Origin-Opener-Policy" to "same-origin", "Cross-Origin-Resource-Policy" to "same-origin", "Cross-Origin-Embedder-Policy" to "require-corp",
    )
  }
}
