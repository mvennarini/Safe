// Le scelte dell'app, nelle preferenze. Nessun segreto qui: modalita', cartella e indirizzo del server.
package io.github.mvennarini.safe

import android.content.Context
import java.io.File

enum class Mode(val key: String) { LOCALE("locale"), SERVER("server") }

class Settings(private val ctx: Context) {
  private val p = ctx.getSharedPreferences("safe", Context.MODE_PRIVATE)
  var mode: Mode?
    get() = Mode.entries.firstOrNull { it.key == p.getString("modo", null) }
    set(v) { p.edit().putString("modo", v?.key).apply() }
  /** La cartella sincronizzata scelta con il selettore di Android (l'indirizzo dell'albero di documenti). */
  var folder: String?
    get() = p.getString("cartella", null)
    set(v) { p.edit().putString("cartella", v).apply() }
  var server: String?
    get() = p.getString("server", null)
    set(v) { p.edit().putString("server", v).apply() }

  /** Ogni modalita' ha la sua porta: la vista web tiene i dati per indirizzo, e non si mescolano. */
  fun port(m: Mode) = if (m == Mode.LOCALE) 47233 else 47234
  fun data(m: Mode): File = File(ctx.filesDir, "Safe/${m.key}").apply { mkdirs() }
}
