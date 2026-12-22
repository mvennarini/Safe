// Di chi e' un dominio: le stesse prove di web ed estensione (test/siti-prove.json). Si lanciano con: ./gradlew testDebugUnitTest
package io.github.mvennarini.safe

import groovy.json.JsonSlurper
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.io.File

class SitiTest {
  private val root = File("../..")
  @Suppress("UNCHECKED_CAST") private val p = JsonSlurper().parse(File(root, "test/siti-prove.json")) as Map<String, List<List<String?>>>
  @Before fun suffissi() = Riempimento.load(File(root, "nativa/suffissi.txt").readLines())
  private fun voce(vararg s: String, http: List<String> = emptyList()) = Credenziale("1", "", "", "", s.toList(), http)

  @Test fun proprietari() { for ((h, r) in p["proprietario"]!!) assertEquals(h, r, Riempimento.owner(h!!)) }
  @Test fun diversi() { for ((a, b) in p["diversi"]!!) { assertFalse("$a $b", Riempimento.sameSite(a!!, b!!)); assertFalse("$b $a", Riempimento.sameSite(b, a)) } }
  @Test fun uguali() { for ((a, b) in p["uguali"]!!) assertTrue("$a $b", Riempimento.sameSite(a!!, b!!)) }
  @Test fun punteggi() {
    assertEquals(2, Riempimento.score(voce("esempio.it"), "esempio.it", "com.android.chrome"))
    assertEquals("https su http", 0, Riempimento.score(voce("esempio.it"), "esempio.it", null, true))
    assertEquals(2, Riempimento.score(voce("esempio.it", http = listOf("esempio.it")), "esempio.it", null, true))
    assertEquals("un pacchetto col nome giusto e' solo probabile", 1, Riempimento.score(voce("esempio.it"), null, "com.esempio.finta"))
    assertEquals(2, Riempimento.score(voce("androidapp://it.esempio.app"), null, "it.esempio.app"))
  }
}
