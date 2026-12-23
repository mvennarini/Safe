// Lo specchio della cartella sincronizzata. Il nucleo legge e scrive file in modo sincrono, e su Android divide il motore con la
// pagina: se la cartella sta su Google Drive ogni lettura passa da internet, e intanto l'app restava ferma (23/12/2026, il telefono
// della mamma di Michele). Qui il nucleo trova sempre una copia sul telefono; con la cartella vera parla un filo a parte (step).
// - le letture vengono dall'ultima fotografia della cartella (snap), piu' le scritture non ancora partite (queue);
// - una scrittura va prima in coda su disco, poi nella cartella: se l'app si chiude a meta' riparte da li';
// - se intanto il file e' cambiato nella cartella non lo si copre: la nostra versione va accanto, e il nucleo (server/cartella.ts)
//   le riunisce come fa con le copie create da iCloud e Drive;
// - se la cartella non risponde lo si dice al nucleo, che non prende decisioni su dati vecchi.
// Niente classi di Android qui dentro: si prova con SpecchioTest.
package io.github.mvennarini.safe

import java.io.DataInputStream
import java.io.DataOutputStream
import java.io.File
import java.io.FileNotFoundException
import java.io.IOException
import java.util.UUID

/** Un documento della cartella vera. mtime 0: il fornitore non lo dice. */
class Voce(val id: String, val name: String, val dir: Boolean, val size: Long, val mtime: Long)
/** La cartella vera: ogni chiamata puo' passare da internet. */
interface Lontano {
  val root: String
  fun list(id: String): List<Voce>
  fun stat(id: String): Voce?
  fun read(id: String): ByteArray
  fun create(parent: String, name: String, dir: Boolean): String
  fun write(id: String, data: ByteArray)
  fun delete(id: String)
}

class Specchio(private val far: Lontano, private val home: File, private val changed: () -> Unit = {}) {
  /** Un file o una cartella nell'ultima fotografia; key e' il nome del suo contenuto in home/c, vuoto se non si e' riusciti a leggerlo. */
  private class Nodo(val id: String, val dir: Boolean, val size: Long, val mtime: Long, val key: String) { fun same(v: Voce) = id == v.id && size == v.size && mtime == v.mtime }
  private enum class Che { SCRIVI, TOGLI, CARTELLA }
  private class Op(val seq: Long, val what: Che, val path: String, @Volatile var base: Nodo?, val key: String, val size: Long, val at: Long)

  private val lock = Any()
  private var snap: Map<String, Nodo> = emptyMap()
  private val queue = LinkedHashMap<String, Op>()
  private val drafts = HashMap<String, ByteArray>()
  private var seq = 0L
  private val bodies = File(home, "c"); private val state = File(home, "stato"); private val log = File(home, "coda")
  /** La cartella e' stata letta almeno una volta (anche in un avvio precedente). */
  @Volatile var ready = false; private set
  @Volatile var error: String? = null; private set

  init { bodies.mkdirs(); runCatching { load() }.onFailure { snap = emptyMap(); queue.clear(); ready = false } }

  // ---------- per il nucleo: mai la rete ----------
  private fun parent(p: String) = p.substringBeforeLast('/', "")
  private fun name(p: String) = p.substringAfterLast('/')
  private fun must() { if (!ready) throw IOException("la cartella non è ancora stata letta") }
  private fun node(p: String): Nodo? {
    if (p.isEmpty()) return Nodo(far.root, true, 0, 0, "")
    val o = queue[p] ?: return snap[p]
    return when (o.what) { Che.TOGLI -> null; Che.CARTELLA -> Nodo("", true, 0, 0, ""); Che.SCRIVI -> Nodo("", false, o.size, o.at, o.key) }
  }
  fun exists(p: String) = synchronized(lock) { ready && (drafts.containsKey(p) || node(p) != null) }
  fun read(p: String): ByteArray = synchronized(lock) {
    must(); drafts[p]?.let { return it }
    val n = node(p) ?: throw FileNotFoundException(p)
    if (n.key.isEmpty()) throw IOException("non ancora scaricato: $p")
    File(bodies, n.key).readBytes()
  }
  fun children(p: String): List<Pair<String, Boolean>> = synchronized(lock) {
    must(); error?.let { throw IOException(it) }
    if (node(p)?.dir != true) throw FileNotFoundException(p)
    (snap.keys + queue.keys).filter { it.isNotEmpty() && parent(it) == p }.mapNotNull { k -> node(k)?.let { name(k) to it.dir } }
  }
  /** cartella?, grandezza, data. Senza data si usa l'identita' del documento, che cambia se il file e' sostituito. */
  fun stat(p: String): Triple<Boolean, Long, Long> = synchronized(lock) {
    must(); drafts[p]?.let { return Triple(false, it.size.toLong(), System.currentTimeMillis()) }
    val n = node(p) ?: throw FileNotFoundException(p)
    Triple(n.dir, n.size, if (n.mtime > 0) n.mtime else n.id.hashCode().toLong())
  }
  fun mkdirs(p: String) = synchronized(lock) {
    must(); var cur = ""
    for (seg in p.split('/').filter { it.isNotEmpty() }) {
      cur = if (cur.isEmpty()) seg else "$cur/$seg"; val n = node(cur)
      if (n == null) put(Che.CARTELLA, cur, null) else if (!n.dir) throw IOException("$cur non è una cartella")
    }
  }
  fun write(p: String, b: ByteArray, exclusive: Boolean = false) = synchronized(lock) {
    must()
    if (name(p).startsWith(".") && name(p).endsWith(".tmp")) { drafts[p] = b; return@synchronized }
    if (exclusive && node(p) != null) throw IllegalStateException("EEXIST")
    if (node(parent(p))?.dir != true) throw FileNotFoundException(parent(p))
    put(Che.SCRIVI, p, b)
  }
  fun rename(a: String, b: String) = synchronized(lock) { val d = drafts.remove(a) ?: read(a).also { remove(a) }; write(b, d) }
  fun remove(p: String) = synchronized(lock) {
    must(); if (drafts.remove(p) != null) return@synchronized
    if (node(p) == null) throw FileNotFoundException(p)
    put(Che.TOGLI, p, null)
  }
  private fun put(what: Che, p: String, b: ByteArray?) {
    val key = if (b == null) "" else body(b); val old = queue[p]
    val o = Op(++seq, what, p, if (old != null) old.base else snap[p], key, b?.size?.toLong() ?: 0, System.currentTimeMillis())
    note(o); queue[p] = o
  }
  private fun body(b: ByteArray): String { val k = UUID.randomUUID().toString(); File(bodies, k).let { f -> f.outputStream().use { it.write(b); it.fd.sync() } }; return k }
  fun waiting() = synchronized(lock) { queue.isNotEmpty() }

  // ---------- con la cartella vera: solo da un filo a parte ----------
  /** Un giro: porta fuori la coda e rilegge la cartella. */
  fun step() {
    val was = error; var moved = false
    try { flush(); moved = scan(); error = null }
    catch (e: Exception) { error = e.message ?: e.javaClass.simpleName }
    if (moved || was != error) changed()
  }

  private fun flush() {
    val ops = synchronized(lock) { queue.values.sortedBy { it.seq } }
    for (o in ops) {
      if (synchronized(lock) { queue[o.path] !== o }) continue // intanto e' arrivata una versione piu' nuova: tocca a lei
      when (o.what) {
        Che.CARTELLA -> {
          val up = above(o.path); val there = far.list(up).firstOrNull { it.dir && it.name == name(o.path) }
          done(o, Nodo(there?.id ?: far.create(up, name(o.path), true), true, 0, 0, ""))
        }
        Che.TOGLI -> { val b = o.base; if (b != null && b.id.isNotEmpty()) { val now = far.stat(b.id); if (now != null && (b.same(now) || unchanged(b))) far.delete(b.id) }; done(o, null) }
        Che.SCRIVI -> send(o)
      }
    }
  }
  private fun above(p: String): String { val u = parent(p); return if (u.isEmpty()) far.root else synchronized(lock) { snap[u] }?.id ?: throw IOException("manca la cartella $u") }
  /** Data o grandezza diverse ma stesso contenuto: Drive ritocca la data quando finisce di caricare, non e' una modifica. */
  private fun unchanged(b: Nodo) = b.key.isNotEmpty() && File(bodies, b.key).let { it.exists() && far.read(b.id).contentEquals(it.readBytes()) }
  private fun send(o: Op) {
    val data = File(bodies, o.key).readBytes(); val up = above(o.path); val b = o.base; var id: String? = null
    val now = if (b == null) null else far.stat(b.id)
    if (b != null && now != null) { if (b.same(now) || unchanged(b)) id = b.id }
    val clash = if (b != null) now != null && id == null else far.list(up).any { it.name == name(o.path) }
    // il segno della cartella messo intanto da un altro dispositivo: vale il suo
    if (clash && name(o.path) == "safe.json") return done(o, synchronized(lock) { snap[o.path] })
    var fresh = false
    if (id == null) {
      id = far.create(up, if (clash) name(o.path).removeSuffix(".json") + " 2.json" else name(o.path), false); fresh = true
      // il documento vuoto e' gia' nostro: se la scrittura si interrompe si riprende da questo, senza farne un altro
      if (!clash) hold(o, id, ByteArray(0))
    }
    try { far.write(id, data) } catch (e: Exception) {
      if (fresh && clash) runCatching { far.delete(id) } // si rifara' da capo
      else runCatching { hold(o, id, far.read(id)) }
      throw e
    }
    val s = far.stat(id) ?: throw IOException("scritto ma non si trova: ${o.path}")
    done(o, if (clash) synchronized(lock) { snap[o.path] } else Nodo(s.id, false, s.size, s.mtime, o.key))
  }
  private fun hold(o: Op, id: String, content: ByteArray) { val s = far.stat(id) ?: return; synchronized(lock) { val n = Nodo(id, false, s.size, s.mtime, body(content)); o.base = n; queue[o.path]?.let { if (it !== o) it.base = n }; save() } }
  private fun done(o: Op, n: Nodo?) = synchronized(lock) {
    snap = if (n == null) snap - o.path else snap + (o.path to n)
    val cur = queue[o.path]; if (cur === o) queue.remove(o.path) else cur?.base = n
    save()
  }

  private fun scan(): Boolean {
    val old = synchronized(lock) { snap }; val next = HashMap<String, Nodo>()
    fun walk(id: String, at: String, depth: Int) {
      for (v in far.list(id).sortedBy { it.id }) {
        // Drive permette due file con lo stesso nome: il secondo prende un nome suo, o non si vedrebbe mai
        var n = v.name; if (next.containsKey(join(at, n))) n = n.removeSuffix(".json") + " ~" + Integer.toHexString(v.id.hashCode()) + if (n.endsWith(".json")) ".json" else ""
        val p = join(at, n)
        if (v.dir) { next[p] = Nodo(v.id, true, 0, 0, ""); if (v.name in KINDS && depth < 2 || v.name == "Safe" && depth == 0) walk(v.id, p, depth + 1); continue }
        val ours = v.name == "safe.json" || (name(at) in KINDS && v.name.endsWith(".json") && !v.name.startsWith("."))
        val was = old[p]
        next[p] = if (!ours) Nodo(v.id, false, v.size, v.mtime, "")
          else if (was != null && was.same(v) && was.key.isNotEmpty() && File(bodies, was.key).exists()) was
          else Nodo(v.id, false, v.size, v.mtime, try { body(far.read(v.id)) } catch (_: Exception) { "" })
      }
    }
    walk(far.root, "", 0)
    val moved = !ready || next.size != old.size || next.any { (p, n) -> old[p].let { it == null || it.dir != n.dir || it.key != n.key } }
    synchronized(lock) {
      snap = next; ready = true; save()
      val used = (snap.values.map { it.key } + queue.values.flatMap { listOf(it.key, it.base?.key ?: "") }).toSet()
      bodies.list()?.filter { it !in used }?.forEach { File(bodies, it).delete() }
    }
    return moved
  }
  private fun join(a: String, b: String) = if (a.isEmpty()) b else "$a/$b"

  // ---------- su disco ----------
  // "stato": fotografia e coda insieme, sostituito tutto intero. "coda": le operazioni arrivate dopo, una riga per volta, cosi'
  // salvare tante voci di fila non riscrive ogni volta tutto.
  private fun DataOutputStream.nodo(n: Nodo) { writeUTF(n.id); writeBoolean(n.dir); writeLong(n.size); writeLong(n.mtime); writeUTF(n.key) }
  private fun DataInputStream.nodo() = Nodo(readUTF(), readBoolean(), readLong(), readLong(), readUTF())
  private fun DataOutputStream.op(q: Op) { writeLong(q.seq); writeUTF(q.what.name); writeUTF(q.path); val b = q.base; writeBoolean(b != null); if (b != null) nodo(b); writeUTF(q.key); writeLong(q.size); writeLong(q.at) }
  private fun DataInputStream.op() = Op(readLong(), Che.valueOf(readUTF()), readUTF(), if (readBoolean()) nodo() else null, readUTF(), readLong(), readLong())
  private fun note(o: Op) { java.io.FileOutputStream(log, true).use { f -> val b = java.io.ByteArrayOutputStream(); DataOutputStream(b).op(o); val d = DataOutputStream(f.buffered()); d.writeInt(b.size()); d.write(b.toByteArray()); d.flush(); f.fd.sync() } }
  private fun save() {
    val tmp = File(home, "stato.tmp")
    java.io.FileOutputStream(tmp).use { f ->
      val o = DataOutputStream(f.buffered()); o.writeInt(1); o.writeUTF(far.root); o.writeLong(seq)
      o.writeInt(snap.size); for ((p, n) in snap) { o.writeUTF(p); o.nodo(n) }
      o.writeInt(queue.size); for (q in queue.values) o.op(q)
      o.flush(); f.fd.sync()
    }
    if (!tmp.renameTo(state)) throw IOException("stato non salvato")
    log.delete()
  }
  private fun load() {
    if (!state.exists()) return
    DataInputStream(state.inputStream().buffered()).use { i ->
      if (i.readInt() != 1 || i.readUTF() != far.root) return
      seq = i.readLong(); val m = HashMap<String, Nodo>(); repeat(i.readInt()) { val p = i.readUTF(); m[p] = i.nodo() }; snap = m
      repeat(i.readInt()) { val o = i.op(); queue[o.path] = o }
    }
    val from = seq
    if (log.exists()) DataInputStream(log.inputStream().buffered()).use { i ->
      // l'ultima riga puo' essere a meta', se il telefono si e' spento: quell'operazione non era ancora confermata al nucleo
      try { while (true) { val b = ByteArray(i.readInt()); i.readFully(b); val o = DataInputStream(b.inputStream()).op(); if (o.seq > from) { queue[o.path] = o; seq = maxOf(seq, o.seq) } } } catch (_: java.io.EOFException) { }
    }
    ready = true
  }

  companion object { val KINDS = setOf("persona", "casseforti", "voci", "allegati") }
}
