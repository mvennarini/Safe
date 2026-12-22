// Safe per Android. Le parti web (core.js, dist/, scelta/) le mette in src/main/assets android/build.sh: non stanno in git.
plugins { id("com.android.application"); id("org.jetbrains.kotlin.android") }

val versione = groovy.json.JsonSlurper().parse(rootProject.file("../package.json")).let { (it as Map<*, *>)["version"] as String }
// La firma per distribuire l'APK: la chiave android/safe-rilascio.jks (fuori da git) e la sua password, che build.sh prende
// dal Portachiavi del Mac (voce "safe-android-firma") e passa come -Psafe.firma. Senza, quella di debug.
val firmaPw = findProperty("safe.firma") as String?
val firmaFile = rootProject.file("safe-rilascio.jks")

android {
  namespace = "io.github.mvennarini.safe"
  compileSdk = 36
  defaultConfig {
    applicationId = "io.github.mvennarini.safe"
    minSdk = 30
    targetSdk = 36
    versionName = versione
    versionCode = (findProperty("safe.build") as String?)?.toInt() ?: 1
  }
  signingConfigs {
    if (firmaPw != null && firmaFile.exists()) create("rilascio") {
      storeFile = firmaFile; storePassword = firmaPw; keyAlias = "safe"; keyPassword = firmaPw
    }
  }
  buildTypes {
    release {
      isMinifyEnabled = false
      signingConfig = signingConfigs.findByName("rilascio") ?: signingConfigs.getByName("debug")
    }
  }
  buildFeatures { buildConfig = true }
  compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
  kotlinOptions { jvmTarget = "17" }
  androidResources { noCompress += listOf("js", "woff2", "wasm") }
  packaging { resources.excludes += "/META-INF/{AL2.0,LGPL2.1}" }
}

dependencies {
  implementation("androidx.webkit:webkit:1.14.0")
  implementation("androidx.sqlite:sqlite-bundled:2.6.2")
  testImplementation("junit:junit:4.13.2")
  testImplementation("org.apache.groovy:groovy-json:4.0.24")
}
