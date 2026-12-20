# Aplikasi Android Noteaa (Trusted Web Activity)

Aplikasi Android Noteaa adalah **Trusted Web Activity (TWA)** yang membuka
`https://noteaa.cc.cd` di Chrome layar penuh. Tidak ada WebView dan tidak ada
penulisan ulang UI secara native: seluruh fitur web (Clerk, Firestore, Gemini,
chatbot, tema perangkat, dan navigasi back) tetap berjalan di origin produksi.

| Item | Nilai |
| --- | --- |
| Application ID / package | `cc.cd.noteaa.app` |
| Nama aplikasi | Noteaa |
| Bentuk | Trusted Web Activity (`android-browser-helper` 2.8.0) |
| compileSdk / targetSdk | 36 (Android 16, syarat Google Play mulai 31 Agustus 2026) |
| minSdk | 24 (syarat minimum `android-browser-helper` 2.8.0) |
| Signing | Keystore rilis di luar repo, disuntik lewat GitHub Actions Secrets |
| Rilis | [GitHub Releases](https://github.com/klorridaa/Noteaa/releases) |

## Struktur proyek Android

```
android/
├── settings.gradle.kts
├── build.gradle.kts
├── gradle.properties
├── .gitignore
└── app/
    ├── build.gradle.kts          # versi dari tag git, signing dari env/properti
    ├── proguard-rules.pro
    └── src/main/
        ├── AndroidManifest.xml   # NoteaaLauncherActivity, ManageDataLauncherActivity, host,
        │                         # splash, delegasi notifikasi
        ├── java/cc/cd/noteaa/app/NoteaaLauncherActivity.java
        └── res/
            ├── mipmap-anydpi-v26/ic_launcher*.xml   # adaptive icon + monochrome
            ├── mipmap-{m,h,xh,xxh,xxxh}dpi/          # ikon legacy
            ├── drawable-xxxhdpi/ic_launcher_foreground.png
            ├── drawable-xxxhdpi/ic_launcher_monochrome.png
            ├── drawable-xxhdpi/splash_image.png
            ├── drawable-xxhdpi/ic_notification.png
            ├── drawable/splash_background.xml
            ├── values/ (strings, colors, styles)
            ├── values-v31/styles.xml # splash Android 12+
            └── xml/filepaths.xml     # FileProvider untuk transfer gambar splash
```

Satu-satunya kode Java kustom adalah `NoteaaLauncherActivity`, subclass tipis dari
`LauncherActivity` library yang menangkap kegagalan tak terduga saat start dan
membuka `https://noteaa.cc.cd` di browser sebagai fallback agar aplikasi tidak
force close. `ManageDataLauncherActivity`, `FocusActivity`,
`NotificationPermissionRequestActivity`, dan `DelegationService` berasal dari
library `android-browser-helper`.

`ManageDataLauncherActivity` wajib dideklarasikan di `AndroidManifest.xml`
(termasuk metadata `android.support.customtabs.trusted.MANAGE_SPACE_URL` dan
`android:manageSpaceActivity` di `<application>`). Library memanggil
`setComponentEnabledSetting()` untuk komponen tersebut saat `LauncherActivity`
start; tanpa deklarasi itu aplikasi crash dengan
`IllegalArgumentException: Component class ... ManageDataLauncherActivity does
not exist`.

## Sisi web yang dibutuhkan TWA

Semua berkas berikut publik (tanpa login) dan sudah dikecualikan di `proxy.ts`:

- `/.well-known/assetlinks.json` — Digital Asset Links untuk `cc.cd.noteaa.app`.
  Berisi sidik jari SHA-256 sertifikat rilis (publik, aman di-commit).
- `/manifest.webmanifest` — `name`/`short_name` Noteaa, `start_url` `/dashboard`,
  `scope` `/`, `display` `standalone`, `lang` `id`, `theme_color` dan
  `background_color` `#0b1411` (hijau gelap netral), ikon `any` dan `maskable`
  192/512 px serta `monochrome` 512 px.
- `/sw.js` — service worker. Hanya men-cache aset statis dan halaman `/offline`;
  navigasi selalu network-first dan respons API/data pengguna tidak pernah
  disimpan di cache.
- `/offline` — halaman "Tidak ada koneksi" dengan tombol "Coba lagi".
- Ikon: `/android-chrome-{192x192,512x512}.png`,
  `/android-chrome-maskable-{192x192,512x512}.png`,
  `/android-chrome-monochrome-512x512.png`, `/icon.svg`, `/apple-icon.png`,
  `/icon-light-32x32.png`, `/icon-dark-32x32.png`.

Sidik jari rilis saat ini (harus sama di `assetlinks.json`, `strings.xml`, dan
sertifikat APK/AAB yang diverifikasi di CI):

```
A3:FA:D9:84:20:CE:B9:DD:F9:88:BC:8B:FE:0C:B3:53:7B:B1:0B:4B:72:FA:9A:03:3F:B6:AB:7F:42:CC:34:0E
```

## Login Clerk di dalam TWA

Halaman `/sign-in` dan `/sign-up` milik repo tetap berada di origin
`https://noteaa.cc.cd` (respons 200 tanpa redirect saat diakses langsung).
Namun pada konfigurasi Clerk saat ini, middleware `auth.protect()` mengalihkan
pengguna yang belum login ke halaman hosted Clerk di domain `*.accounts.dev`
(di lingkungan lokal teramati `accurate-pegasus-7819.accounts.dev`). Karena
domain itu berbeda origin dari `noteaa.cc.cd`, TWA membuka alur login tersebut
di **Custom Tab / tab Chrome** (bukan WebView), lalu setelah login Clerk
mengembalikan pengguna ke `https://noteaa.cc.cd`. Login email/OTP dan Google
tetap berfungsi karena memakai Chrome asli; hanya saja selama proses login
address bar Chrome bisa terlihat. Konfigurasi Clerk sengaja tidak diubah agar
alur auth yang sudah berjalan tidak berisiko.

Jika menginginkan login sepenuhnya same-origin di dalam TWA tanpa keluar ke
Custom Tab, opsi resminya adalah mengaktifkan Clerk custom domain atau Clerk
proxy (`/__clerk`) untuk instance tersebut. Setelah itu, bila ada origin
tambahan yang resmi dan tetap ingin ditangani TWA, tambahkan resource
string-array `additional_trusted_origins` di `res/values/arrays.xml` lalu
rujuk dari `LauncherActivity`:

  ```xml
  <meta-data
      android:name="android.support.customtabs.trusted.ADDITIONAL_TRUSTED_ORIGINS"
      android:resource="@array/additional_trusted_origins" />
  ```

  Origin tetap harus lolos verifikasi Digital Asset Links di domainnya sendiri.
  Jangan mengubah konfigurasi Clerk (redirect URL/origin) secara berisiko hanya
  untuk ini.

## Keystore dan GitHub Actions Secrets

Keystore rilis **tidak pernah** masuk repo. Di mesin pengembang saat ini:

- Keystore: `~/noteaa-signing/noteaa-release.jks` (RSA 2048, alias `noteaa`,
  berlaku 25 tahun).
- Password keystore/key: `~/noteaa-signing/noteaa-password.txt` (izin `600`).

> **PENTING — BACKUP.** File keystore dan file password tersebut adalah
> **satu-satunya salinan**. Segera backup keduanya ke tempat pribadi yang aman
> (misalnya penyimpanan offline/terenkripsi), **bukan** ke repo GitHub. Jika
> keduanya hilang, aplikasi yang sudah terpasang tidak bisa diperbarui lagi
> dengan Application ID yang sama (kecuali memakai Play App Signing).

Empat secret yang dibutuhkan workflow (Settings → Secrets and variables →
Actions):

| Nama secret | Isi |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | Base64 dari `~/noteaa-signing/noteaa-release.jks` |
| `ANDROID_KEYSTORE_PASSWORD` | Isi `~/noteaa-signing/noteaa-password.txt` |
| `ANDROID_KEY_ALIAS` | `noteaa` |
| `ANDROID_KEY_PASSWORD` | Isi `~/noteaa-signing/noteaa-password.txt` |

Jika perlu mengatur ulang lewat GitHub CLI (tanpa mencetak nilai ke terminal):

```bash
base64 -w0 ~/noteaa-signing/noteaa-release.jks | gh secret set ANDROID_KEYSTORE_BASE64 -R klorridaa/Noteaa
gh secret set ANDROID_KEYSTORE_PASSWORD -R klorridaa/Noteaa < ~/noteaa-signing/noteaa-password.txt
gh secret set ANDROID_KEY_ALIAS -R klorridaa/Noteaa --body noteaa
gh secret set ANDROID_KEY_PASSWORD -R klorridaa/Noteaa < ~/noteaa-signing/noteaa-password.txt
```

Jika mengatur manual di UI GitHub, isi `ANDROID_KEYSTORE_BASE64` dengan hasil
`base64 -w0 ~/noteaa-signing/noteaa-release.jks`, dan dua password dengan isi
file `noteaa-password.txt`.

## Workflow rilis otomatis

`.github/workflows/android-release.yml` hanya berjalan saat:

- push tag dengan pola `v*.*.*` (mis. `v1.0.0`, `v1.0.1`, `v1.1.0-beta.1`), atau
- `workflow_dispatch` manual (input versi opsional; jika kosong, patch dari tag
  terakhir dinaikkan otomatis).

Workflow tidak berjalan untuk pull request atau push cabang biasa. Izinnya hanya
`contents: write`. Langkahnya: checkout → JDK 17 Temurin → Android SDK 36 →
Gradle 8.13 (dengan cache) → decode keystore ke direktori sementara runner →
`assembleRelease` + `bundleRelease` bertanda tangan → rename menjadi
`Noteaa-vX.Y.Z.apk` dan `Noteaa-vX.Y.Z.aab` → buat `.sha256` → verifikasi:

1. `apksigner verify` (tanda tangan valid),
2. sidik jari SHA-256 sertifikat APK dicetak dan dibandingkan dengan
   `public/.well-known/assetlinks.json` (gagal bila beda),
3. sertifikat AAB dibandingkan dengan sidik jari yang sama,
4. `aapt2 dump badging` memastikan package `cc.cd.noteaa.app`, `versionName`
   sesuai tag, `versionCode` sesuai, dan `targetSdkVersion` 36,
5. `aapt2 dump xmltree` memastikan `NoteaaLauncherActivity` dan
   `ManageDataLauncherActivity` ada di manifest APK,
6. checksum dicek ulang,
7. keystore sementara selalu dihapus (`if: always()`).

Jika berhasil, workflow membuat GitHub Release berjudul `Noteaa vX.Y.Z` dengan
catatan rilis otomatis dari riwayat commit dan melampirkan APK, AAB, serta
masing-masing checksum `.sha256`. Versi dengan akhiran pra-rilis (mis.
`v1.0.0-beta.1`) otomatis ditandai *prerelease*. Rilis pertama yang sudah
terbit: [Noteaa v1.0.0](https://github.com/klorridaa/Noteaa/releases/tag/v1.0.0).

### Cara merilis versi baru

```bash
git tag v1.0.1
git push origin v1.0.1
```

Atau jalankan workflow **Android Release** secara manual dari tab Actions dan
isi versi (mis. `1.0.1`). `versionName` diambil dari tag (`v1.2.3` → `1.2.3`);
`versionCode` dihitung `major*10000 + minor*100 + patch` (`v1.2.3` → `10203`)
sehingga selalu naik untuk rilis final. Jangan menumpuk tag/release cacat: hapus
tag dan release yang gagal sebelum mengulang.

Isi aplikasi mengikuti web secara otomatis (TWA memuat situs live). Rilis
Android baru hanya diperlukan bila pembungkus Android berubah (ikon, splash,
versi/target SDK, library, atau izin).

## Instalasi APK (sideload)

1. Unduh `Noteaa-vX.Y.Z.apk` dari halaman
   [Releases](https://github.com/klorridaa/Noteaa/releases) dan cocokkan
   SHA-256-nya dengan berkas `.apk.sha256`.
2. Di HP Android: izinkan **Instal aplikasi tidak dikenal** untuk browser/file
   manager yang dipakai (Settings → Apps → Special access → Install unknown
   apps).
3. Buka APK dan pasang. Saat pertama dibuka, Chrome memverifikasi
   `assetlinks.json`; jika berhasil, Noteaa terbuka **tanpa address bar**.
   Jika address bar masih muncul, tunggu verifikasi Chrome atau pastikan APK
   ditandatangani sertifikat yang sidik jarinya ada di `assetlinks.json`.

## Jika ingin ke Google Play

1. Upload `Noteaa-vX.Y.Z.aab` ke Play Console.
2. Aktifkan **Play App Signing**.
3. Salin sidik jari SHA-256 **App signing key certificate** dari Play Console
   (Setup → App integrity → App signing), lalu tambahkan ke array
   `sha256_cert_fingerprints` di `public/.well-known/assetlinks.json` **sambil
   mempertahankan sidik jari lama** (sertifikat upload/lokal). Deploy ulang web
   agar file terbarui.
4. Opsional: tambahkan sidik jari Play yang sama ke `asset_statements` di
   `android/app/src/main/res/values/strings.xml` untuk build berikutnya.
5. Karena APK dari Play ditandatangani ulang oleh Google, verifikasi ulang bahwa
   TWA terbuka tanpa address bar setelah instal dari Play.

## Daftar verifikasi di perangkat

Uji instalasi dan tampilan di HP belum bisa dilakukan di lingkungan CI karena
tidak ada perangkat Android. Saat mencoba APK, periksa:

- Aplikasi terbuka layar penuh **tanpa address bar** (tanda verifikasi
  Digital Asset Links berhasil).
- Login email/OTP dan Google berhasil; jika Clerk memakai domain hosted
  `*.accounts.dev`, alur login terbuka di Custom Tab lalu kembali ke Noteaa.
- Chatbot Gemini dan menu tekan-tahan pada bubble chat berfungsi.
- Tema terang/gelap mengikuti pengaturan HP.
- Tombol back kembali ke riwayat halaman di dalam aplikasi, lalu keluar dengan
  wajar saat di halaman awal.

## Build lokal (opsional)

CI yang membangun APK/AAB; tidak perlu memasang Android SDK di Termux. Untuk
build manual di komputer dengan JDK 17, Android SDK 36, dan Gradle 8.13+:

```bash
cd android
ANDROID_KEYSTORE_PATH=/path/keystore \
ANDROID_KEYSTORE_PASSWORD=... \
ANDROID_KEY_ALIAS=noteaa \
ANDROID_KEY_PASSWORD=... \
gradle assembleRelease bundleRelease
```

Tanpa variabel lingkungan tersebut, build rilis sengaja digagalkan agar tidak
menghasilkan artefak tak bertanda tangan.
