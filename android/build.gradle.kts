// Proyek Android Noteaa (Trusted Web Activity).
// Jalankan build dari folder android/ dengan Gradle 8.13+ dan JDK 17.
plugins {
    id("com.android.application") version "8.11.1" apply false
}

tasks.register<Delete>("clean") {
    delete(rootProject.layout.buildDirectory)
}
