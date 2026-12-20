# TWA / Android Browser Helper
-keep class com.google.androidbrowserhelper.** { *; }
-keep class androidx.browser.** { *; }
-keep class androidx.browser.trusted.** { *; }
-keep class androidx.core.content.FileProvider { *; }

# Komponen yang dideklarasikan di AndroidManifest tetap dipertahankan.
-keep class * extends android.app.Activity { *; }
-keep class * extends android.app.Service { *; }

-dontwarn org.jetbrains.annotations.**
-dontwarn javax.annotation.**
