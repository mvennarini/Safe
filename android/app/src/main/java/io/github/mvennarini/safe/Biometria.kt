// L'impronta: la chiave dell'account di Safe si chiude con una coppia di chiavi RSA che vive nel chip sicuro del telefono
// (Android Keystore). La parte pubblica chiude senza chiedere nulla; la parte privata apre solo dopo l'impronta (classe
// "forte") e smette di valere se se ne registra una nuova: allora si torna alla password, come su iPhone e Mac.
// Sul disco resta solo la scatola cifrata, inutile senza il chip di questo telefono.
package io.github.mvennarini.safe

import android.app.Activity
import android.hardware.biometrics.BiometricManager
import android.hardware.biometrics.BiometricPrompt
import android.os.CancellationSignal
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONObject
import java.io.File
import java.security.KeyFactory
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.PrivateKey
import java.security.spec.MGF1ParameterSpec
import java.security.spec.X509EncodedKeySpec
import javax.crypto.Cipher
import javax.crypto.spec.OAEPParameterSpec
import javax.crypto.spec.PSource

class Biometria(private val act: Activity, private val settings: Settings) {
  private val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
  // il Keystore accetta OAEP solo con MGF1 su SHA-1 (l'hash del messaggio resta SHA-256)
  private val oaep = OAEPParameterSpec("SHA-256", "MGF1", MGF1ParameterSpec.SHA1, PSource.PSpecified.DEFAULT)

  val available: Boolean get() = act.getSystemService(BiometricManager::class.java)?.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG) == BiometricManager.BIOMETRIC_SUCCESS

  private fun alias(m: Mode) = "safe-impronta-${m.key}"
  private fun file(m: Mode) = File(settings.data(m), "biometria.json")
  private fun stored(m: Mode): JSONObject = runCatching { JSONObject(file(m).readText()) }.getOrDefault(JSONObject())

  fun has(m: Mode, user: String) = stored(m).has(user) && ks.containsAlias(alias(m))

  /** Non chiede l'impronta: si chiude con la parte pubblica. */
  fun save(m: Mode, user: String, account: ByteArray) {
    val a = alias(m)
    if (!ks.containsAlias(a)) {
      val g = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_RSA, "AndroidKeyStore")
      g.initialize(KeyGenParameterSpec.Builder(a, KeyProperties.PURPOSE_DECRYPT)
        .setKeySize(2048).setDigests(KeyProperties.DIGEST_SHA256, KeyProperties.DIGEST_SHA1)
        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_RSA_OAEP)
        .setUserAuthenticationRequired(true).setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG)
        .setInvalidatedByBiometricEnrollment(true).build())
      g.generateKeyPair()
    }
    // la cifratura con la parte pubblica si fa fuori dal Keystore, che altrimenti chiederebbe l'impronta anche qui
    val pub = KeyFactory.getInstance("RSA").generatePublic(X509EncodedKeySpec(ks.getCertificate(a).publicKey.encoded))
    val c = Cipher.getInstance("RSA/ECB/OAEPWithSHA-256AndMGF1Padding"); c.init(Cipher.ENCRYPT_MODE, pub, oaep)
    val s = stored(m).put(user, Base64.encodeToString(c.doFinal(account), Base64.NO_WRAP))
    file(m).writeText(s.toString())
  }

  /** Chiede l'impronta. Se le impronte sono cambiate la chiave non si apre piu': si cancella e si usa la password. */
  fun open(m: Mode, user: String, done: (Result<ByteArray>) -> Unit) {
    val box = stored(m).optString(user, "")
    if (box.isEmpty() || !ks.containsAlias(alias(m))) return done(Result.failure(Exception(act.getString(R.string.bio_not_on))))
    val c = Cipher.getInstance("RSA/ECB/OAEPWithSHA-256AndMGF1Padding")
    try { c.init(Cipher.DECRYPT_MODE, ks.getKey(alias(m), null) as PrivateKey, oaep) }
    catch (_: KeyPermanentlyInvalidatedException) { forget(m); return done(Result.failure(Exception(act.getString(R.string.bio_changed)))) }
    catch (e: Exception) { return done(Result.failure(e)) }
    val ex = act.mainExecutor
    val p = BiometricPrompt.Builder(act).setTitle("Safe").setSubtitle(act.getString(R.string.bio_subtitle))
      .setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG)
      .setNegativeButton(act.getString(R.string.bio_use_password), ex) { _, _ -> done(Result.failure(Exception(CANCELLED))) }.build()
    p.authenticate(BiometricPrompt.CryptoObject(c), CancellationSignal(), ex, object : BiometricPrompt.AuthenticationCallback() {
      override fun onAuthenticationSucceeded(r: BiometricPrompt.AuthenticationResult) {
        try { done(Result.success(r.cryptoObject!!.cipher!!.doFinal(Base64.decode(box, Base64.DEFAULT)))) }
        catch (_: Exception) { forget(m); done(Result.failure(Exception(act.getString(R.string.bio_broken)))) }
      }
      override fun onAuthenticationError(code: Int, msg: CharSequence) { done(Result.failure(Exception(CANCELLED))) }
    })
  }

  fun forget(m: Mode) { file(m).delete(); runCatching { ks.deleteEntry(alias(m)) } }

  companion object {
    /** Non si traduce: e' il segnale di annullamento, non un testo da mostrare. L'interfaccia lo riconosce (/annullat/) e
     *  non mostra nulla. */
    const val CANCELLED = "SAFE_ANNULLATO"
  }
}
