// La cartella sincronizzata su Android: quella scelta con il selettore di sistema (Syncthing, Nextcloud, Google Drive,
// Dropbox, una scheda SD...). Android non da' un percorso vero ma un "albero di documenti": qui lo si presenta al nucleo
// come una cartella sotto /@cartella, cosi' server/cartella.ts resta lo stesso di Mac, Windows e iPhone.
// Il nucleo lavora sempre sullo specchio (Specchio.kt); con l'app che fornisce la cartella parla solo il filo qui sotto.
package io.github.mvennarini.safe

import android.content.Context
import android.net.Uri
import android.provider.DocumentsContract
import android.provider.DocumentsContract.Document
import java.io.File
import java.io.FileNotFoundException
import java.security.MessageDigest
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/** wake: la cartella e' cambiata, il nucleo la riguardi. */
class Cartella(private val ctx: Context, private val tree: Uri, base: File, private val wake: () -> Unit) {
  private val home = File(base, MessageDigest.getInstance("SHA-256").digest(tree.toString().toByteArray()).take(12).joinToString("") { "%02x".format(it) })
  private val far = Documenti(ctx, tree)
  private val mirror: Specchio
  private val worker = Executors.newSingleThreadScheduledExecutor { r -> Thread(r, "safe-cartella").apply { isDaemon = true; priority = Thread.MIN_PRIORITY } }
  /** L'app e' davanti: solo allora si rilegge a intervalli. Quello che c'e' in coda parte comunque. */
  @Volatile var front = true
  @Volatile private var closed = false

  init {
    // le copie di cartelle scelte in passato non servono piu'
    base.listFiles()?.filter { it != home }?.forEach { it.deleteRecursively() }
    home.mkdirs(); mirror = Specchio(far, home) { if (!closed) wake() }
  }
  val ready get() = mirror.ready
  /** Il primo giro, poi uno ogni 30 secondi. first: quando il primo e' finito, bene o male. */
  fun open(first: () -> Unit) {
    worker.execute { step(); if (!closed) first() }
    worker.scheduleWithFixedDelay({ if (front || mirror.waiting()) step() }, 30, 30, TimeUnit.SECONDS)
  }
  private fun step() { if (closed) return; if (label.isEmpty()) runCatching { label = far.label(); File(home, "nome").writeText(label) }; mirror.step() }
  /** Rileggere presto: l'app torna davanti o c'e' qualcosa in coda. */
  fun poke(ms: Long = 200) { if (!closed) runCatching { worker.schedule({ step() }, ms, TimeUnit.MILLISECONDS) } }
  fun close() { closed = true; worker.shutdown() }

  /** Nome da mostrare: l'app che la fornisce e la cartella, per esempio "Syncthing › Safe". */
  @Volatile private var label = runCatching { File(home, "nome").readText() }.getOrDefault("")
  fun label() = label.ifEmpty { ctx.getString(R.string.folder) }

  private fun rel(p: String) = p.removePrefix(ROOT).trim('/')
  private fun <T> then(r: T): T { if (mirror.waiting()) later(); return r }
  /** Molte scritture di fila fanno un giro solo. */
  @Volatile private var due = false
  private fun later() { if (due || closed) return; due = true; runCatching { worker.schedule({ due = false; step() }, 500, TimeUnit.MILLISECONDS) } }

  fun exists(p: String) = mirror.exists(rel(p))
  fun read(p: String) = mirror.read(rel(p))
  fun children(p: String) = mirror.children(rel(p))
  fun stat(p: String) = mirror.stat(rel(p))
  fun mkdirs(p: String) = then(mirror.mkdirs(rel(p)))
  fun write(p: String, b: ByteArray, exclusive: Boolean) = then(mirror.write(rel(p), b, exclusive))
  fun rename(a: String, b: String) = then(mirror.rename(rel(a), rel(b)))
  fun remove(p: String) = then(mirror.remove(rel(p)))

  companion object { const val ROOT = "/@cartella" }
}

/** Le chiamate all'app che fornisce la cartella (Storage Access Framework). */
private class Documenti(private val ctx: Context, private val tree: Uri) : Lontano {
  private val cr = ctx.contentResolver
  private val cols = arrayOf(Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE, Document.COLUMN_SIZE, Document.COLUMN_LAST_MODIFIED)
  override val root: String = DocumentsContract.getTreeDocumentId(tree)
  private fun uri(id: String) = DocumentsContract.buildDocumentUriUsingTree(tree, id)
  private fun voce(c: android.database.Cursor) = c.getString(1)?.let { n -> Voce(c.getString(0), n, c.getString(2) == Document.MIME_TYPE_DIR, if (c.isNull(3)) 0 else c.getLong(3), if (c.isNull(4)) 0 else c.getLong(4)) }
  override fun list(id: String): List<Voce> {
    // il fornitore puo' rispondere subito con un elenco a meta' mentre chiede al suo servizio: si aspetta quello intero,
    // o gli altri file sembrerebbero spariti
    repeat(12) { all(id)?.let { return it }; Thread.sleep(1000) }
    throw java.io.IOException(ctx.getString(R.string.folder_loading))
  }
  private fun all(id: String): List<Voce>? {
    val out = ArrayList<Voce>()
    (cr.query(DocumentsContract.buildChildDocumentsUriUsingTree(tree, id), cols, null, null, null) ?: throw FileNotFoundException(id)).use { c ->
      c.extras?.getString(DocumentsContract.EXTRA_ERROR)?.let { throw java.io.IOException(it) }
      if (c.extras?.getBoolean(DocumentsContract.EXTRA_LOADING) == true) return null
      while (c.moveToNext()) voce(c)?.let { out += it }
    }
    return out
  }
  override fun stat(id: String): Voce? = try { (cr.query(uri(id), cols, null, null, null) ?: throw java.io.IOException("nessuna risposta")).use { if (it.moveToFirst()) voce(it) else null } } catch (_: FileNotFoundException) { null } catch (_: IllegalArgumentException) { null }
  override fun read(id: String): ByteArray = cr.openInputStream(uri(id))?.use { it.readBytes() } ?: throw FileNotFoundException(id)
  override fun create(parent: String, name: String, dir: Boolean): String = DocumentsContract.getDocumentId(DocumentsContract.createDocument(cr, uri(parent), if (dir) Document.MIME_TYPE_DIR else "application/json", name) ?: throw FileNotFoundException(name))
  override fun write(id: String, data: ByteArray) { cr.openOutputStream(uri(id), "wt")?.use { it.write(data) } ?: throw FileNotFoundException(id) }
  override fun delete(id: String) { DocumentsContract.deleteDocument(cr, uri(id)) }
  fun label(): String {
    val app = runCatching { ctx.packageManager.resolveContentProvider(tree.authority!!, 0)?.loadLabel(ctx.packageManager)?.toString() }.getOrNull()
    return listOfNotNull(app, stat(root)?.name).joinToString(" › ")
  }
}
