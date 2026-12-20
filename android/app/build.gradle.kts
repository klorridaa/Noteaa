import java.io.File
import java.util.concurrent.TimeUnit

plugins {
    id("com.android.application")
}

/**
 * Versi diambil dari (urut prioritas):
 * 1. -PversionName / -PversionCode dari command line (workflow CI)
 * 2. Tag git (GITHUB_REF_NAME untuk push tag, atau `git describe --tags`)
 * 3. Default 1.0.0 / 10000 untuk build manual tanpa tag
 */
fun gitTagVersionName(): String? {
    val ref = System.getenv("GITHUB_REF_NAME")?.trim().orEmpty()
    if (ref.startsWith("v")) return ref.removePrefix("v")
    return try {
        val process = ProcessBuilder("git", "describe", "--tags", "--abbrev=0", "--match", "v*")
            .directory(rootDir)
            .redirectErrorStream(true)
            .start()
        val output = process.inputStream.bufferedReader().readText().trim()
        if (process.waitFor(5, TimeUnit.SECONDS) && process.exitValue() == 0 && output.startsWith("v")) {
            output.removePrefix("v")
        } else {
            null
        }
    } catch (_: Exception) {
        null
    }
}

fun computeVersionCode(versionName: String): Int {
    val base = versionName.substringBefore("-")
    val parts = base.split(".")
    if (parts.size < 3) return 10000
    val major = parts[0].toIntOrNull() ?: 1
    val minor = parts[1].toIntOrNull() ?: 0
    val patch = parts[2].toIntOrNull() ?: 0
    return major * 10000 + minor * 100 + patch
}

val resolvedVersionName: String =
    (project.findProperty("versionName") as String?)?.takeIf { it.isNotBlank() }
        ?: System.getenv("APP_VERSION_NAME")?.takeIf { it.isNotBlank() }
        ?: gitTagVersionName()
        ?: "1.0.0"

val resolvedVersionCode: Int =
    (project.findProperty("versionCode") as String?)?.toIntOrNull()
        ?: System.getenv("APP_VERSION_CODE")?.toIntOrNull()
        ?: computeVersionCode(resolvedVersionName)

val keystorePath: String? =
    System.getenv("ANDROID_KEYSTORE_PATH")?.takeIf { it.isNotBlank() }
        ?: (project.findProperty("ANDROID_KEYSTORE_PATH") as String?)?.takeIf { it.isNotBlank() }
val keystorePassword: String? =
    System.getenv("ANDROID_KEYSTORE_PASSWORD")?.takeIf { it.isNotEmpty() }
        ?: (project.findProperty("ANDROID_KEYSTORE_PASSWORD") as String?)?.takeIf { it.isNotEmpty() }
val releaseKeyAlias: String? =
    System.getenv("ANDROID_KEY_ALIAS")?.takeIf { it.isNotBlank() }
        ?: (project.findProperty("ANDROID_KEY_ALIAS") as String?)?.takeIf { it.isNotBlank() }
val releaseKeyPassword: String? =
    System.getenv("ANDROID_KEY_PASSWORD")?.takeIf { it.isNotEmpty() }
        ?: (project.findProperty("ANDROID_KEY_PASSWORD") as String?)?.takeIf { it.isNotEmpty() }

val hasReleaseSigning = !keystorePath.isNullOrBlank() && File(keystorePath).exists() &&
    !keystorePassword.isNullOrEmpty() && !releaseKeyAlias.isNullOrBlank() && !releaseKeyPassword.isNullOrEmpty()

logger.lifecycle("Noteaa Android: versionName=$resolvedVersionName versionCode=$resolvedVersionCode releaseSigning=$hasReleaseSigning")

android {
    namespace = "cc.cd.noteaa.app"
    compileSdk = 36
    buildToolsVersion = "36.0.0"

    defaultConfig {
        applicationId = "cc.cd.noteaa.app"
        minSdk = 24
        targetSdk = 36
        versionCode = resolvedVersionCode
        versionName = resolvedVersionName
    }

    signingConfigs {
        create("release") {
            if (hasReleaseSigning) {
                storeFile = File(keystorePath!!)
                storePassword = keystorePassword
                keyAlias = releaseKeyAlias
                keyPassword = releaseKeyPassword
                enableV1Signing = true
                enableV2Signing = true
                enableV3Signing = true
                enableV4Signing = false
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
            if (hasReleaseSigning) {
                signingConfig = signingConfigs.getByName("release")
            }
        }
        debug {
            applicationIdSuffix = ".debug"
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildFeatures {
        buildConfig = false
    }

    packaging {
        resources {
            excludes += setOf("/META-INF/{AL2.0,LGPL2.1}")
        }
    }
}

dependencies {
    implementation("com.google.androidbrowserhelper:androidbrowserhelper:2.8.0")
    implementation("androidx.core:core:1.17.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
}

// Gagalkan build rilis bila signing tidak tersedia, supaya tidak pernah
// menghasilkan APK/AAB tak bertanda tangan yang lolos ke rilis.
gradle.taskGraph.whenReady {
    val buildingRelease = allTasks.any {
        it.name.contains("Release") && (it.name.startsWith("assemble") || it.name.startsWith("bundle") || it.name.startsWith("package"))
    }
    if (buildingRelease && !hasReleaseSigning) {
        throw GradleException(
            "Signing rilis belum dikonfigurasi. Set ANDROID_KEYSTORE_PATH, ANDROID_KEYSTORE_PASSWORD, " +
                "ANDROID_KEY_ALIAS, dan ANDROID_KEY_PASSWORD (atau -P...)."
        )
    }
}
