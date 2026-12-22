// L'elenco per il riempimento automatico di Android (vedi web/src/autofill.ts). Mentre Safe e' sbloccata la pagina manda le
// voci di accesso; qui si chiudono con una chiave AES nuova a ogni scrittura, e quella si chiude con una coppia RSA del chip
// sicuro (Android Keystore) che si apre solo con l'impronta e smette di valere se se ne registra una nuova: la stessa
// protezione dello sblocco con l'impronta. Sul disco resta solo la scatola, inutile senza il chip di questo telefono.
// Si tiene solo se Safe e' il servizio di riempimento scelto nelle impostazioni di Android.
package io.github.mvennarini.safe

import android.content.Context
import android.content.pm.PackageManager
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.security.KeyFactory
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.PrivateKey
import java.security.SecureRandom
import java.security.spec.MGF1ParameterSpec
import java.security.spec.X509EncodedKeySpec
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.OAEPParameterSpec
import javax.crypto.spec.PSource
import javax.crypto.spec.SecretKeySpec

/** Una voce di accesso: sites sono domini (esempio.it) o app Android (androidapp://com.esempio); http quelli che valgono anche
 *  su una pagina non cifrata. */
data class Credenziale(val id: String, val title: String, val username: String, val password: String, val sites: List<String>, val http: List<String> = emptyList())

class Riempimento(private val ctx: Context) {
  private val file = File(ctx.filesDir, "riempimento.json")
  private val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
  private val oaep = OAEPParameterSpec("SHA-256", "MGF1", MGF1ParameterSpec.SHA1, PSource.PSpecified.DEFAULT)

  val present: Boolean get() = file.exists() && ks.containsAlias(ALIAS)

  /** Non chiede l'impronta: la chiave AES si chiude con la parte pubblica. */
  fun write(list: JSONArray) {
    ensureKey()
    val aes = ByteArray(32).also { SecureRandom().nextBytes(it) }; val iv = ByteArray(12).also { SecureRandom().nextBytes(it) }
    val g = Cipher.getInstance("AES/GCM/NoPadding"); g.init(Cipher.ENCRYPT_MODE, SecretKeySpec(aes, "AES"), GCMParameterSpec(128, iv))
    g.updateAAD(AAD); val ct = g.doFinal(list.toString().toByteArray())
    val pub = KeyFactory.getInstance("RSA").generatePublic(X509EncodedKeySpec(ks.getCertificate(ALIAS).publicKey.encoded))
    val r = Cipher.getInstance(RSA); r.init(Cipher.ENCRYPT_MODE, pub, oaep)
    val out = JSONObject().put("v", 1).put("k", b64(r.doFinal(aes))).put("iv", b64(iv)).put("d", b64(ct))
    val tmp = File(file.parentFile, ".riempimento.tmp"); tmp.writeText(out.toString()); if (!tmp.renameTo(file)) { file.writeText(out.toString()); tmp.delete() }
  }

  /** Il cifrario da far sbloccare all'impronta (BiometricPrompt.CryptoObject). Null se non c'e' niente o la chiave non vale piu'. */
  fun cipher(): Cipher? {
    if (!present) return null
    val c = Cipher.getInstance(RSA)
    return try { c.init(Cipher.DECRYPT_MODE, ks.getKey(ALIAS, null) as PrivateKey, oaep); c }
    catch (_: KeyPermanentlyInvalidatedException) { clear(); null }
  }

  /** Con il cifrario sbloccato dall'impronta. */
  fun read(unlocked: Cipher): List<Credenziale> {
    val o = JSONObject(file.readText())
    val aes = unlocked.doFinal(unb64(o.getString("k")))
    val g = Cipher.getInstance("AES/GCM/NoPadding"); g.init(Cipher.DECRYPT_MODE, SecretKeySpec(aes, "AES"), GCMParameterSpec(128, unb64(o.getString("iv"))))
    g.updateAAD(AAD); val a = JSONArray(String(g.doFinal(unb64(o.getString("d")))))
    return (0 until a.length()).map { i ->
      val x = a.getJSONObject(i); fun texts(k: String) = (x.optJSONArray(k) ?: JSONArray()).let { s -> (0 until s.length()).map { s.getString(it) } }
      Credenziale(x.optString("id"), x.optString("title"), x.optString("username"), x.optString("password"), texts("sites"), texts("http"))
    }
  }

  fun clear() { file.delete(); runCatching { ks.deleteEntry(ALIAS) } }

  private fun ensureKey() {
    if (ks.containsAlias(ALIAS)) {
      // se le impronte sono cambiate la chiave non si apre piu': se ne fa una nuova, cosi' l'elenco riparte
      try { Cipher.getInstance(RSA).init(Cipher.DECRYPT_MODE, ks.getKey(ALIAS, null) as PrivateKey, oaep); return }
      catch (_: KeyPermanentlyInvalidatedException) { ks.deleteEntry(ALIAS) }
    }
    val g = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_RSA, "AndroidKeyStore")
    g.initialize(KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_DECRYPT)
      .setKeySize(2048).setDigests(KeyProperties.DIGEST_SHA256, KeyProperties.DIGEST_SHA1)
      .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_RSA_OAEP)
      .setUserAuthenticationRequired(true).setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG)
      .setInvalidatedByBiometricEnrollment(true).build())
    g.generateKeyPair()
  }

  private fun b64(d: ByteArray) = Base64.encodeToString(d, Base64.NO_WRAP)
  private fun unb64(s: String) = Base64.decode(s, Base64.DEFAULT)

  companion object {
    private const val ALIAS = "safe-riempimento"
    private const val RSA = "RSA/ECB/OAEPWithSHA-256AndMGF1Padding"
    private val AAD = "safe/riempimento/v1".toByteArray()

    /** I browser: solo a loro si crede quando dicono su che sito si trova la pagina. Un'app qualunque potrebbe dichiarare il
     *  dominio di una banca, o chiamarsi come un browser che qui non c'e': per questo conta anche l'impronta del certificato
     *  con cui e' firmata (assets/browser-android.txt, vedi scripts/suffissi.mjs). Per le altre app conta il pacchetto. */
    fun trusted(ctx: Context, pkg: String): Boolean {
      val want = lines(ctx, "browser-android.txt").filter { it.startsWith("$pkg ") }.map { it.substringAfter(' ') }
      if (want.isEmpty()) return false
      val pm = ctx.packageManager
      return want.any { hex -> runCatching { pm.hasSigningCertificate(pkg, hex.chunked(2).map { it.toInt(16).toByte() }.toByteArray(), PackageManager.CERT_INPUT_SHA256) }.getOrDefault(false) }
    }
    private fun lines(ctx: Context, name: String): List<String> = runCatching { ctx.assets.open(name).bufferedReader().readLines() }.getOrDefault(emptyList())

    /** La Public Suffix List (assets/suffissi.txt), la stessa di web ed estensione. Si legge una volta. */
    @Volatile private var suffixes: Set<String> = emptySet()
    fun load(ctx: Context) { if (suffixes.isEmpty()) suffixes = lines(ctx, "suffissi.txt").toHashSet() }
    fun load(list: Collection<String>) { suffixes = list.toHashSet() }

    /** Il dominio di un solo proprietario ("a.mio.duckdns.org" -> "mio.duckdns.org"), null se non c'e': indirizzi IP, "nas",
     *  "duckdns.org" stesso, elenco mancante. Senza, un nome vale solo se e' identico. */
    fun owner(h: String): String? {
      val p = h.split('.')
      if (p.size < 2 || suffixes.isEmpty() || h.contains(':') || p.last().toIntOrNull() != null) return null
      for (i in p.indices) {
        val s = p.drop(i).joinToString("."); val up = p.drop(i + 1).joinToString(".")
        if ("!$s" in suffixes) return s
        if (s in suffixes || (up.isNotEmpty() && "*.$up" in suffixes)) return if (i == 0) null else p.drop(i - 1).joinToString(".")
      }
      return null
    }
    /** Lo stesso sito: uguale, o un sottodominio dell'altro ma dello stesso proprietario (come web/src/siti.ts). */
    fun sameSite(a: String, b: String): Boolean {
      val x = a.lowercase().removePrefix("www."); val y = b.lowercase().removePrefix("www.")
      if (x.isEmpty() || y.isEmpty()) return false
      if (x == y) return true
      return (x.endsWith(".$y") || y.endsWith(".$x")) && owner(x).let { it != null && it == owner(y) }
    }
    private val GENERIC = setOf("com", "org", "net", "it", "io", "app", "android", "mobile", "www", "eu", "de", "co", "uk", "client", "main", "prod", "release")
    /** 2 = sicura (il sito o il pacchetto salvato nella voce), 1 = probabile (il nome del sito sta nel pacchetto, che pero'
     *  ognuno sceglie come vuole: si propone, ma prima di darla si chiede), 0 = no. `plain`: la pagina e' http. */
    fun score(c: Credenziale, domain: String?, pkg: String?, plain: Boolean = false): Int {
      if (domain != null && (if (plain) c.http else c.sites).any { !it.startsWith("androidapp://") && sameSite(it, domain) }) return 2
      if (pkg != null && domain == null && c.sites.any { it == "androidapp://$pkg" }) return 2
      if (pkg != null && domain == null) {
        val parts = pkg.lowercase().split('.').filter { it.length > 2 && it !in GENERIC }
        val names = c.sites.filter { !it.startsWith("androidapp://") }.mapNotNull { h -> h.removePrefix("www.").split('.').let { if (it.size >= 2) it[it.size - 2] else null } }.filter { it.length > 2 }
        if (names.any { n -> parts.any { it == n } }) return 1
      }
      return 0
    }
    /** Una password nuova: 20 caratteri con maiuscole, minuscole, cifre e simboli che tutti i siti accettano. */
    fun generate(): String {
      val sets = listOf("ABCDEFGHJKLMNPQRSTUVWXYZ", "abcdefghijkmnopqrstuvwxyz", "23456789", "-_.!?@#%+=")
      val all = sets.joinToString(""); val r = SecureRandom()
      while (true) {
        val p = CharArray(20) { all[r.nextInt(all.length)] }
        if (sets.all { s -> p.any { it in s } }) return String(p)
      }
    }
  }
}
