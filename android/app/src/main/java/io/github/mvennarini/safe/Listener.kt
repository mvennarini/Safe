// Un server HTTP minimo su 127.0.0.1 per la vista web dell'app: http://127.0.0.1 e' un'origine sicura per Chromium, e la
// pagina ha cosi' crittografia, IndexedDB e lavoratori come nel browser. Una richiesta per connessione.
// Ogni richiesta deve portare il gettone dell'app nel cookie: lo controlla serve() nel nucleo, o il ponte (Proxy).
package io.github.mvennarini.safe

import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.io.OutputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.atomic.AtomicInteger
import kotlin.concurrent.thread

class HttpRequest(val id: Int, val method: String, val path: String, val headers: Map<String, String>, val body: ByteArray)

class Reply(private val sock: Socket) {
  private val out: OutputStream = sock.getOutputStream()
  private var headSent = false
  private var done = false
  private var pending: Pair<Int, Map<String, String>>? = null
  @Volatile var onClose: (() -> Unit)? = null

  private fun headBytes(status: Int, h: Map<String, String>, length: Int?): ByteArray {
    val sb = StringBuilder("HTTP/1.1 $status ${reason(status)}\r\n")
    for ((k, v) in h) if (k.lowercase() !in setOf("content-length", "connection", "transfer-encoding")) sb.append(k).append(": ").append(v.replace("\r", "").replace("\n", "")).append("\r\n")
    if (length != null) sb.append("Content-Length: ").append(length).append("\r\n")
    sb.append("Connection: close\r\n\r\n")
    return sb.toString().toByteArray()
  }
  @Synchronized fun head(status: Int, h: Map<String, String>) { if (!headSent && !done) pending = status to h }
  @Synchronized fun data(d: ByteArray) {
    if (done) return
    try {
      pending?.let { out.write(headBytes(it.first, it.second, null)); pending = null; headSent = true }
      if (d.isNotEmpty()) out.write(d)
      out.flush()
    } catch (_: Exception) { cancel() }
  }
  @Synchronized fun end(d: ByteArray = ByteArray(0)) {
    if (done) return
    done = true
    try {
      val p = pending
      when {
        p != null -> { out.write(headBytes(p.first, p.second, d.size)); out.write(d); pending = null; headSent = true }
        !headSent -> { out.write(headBytes(200, emptyMap(), d.size)); out.write(d); headSent = true }
        else -> out.write(d)
      }
      out.flush()
    } catch (_: Exception) {}
    try { sock.shutdownOutput() } catch (_: Exception) {}
    try { sock.close() } catch (_: Exception) {}
  }
  fun fail(status: Int) { head(status, mapOf("Content-Type" to "text/plain")); end() }
  fun cancel() { done = true; try { sock.close() } catch (_: Exception) {} }

  companion object {
    fun reason(s: Int) = when (s) { 200 -> "OK"; 204 -> "No Content"; 304 -> "Not Modified"; 400 -> "Bad Request"; 401 -> "Unauthorized"; 403 -> "Forbidden"; 404 -> "Not Found"; 405 -> "Method Not Allowed"; 409 -> "Conflict"; 413 -> "Payload Too Large"; 429 -> "Too Many Requests"; 500 -> "Internal Server Error"; 502 -> "Bad Gateway"; 503 -> "Service Unavailable"; else -> "Status" }
  }
}

class Listener(val port: Int, private val handle: (HttpRequest, Reply) -> Unit) {
  private var server: ServerSocket? = null
  private val next = AtomicInteger(1)
  val running get() = server?.isClosed == false

  /** Torna quando ascolta, o con l'errore (per esempio la porta occupata). */
  fun start() {
    val s = ServerSocket()
    s.reuseAddress = true
    s.bind(java.net.InetSocketAddress(InetAddress.getByName("127.0.0.1"), port), 64)
    server = s
    thread(name = "safe-rete", isDaemon = true) {
      while (!s.isClosed) {
        val c = try { s.accept() } catch (_: Exception) { break }
        thread(name = "safe-conn", isDaemon = true) { serve(c) }
      }
    }
  }
  fun stop() { try { server?.close() } catch (_: Exception) {}; server = null }

  private fun serve(c: Socket) {
    try {
      // solo dal telefono stesso
      if (!c.inetAddress.isLoopbackAddress) { c.close(); return }
      c.soTimeout = 15000
      val inp = c.getInputStream()
      val head = readHead(inp) ?: run { c.close(); return }
      val lines = head.split("\r\n")
      val first = lines[0].split(" ")
      if (first.size < 2) { c.close(); return }
      val h = HashMap<String, String>()
      for (line in lines.drop(1)) {
        val i = line.indexOf(':'); if (i <= 0) continue
        val k = line.substring(0, i).trim().lowercase(); val v = line.substring(i + 1).trim()
        h[k] = h[k]?.let { it + (if (k == "cookie") "; " else ", ") + v } ?: v
      }
      val need = h["content-length"]?.toIntOrNull() ?: 0
      val r = Reply(c)
      if (need < 0 || need > MAX) { r.fail(413); return }
      val body = ByteArray(need); var got = 0
      while (got < need) { val n = inp.read(body, got, need - got); if (n < 0) { c.close(); return }; got += n }
      handle(HttpRequest(next.getAndIncrement(), first[0], first[1], h, body), r)
      // la connessione resta aperta finche' la risposta non finisce (o la pagina non la chiude, come per /api/live)
      c.soTimeout = 0
      try { while (inp.read() >= 0) { /* niente altro arriva su questa connessione */ } } catch (_: Exception) {}
      r.onClose?.invoke()
    } catch (_: Exception) { try { c.close() } catch (_: Exception) {} }
  }

  private fun readHead(inp: InputStream): String? {
    val buf = ByteArrayOutputStream(); var last = 0
    while (true) {
      val b = inp.read(); if (b < 0) return null
      buf.write(b); last = (last shl 8) or b
      if (last == 0x0d0a0d0a) return buf.toString(Charsets.UTF_8.name()).dropLast(4)
      if (buf.size() > 32 * 1024) return null
    }
  }

  companion object { const val MAX = 40 * 1024 * 1024 }
}
