# Noteaa

Aplikasi produktivitas pribadi berbahasa Indonesia untuk mengelola tugas, jadwal kalender, catatan, dan project dalam satu tempat, dilengkapi Asisten AI berbasis Google Gemini.

Tampilan dibuat mobile-first dengan nuansa aplikasi native: bottom navigation di HP, sidebar yang bisa diciutkan di desktop, command palette, tambah cepat, serta tema terang/gelap yang otomatis mengikuti perangkat.

## Fitur

- **Dashboard ringkas** — tugas hari ini, tugas terlambat, acara terdekat, dan progres project dalam grid padat.
- **Tugas** — tambah, edit, hapus, tandai selesai, prioritas, project, tag, tenggat, filter (semua/aktif/selesai/terlambat), dan pengurutan.
- **Kalender** — tampilan bulan penuh, penanda acara dan tenggat tugas, agenda tanggal terpilih, serta CRUD acara.
- **Catatan** — kartu catatan dengan cuplikan isi, pencarian, edit, dan konfirmasi hapus.
- **Project** — CRUD project dengan progres otomatis dari tugas yang memakai nama project terkait.
- **Analytics** — grafik aktivitas 7 hari, perbandingan selesai vs aktif, tugas per prioritas, dan tugas per project.
- **Asisten AI (Gemini)** — chat room dengan riwayat, indikator mengetik, saran perintah, dan kartu konfirmasi sebelum perubahan data diterapkan. Pertanyaan umum di luar catatan pengguna dijawab dengan **Grounding with Google Search** Gemini API, lengkap dengan chip sumber, dan jawaban terbaru bisa disimpan ke Catatan.
- **Pencarian global** — command palette (`Ctrl+K` / `⌘K`) untuk mencari tugas, catatan, project, dan acara.
- **Pengingat harian** — pengingat pukul 08.00 waktu lokal dengan dukungan notifikasi browser.
- **Tema otomatis** — mengikuti mode terang/gelap perangkat secara langsung tanpa tombol manual.
- **Bahasa Indonesia** — seluruh antarmuka, format tanggal, dan pesan error menggunakan bahasa Indonesia.

## Aplikasi Android

Noteaa juga tersedia sebagai aplikasi Android berbentuk **Trusted Web Activity** (membuka `https://noteaa.cc.cd` di Chrome layar penuh) dengan Application ID `cc.cd.noteaa.app`.

- Unduh APK bertanda tangan dari halaman [Releases](https://github.com/klorridaa/Noteaa/releases).
- Sumber proyek Android ada di folder [`android/`](android/), dan workflow rilis otomatis ada di [`.github/workflows/android-release.yml`](.github/workflows/android-release.yml).
- Panduan lengkap (cara rilis versi baru, daftar secret, backup keystore, instalasi APK, dan Google Play) ada di [`docs/ANDROID.md`](docs/ANDROID.md).
- Isi aplikasi mengikuti web secara otomatis; rilis Android baru hanya perlu bila pembungkusnya berubah.

## Teknologi

- [Next.js 16](https://nextjs.org/) (App Router) + React 19 + TypeScript
- [Tailwind CSS 4](https://tailwindcss.com/) + komponen [shadcn/ui](https://ui.shadcn.com/) (Radix UI)
- [Clerk](https://clerk.com/) untuk autentikasi
- [Firebase Admin SDK](https://firebase.google.com/docs/admin/setup) + Cloud Firestore (akses hanya lewat API route server)
- [Google Gemini API](https://ai.google.dev/) (Gemini Developer API dari Google AI Studio)
- [Recharts](https://recharts.org/) untuk grafik
- [next-themes](https://github.com/pacocoursey/next-themes) untuk tema perangkat
- [sonner](https://sonner.emilkowal.ski/) untuk toast

## Prasyarat

- Node.js 20.9 atau lebih baru dan npm
- Akun Clerk (publishable key + secret key)
- Project Firebase dengan Cloud Firestore dan service account
- API key Google Gemini dari [Google AI Studio](https://aistudio.google.com/)

## Konfigurasi Environment

Salin `.env.example` menjadi `.env.local`, lalu isi:

| Variabel | Wajib | Keterangan |
| --- | --- | --- |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Ya | Publishable key Clerk (`pk_test_...` / `pk_live_...`). |
| `CLERK_SECRET_KEY` | Ya | Secret key Clerk (`sk_test_...` / `sk_live_...`), server-only. |
| `FIREBASE_ADMIN_PROJECT_ID` | Ya | Project ID Firebase. |
| `FIREBASE_ADMIN_CLIENT_EMAIL` | Ya | Email service account Firebase. |
| `FIREBASE_ADMIN_PRIVATE_KEY` | Ya | Private key service account Firebase, server-only. |
| `GEMINI_API_KEY` | Ya | API key Gemini dari Google AI Studio (Gemini Developer API, `x-goog-api-key`), server-only. |
| `GEMINI_MODEL` | Tidak | Model Gemini; default `gemini-3.5-flash-lite`. |
| `GEMINI_FALLBACK_MODEL` | Tidak | Model cadangan cepat bila model utama timeout/503 setelah retry; default `gemini-3.1-flash-lite`. |

Catatan keamanan:

- Jangan pernah memberi awalan `NEXT_PUBLIC_` pada secret (Clerk secret, Firebase private key, Gemini API key).
- Jangan commit `.env`, `.env.local`, atau file kredensial lain.
- Variabel `NEXT_PUBLIC_*` di-inline saat build, jadi lakukan build ulang setelah mengubah kunci Clerk.

### Clerk

1. Buat aplikasi di [Clerk Dashboard](https://dashboard.clerk.com/).
2. Salin Publishable Key dan Secret Key ke `.env.local`.

### Firebase

Ikuti panduan lengkap di [FIREBASE_SETUP.md](./FIREBASE_SETUP.md). Ringkasnya:

1. Buat project Firebase dan database Cloud Firestore.
2. Buat service account di **Project settings → Service accounts**, lalu isi tiga variabel `FIREBASE_ADMIN_*`.
3. Deploy aturan keamanan: `firebase deploy --only firestore:rules`.

Semua akses Firestore melewati API route server (`/api/user-data/...`), dan `userId` selalu diambil dari sesi Clerk di server. Browser tidak pernah mengakses Firestore secara langsung.

### Gemini AI

1. Buat API key di [Google AI Studio](https://aistudio.google.com/).
2. Isi `GEMINI_API_KEY` di `.env.local` (opsional atur `GEMINI_MODEL` dan `GEMINI_FALLBACK_MODEL`).
3. Route `/api/chat` memakai dua tahap untuk pertanyaan umum:
   - **Tahap 1** — JSON `generateContent` cepat tanpa pencarian dengan timeout ~20 detik. Model memutuskan apakah perlu `lookup` (kueri topik singkat) atau tidak. Pertanyaan data pribadi (tugas, jadwal, acara, catatan, project, recap) selalu memakai alur lama tanpa pencarian dan tanpa tombol simpan jawaban.
   - **Tahap 2** — hanya jika `lookup` terisi, Gemini dipanggil dengan tool **Grounding with Google Search** (`google_search`) dalam mode teks biasa (tanpa mode JSON) dengan timeout ~25 detik. Server menyusun daftar `sources` (maksimal 5, tanpa duplikat) dari `groundingChunks` dan `offerNote` (judul maksimal 80 karakter, isi maksimal 9.000 karakter berisi jawaban, bagian "Sumber:" dengan URL, dan baris "Dicari pada <tanggal>").
4. Fitur ini hanya memakai Gemini Developer API dari Google AI Studio melalui `GEMINI_API_KEY` dengan header `x-goog-api-key`; Vertex AI, ADC, dan service account tidak dipakai untuk Gemini. Pencarian web dapat dipakai untuk pertanyaan umum, istilah, organisasi, informasi terkini, maupun nama orang (tokoh publik atau individu lain yang dicari pengguna). Pertanyaan yang menyebut nama orang, kontak, profil, atau entitas selalu memeriksa Catatan, Tugas, Project, dan Acara milik pengguna lebih dulu; jika cocok, asisten menjawab dari data tersebut dan menyebut sumbernya. Jika tidak ditemukan di data internal atau butuh konteks tambahan, asisten menjalankan web search lewat `lookup` tanpa memblokir berdasarkan nama orang; jika hasil web search juga tidak menemukan informasi, asisten menjawab natural bahwa data belum ditemukan di catatan maupun di internet dan menawarkan membuat catatan baru. Permintaan eksplisit data pribadi sensitif orang lain dari internet (misalnya alamat rumah atau NIK) dan topik berbahaya ditolak tanpa pencarian. Kueri pencarian tidak pernah memuat isi catatan, nama pengguna, email, atau data Firestore.
5. **Kuota Grounding with Google Search** ada di akun Google AI Studio (Gemini API), terpisah dari kuota teks biasa. Menurut halaman harga resmi, Grounding with Google Search untuk model Gemini 3 ke atas tidak tersedia di tier gratis dan memerlukan billing/paid tier; di tier berbayar tersedia 5.000 permintaan pencarian gratis per bulan (dibagi bersama semua model Gemini 3+), lalu $14 per 1.000 permintaan dengan batas 1.500 permintaan/hari. Jika API key/project belum punya kuota atau billing Grounding, Google mengembalikan HTTP 429 `RESOURCE_EXHAUSTED`; pantau pemakaian dan kuota di [Google AI Studio](https://aistudio.google.com/rate-limit). Jika pencarian gagal karena kuota habis/429, 5xx, timeout, atau diblokir, Noteaa otomatis menjawab dari pengetahuan model tanpa pencarian web dalam satu panggilan, memberi tanda "Jawaban ini tanpa pencarian web", tanpa daftar sumber, dan tetap menawarkan simpan ke Catatan.
6. Tahap 1 memakai timeout 20 detik per percobaan, maksimal 1 retry singkat untuk 429/500/503/timeout, lalu satu kali fallback ke `GEMINI_FALLBACK_MODEL` bila model utama masih timeout atau 503. `maxDuration` route `/api/chat` dibuat 60 detik agar total dua panggilan aman di Vercel, dengan anggaran Tahap 1 ≤ 21 detik, Tahap 2 ≤ 25 detik, dan fallback pengetahuan ≤ 8 detik.
7. Jawaban bersumber ditampilkan dengan chip tautan kecil (hanya `http`/`https`, tab baru `rel="noopener noreferrer"`) serta Search Suggestions dari `searchEntryPoint` Google di iframe terisolasi. Jawaban dirender aman (Markdown tebal, daftar, tautan) tanpa HTML mentah dari model. Tombol "Simpan ke Catatan" memakai aksi `create_note` lewat `/api/chat/actions` tanpa panggilan AI tambahan, menambahkan akhiran tanggal bila judul sudah ada, dan tidak menimpa catatan lama.
8. Jika `GEMINI_API_KEY` kosong, fitur lain tetap berjalan dan chatbot menampilkan pesan bahwa layanan AI belum dikonfigurasi.

## Menjalankan Aplikasi

```sh
npm install
npm run dev
```

Buka [http://localhost:3000](http://localhost:3000).

Script lain:

```sh
npm run lint     # ESLint
npm run build    # Build produksi (webpack)
npm run start    # Menjalankan hasil build
```

> Script `dev` dan `build` memakai flag `--webpack` agar kompatibel dengan lingkungan Termux/Android.

## Struktur Proyek

```text
app/
  api/chat/              # Endpoint chatbot Gemini + penerapan aksi
  api/user-data/         # CRUD data pengguna (server-only, scoped ke userId Clerk)
  analytics/             # Halaman Analytics
  calendar/              # Halaman Kalender
  chatbot/               # Halaman Asisten AI
  dashboard/             # Halaman Dashboard
  help/                  # Halaman Bantuan (FAQ)
  notes/                 # Halaman Catatan
  project/               # Halaman Project
  settings/              # Halaman Pengaturan
  tasks/                 # Halaman Tugas
  sign-in/, sign-up/     # Halaman autentikasi Clerk
  logout/                # Halaman konfirmasi keluar
  globals.css            # Token desain (OKLCH), tema, animasi
  layout.tsx             # Metadata, font, ThemeProvider, ClerkProvider
components/
  app-shell.tsx          # Navigasi HP/desktop, header, bottom nav, sheet "Lainnya"
  command-palette.tsx    # Pencarian global (Ctrl/⌘+K)
  quick-add.tsx          # Aksi cepat tambah tugas/catatan/acara
  daily-reminder-bell.tsx
  analytics/, calendar/, chatbot/, dashboard/, help/, notes/, project/, settings/, tasks/, shared/, ui/
hooks/                   # Hook data pengguna, tanggal hari ini, dsb.
lib/                     # Utilitas tanggal (Asia/Jakarta), label, aksi chat, Firebase Admin
proxy.ts                 # Middleware Clerk (proteksi rute)
firestore.rules          # Aturan Firestore (tolak akses langsung dari klien)
FIREBASE_SETUP.md        # Panduan konfigurasi Firebase + Gemini
```

## Tanggal dan Zona Waktu

- Di server, tanggal dihitung dengan zona waktu `Asia/Jakarta`; di browser memakai zona waktu lokal perangkat.
- Format tanggal yang ditampilkan mengikuti locale Indonesia, misalnya `13 Nov 2026`.
- Prompt Asisten AI menyertakan tanggal hari ini beserta nama harinya dan tabel 14 hari ke depan agar frasa seperti "besok", "lusa", atau "Kamis depan" ditafsirkan dengan benar.

## Keamanan Data

- Autentikasi dan sesi ditangani Clerk; rute non-publik diproteksi middleware di `proxy.ts`.
- Firestore hanya diakses dari server dengan Firebase Admin SDK; `firestore.rules` menolak seluruh akses langsung klien.
- Setiap operasi data dibatasi ke `userId` dari sesi Clerk yang terverifikasi.
- Pesan pengguna ke chatbot yang mengandung credential/API key ditolak sebelum dikirim ke Gemini.
- Kueri Grounding with Google Search hanya berisi topik pertanyaan umum; isi catatan pribadi, nama pengguna, email, dan data Firestore tidak pernah dimasukkan ke kueri pencarian. Pencarian tidak dijalankan untuk pertanyaan data pribadi, pertanyaan tentang nama/entitas yang dicari lebih dulu di workspace pengguna, permintaan data sensitif orang lain dari internet, atau topik berbahaya. Data yang tersimpan di Catatan, Tugas, Project, dan Acara milik pengguna sendiri boleh dibaca, dicari, dan ditampilkan.
- Log server untuk fitur pencarian hanya mencatat status lookup, durasi tahap, jumlah sumber, dan status error tanpa isi pesan maupun API key.
- Perubahan data yang diusulkan AI hanya diterapkan setelah pengguna menekan tombol konfirmasi.
