// Solo nelle build di prova: un modulo di accesso qualunque, come quello di un'altra app, per provare il riempimento.
// Il servizio salta le schermate di Safe, ma non questa.
package io.github.mvennarini.safe

import android.app.Activity
import android.os.Bundle
import android.text.InputType
import android.view.View
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout

class ProvaAccesso : Activity() {
  override fun onCreate(b: Bundle?) {
    super.onCreate(b)
    val l = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(48, 420, 48, 48) }
    l.addView(EditText(this).apply { id = 1; hint = "Email"; setAutofillHints(View.AUTOFILL_HINT_USERNAME); inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS })
    l.addView(EditText(this).apply { id = 2; hint = "Password"; setAutofillHints(View.AUTOFILL_HINT_PASSWORD); inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD })
    l.addView(Button(this).apply { text = "Entra"; setOnClickListener { finish() } })
    setContentView(l)
  }
}
