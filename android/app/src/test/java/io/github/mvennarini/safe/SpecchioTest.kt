package io.github.mvennarini.safe

import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import java.io.File
import java.io.IOException
import java.nio.file.Files

/** Lo specchio della cartella: il nucleo non aspetta mai la rete, e niente si perde quando qualcosa va storto. */
class SpecchioTest {
  /** Una cartella lontana finta: lenta, che puo' rompersi, e che come Drive permette due nomi uguali. */
  class Finta : Lontano {
    class D(val id: String, val parent: String, var name: String, val dir: Boolean, var data: ByteArray, var mtime: Long)
    val docs = LinkedHashMap<String, D>(); private var n = 0; private var clock = 1000L
    var slow = 0L; var down = false; var full = false; var calls = 0; var writes = 0
    override val root = "r"
    private fun net() { calls++; if (slow > 0) Thread.sleep(slow); if (down) throw IOException("senza rete") }
    private fun v(d: D) = Voce(d.id, d.name, d.dir, d.data.size.toLong(), d.mtime)
    fun add(parent: String, name: String, dir: Boolean, data: String = "") = "d${++n}".also { docs[it] = D(it, parent, name, dir, data.toByteArray(), ++clock) }
    fun edit(id: String, data: String) { docs[id]!!.let { it.data = data.toByteArray(); it.mtime = ++clock } }
    fun touch(id: String) { docs[id]!!.mtime = ++clock }
    fun at(parent: String, name: String) = docs.values.filter { it.parent == parent && it.name == name }
    override fun list(id: String): List<Voce> { net(); return docs.values.filter { it.parent == id }.map(::v) }
    override fun stat(id: String): Voce? { net(); return docs[id]?.let(::v) }
    override fun read(id: String): ByteArray { net(); return docs[id]?.data ?: throw IOException("sparito") }
    override fun create(parent: String, name: String, dir: Boolean): String { net(); return add(parent, name, dir) }
    override fun write(id: String, data: ByteArray) { net(); if (full) throw IOException("spazio finito"); writes++; docs[id]!!.let { it.data = data; it.mtime = ++clock } }
    override fun delete(id: String) { net(); docs.remove(id) }
  }
  private lateinit var far: Finta; private lateinit var home: File; private var woke = 0
  private fun open() = Specchio(far, home) { woke++ }
  private fun Specchio.text(p: String) = String(read(p))
  private fun Specchio.put(p: String, s: String) { val t = p.substringBeforeLast('/') + "/.x.tmp"; write(t, s.toByteArray()); rename(t, p) }
  @Before fun start() { far = Finta(); home = Files.createTempDirectory("specchio").toFile(); home.deleteOnExit(); woke = 0 }
  private fun vault(): Triple<String, String, Specchio> {
    far.add("r", "safe.json", false, "segno"); val voci = far.add("r", "voci", true); val a = far.add(voci, "a.json", false, "uno")
    return Triple(voci, a, open().also { it.step(); assertNull(it.error) })
  }

  @Test fun prima_di_leggere_la_cartella_non_si_scrive_niente() {
    far.add("r", "safe.json", false, "segno"); far.down = true; val s = open(); s.step()
    assertFalse(s.ready); assertFalse(s.exists("safe.json"))
    assertThrows(IOException::class.java) { s.write("safe.json", ByteArray(1)) }; assertThrows(IOException::class.java) { s.mkdirs("voci") }
    far.down = false; s.step(); assertTrue(s.ready); assertEquals("segno", s.text("safe.json")); assertTrue(woke > 0)
  }
  @Test fun il_nucleo_non_aspetta_mai_la_rete() {
    val (voci, _, s) = vault(); repeat(200) { far.add(voci, "v$it.json", false, "x$it") }; s.step(); far.slow = 50; val was = far.calls; val t = System.nanoTime()
    for ((n, _) in s.children("voci")) { s.stat("voci/$n"); s.read("voci/$n") }; s.put("voci/b.json", "due"); assertEquals("due", s.text("voci/b.json"))
    assertEquals(was, far.calls); assertTrue("${(System.nanoTime() - t) / 1000000} ms", System.nanoTime() - t < 1_500_000_000)
  }
  @Test fun le_scritture_arrivano_e_solo_i_file_cambiati_si_rileggono() {
    val (voci, a, s) = vault(); s.put("voci/a.json", "uno bis"); s.mkdirs("allegati"); s.put("allegati/f.json", "file"); s.step()
    assertEquals("uno bis", String(far.docs[a]!!.data)); val all = far.at("r", "allegati").single(); assertEquals("file", String(far.at(all.id, "f.json").single().data)); assertFalse(s.waiting())
    val c = far.calls; woke = 0; s.step(); assertEquals("solo gli elenchi", 3, far.calls - c); assertEquals(0, woke)
    far.edit(a, "tre"); far.add(voci, "c.json", false, "nuovo"); s.step(); assertEquals("tre", s.text("voci/a.json")); assertEquals("nuovo", s.text("voci/c.json")); assertEquals(1, woke)
    s.remove("voci/c.json"); assertFalse(s.exists("voci/c.json")); s.step(); assertTrue(far.at(voci, "c.json").isEmpty())
  }
  @Test fun chiusa_a_meta_riparte_dalla_coda() {
    val (voci, a, s) = vault(); far.down = true; s.put("voci/a.json", "mia"); s.put("voci/b.json", "nuova"); s.step(); assertEquals("senza rete", s.error)
    assertThrows(IOException::class.java) { s.children("voci") }
    val z = open(); assertTrue(z.ready); assertEquals("mia", z.text("voci/a.json")); assertEquals("nuova", z.text("voci/b.json")); assertTrue(z.waiting())
    far.down = false; z.step(); assertNull(z.error); assertEquals("mia", String(far.docs[a]!!.data)); assertEquals("nuova", String(far.at(voci, "b.json").single().data))
  }
  @Test fun cambiata_da_tutte_e_due_le_parti_restano_tutte_e_due() {
    val (voci, a, s) = vault(); far.edit(a, "sua"); s.put("voci/a.json", "mia"); s.step()
    assertEquals("sua", String(far.docs[a]!!.data)); assertEquals("mia", String(far.at(voci, "a 2.json").single().data))
    assertEquals(setOf("sua", "mia"), s.children("voci").map { s.text("voci/${it.first}") }.toSet()); assertFalse(s.waiting())
  }
  @Test fun cambia_solo_la_data_non_e_un_conflitto() {
    val (voci, a, s) = vault(); far.touch(a); s.put("voci/a.json", "mia"); s.step(); assertEquals("mia", String(far.docs[a]!!.data)); assertEquals(1, far.list(voci).size)
  }
  @Test fun eliminata_qui_ma_cambiata_altrove_resta() {
    val (_, a, s) = vault(); far.edit(a, "sua"); s.remove("voci/a.json"); s.step(); assertEquals("sua", s.text("voci/a.json"))
  }
  @Test fun spazio_finito_si_dice_e_poi_si_riprende_senza_doppioni() {
    val (voci, a, s) = vault(); far.full = true; s.put("voci/b.json", "nuova"); s.put("voci/a.json", "mia"); s.step(); s.step(); assertEquals("spazio finito", s.error); assertEquals("nuova", s.text("voci/b.json"))
    val z = open(); far.full = false; z.step(); assertNull(z.error); assertEquals("nuova", String(far.at(voci, "b.json").single().data)); assertEquals("mia", String(far.docs[a]!!.data)); assertEquals(2, far.list(voci).size)
  }
  @Test fun una_versione_nuova_mentre_si_scrive_la_vecchia() {
    val (_, a, s) = vault(); far.slow = 60; s.put("voci/a.json", "v1"); val t = Thread { s.step() }; t.start(); Thread.sleep(90); s.put("voci/a.json", "v2"); t.join(); far.slow = 0; s.step(); s.step()
    assertEquals("v2", String(far.docs[a]!!.data)); assertEquals("v2", s.text("voci/a.json")); assertFalse(s.waiting())
  }
  @Test fun due_file_con_lo_stesso_nome_si_vedono_tutti_e_due() {
    val (voci, _, s) = vault(); far.add(voci, "a.json", false, "gemello"); s.step(); assertEquals(setOf("uno", "gemello"), s.children("voci").map { s.text("voci/${it.first}") }.toSet()); assertTrue(s.children("voci").all { it.first.endsWith(".json") })
  }
  @Test fun il_segno_messo_da_un_altro_vale() {
    val s = open(); s.step(); s.write("safe.json", "mio".toByteArray()); far.add("r", "safe.json", false, "suo"); s.step(); assertEquals("suo", s.text("safe.json")); assertEquals(1, far.at("r", "safe.json").size)
  }
  @Test fun una_riga_a_meta_nella_coda_non_ferma_l_avvio() {
    val (_, _, s) = vault(); s.put("voci/b.json", "due"); File(home, "coda").appendBytes(byteArrayOf(0, 0, 1)); val z = open(); assertTrue(z.ready); assertEquals("due", z.text("voci/b.json"))
  }
}
