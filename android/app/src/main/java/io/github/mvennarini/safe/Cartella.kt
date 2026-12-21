// La cartella sincronizzata su Android: quella scelta con il selettore di sistema (Syncthing, Nextcloud, Google Drive,
// Dropbox, una scheda SD...). Android non da' un percorso vero ma un "albero di documenti": qui lo si presenta al nucleo
// come una cartella sotto /@cartella, cosi' server/cartella.ts resta lo stesso di Mac, Windows e iPhone.
// Il nucleo scrive ogni file in un .tmp e poi lo rinomina: qui il .tmp resta in memoria e la rinomina scrive il file vero,
// perche' non tutti i fornitori sanno rinominare o sostituire un file.
package io.github.mvennarini.safe

import android.content.Context
import android.net.Uri
import android.provider.DocumentsContract
import android.provider.DocumentsContract.Document
import java.io.FileNotFoundException
import java.util.concurrent.ConcurrentHashMap

class Cartella(private val ctx: Context, private val tree: Uri) {
  private val cr = ctx.contentResolver
  private val rootId = DocumentsContract.getTreeDocumentId(tree)
  private class Info(val id: String, val dir: Boolean, val size: Long, val mtime: Long)
  /** contenuto di ogni cartella gia' letta: percorso relativo -> nome -> info. Si rilegge dopo ogni scrittura o dopo 2 secondi. */
  private val lists = ConcurrentHashMap<String, Pair<Long, Map<String, Info>>>()
  private val pending = ConcurrentHashMap<String, ByteArray>()

  /** Nome da mostrare: l'app che la fornisce e la cartella, per esempio "Syncthing › Safe". */
  fun label(): String {
    val app = runCatching { ctx.packageManager.resolveContentProvider(tree.authority!!, 0)?.loadLabel(ctx.packageManager)?.toString() }.getOrNull()
    val name = runCatching { cr.query(DocumentsContract.buildDocumentUriUsingTree(tree, rootId), arrayOf(Document.COLUMN_DISPLAY_NAME), null, null, null)?.use { if (it.moveToFirst()) it.getString(0) else null } }.getOrNull()
    return listOfNotNull(app, name).joinToString(" › ").ifEmpty { ctx.getString(R.string.folder) }
  }
  /** Il permesso dato con il selettore c'e' ancora? (si perde se l'app che fornisce la cartella viene tolta) */
  fun usable() = runCatching { list("") ; true }.getOrDefault(false)

  private fun rel(p: String) = p.removePrefix(ROOT).trim('/')
  private fun parent(r: String) = r.substringBeforeLast('/', "")
  private fun name(r: String) = r.substringAfterLast('/')
  private fun docUri(id: String) = DocumentsContract.buildDocumentUriUsingTree(tree, id)

  private fun list(r: String): Map<String, Info> {
    lists[r]?.let { (t, m) -> if (System.currentTimeMillis() - t < 2000) return m }
    val id = if (r.isEmpty()) rootId else info(r)?.takeIf { it.dir }?.id ?: throw FileNotFoundException(r)
    val m = HashMap<String, Info>()
    cr.query(DocumentsContract.buildChildDocumentsUriUsingTree(tree, id), arrayOf(Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE, Document.COLUMN_SIZE, Document.COLUMN_LAST_MODIFIED), null, null, null)?.use { c ->
      while (c.moveToNext()) {
        val n = c.getString(1) ?: continue
        m[n] = Info(c.getString(0), c.getString(2) == Document.MIME_TYPE_DIR, if (c.isNull(3)) 0 else c.getLong(3), if (c.isNull(4)) 0 else c.getLong(4))
      }
    } ?: throw FileNotFoundException(r)
    lists[r] = System.currentTimeMillis() to m
    return m
  }
  private fun info(r: String): Info? = if (r.isEmpty()) Info(rootId, true, 0, 0) else runCatching { list(parent(r))[name(r)] }.getOrNull()
  private fun touched(r: String) { lists.remove(parent(r)); lists.remove(r) }

  fun exists(p: String) = pending.containsKey(rel(p)) || info(rel(p)) != null
  fun read(p: String): ByteArray {
    val r = rel(p); pending[r]?.let { return it }
    val i = info(r) ?: throw FileNotFoundException(p)
    return cr.openInputStream(docUri(i.id))?.use { it.readBytes() } ?: throw FileNotFoundException(p)
  }
  fun children(p: String): List<Pair<String, Boolean>> = list(rel(p)).map { (n, i) -> n to i.dir }
  fun stat(p: String): Triple<Boolean, Long, Long> {
    val r = rel(p); pending[r]?.let { return Triple(false, it.size.toLong(), System.currentTimeMillis()) }
    val i = info(r) ?: throw FileNotFoundException(p)
    // senza data di modifica (qualche fornitore non la da') la dimensione da sola non basta: si usa l'id, che cambia se il file e' sostituito
    return Triple(i.dir, i.size, if (i.mtime > 0) i.mtime else i.id.hashCode().toLong())
  }
  fun mkdirs(p: String) {
    var cur = ""
    for (seg in rel(p).split('/').filter { it.isNotEmpty() }) {
      val next = if (cur.isEmpty()) seg else "$cur/$seg"
      val i = info(next)
      if (i == null) { DocumentsContract.createDocument(cr, docUri(info(cur)!!.id), Document.MIME_TYPE_DIR, seg) ?: throw FileNotFoundException(next); touched(next) }
      else if (!i.dir) throw FileNotFoundException("$next non è una cartella")
      cur = next
    }
  }
  fun write(p: String, b: ByteArray, exclusive: Boolean) {
    val r = rel(p)
    if (name(r).startsWith(".") && name(r).endsWith(".tmp")) { pending[r] = b; return }
    if (exclusive && info(r) != null) throw IllegalStateException("EEXIST")
    put(r, b)
  }
  private fun put(r: String, b: ByteArray) {
    val i = info(r)
    val uri = if (i != null) docUri(i.id) else (DocumentsContract.createDocument(cr, docUri(info(parent(r))?.id ?: throw FileNotFoundException(parent(r))), "application/json", name(r)) ?: throw FileNotFoundException(r))
    cr.openOutputStream(uri, "wt")?.use { it.write(b) } ?: throw FileNotFoundException(r)
    touched(r)
  }
  fun rename(a: String, b: String) {
    val ra = rel(a); val rb = rel(b)
    val data = pending.remove(ra) ?: read(a).also { remove(a) }
    put(rb, data)
  }
  fun remove(p: String) {
    val r = rel(p); if (pending.remove(r) != null) return
    val i = info(r) ?: throw FileNotFoundException(p)
    DocumentsContract.deleteDocument(cr, docUri(i.id)); touched(r)
  }

  companion object { const val ROOT = "/@cartella" }
}
