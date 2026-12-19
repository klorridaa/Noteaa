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
- **Asisten AI (Gemini)** — chat room dengan riwayat, indikator mengetik, saran perintah, dan kartu konfirmasi sebelum perubahan data diterapkan.
- **Pencarian global** — command palette (`Ctrl+K` / `⌘K`) untuk mencari tugas, catatan, project, dan acara.
- **Pengingat harian** — pengingat pukul 08.00 waktu lokal dengan dukungan notifikasi browser.
- **Tema otomatis** — mengikuti mode terang/gelap perangkat secara langsung tanpa tombol manual.
- **Bahasa Indonesia** — seluruh antarmuka, format tanggal, dan pesan error menggunakan bahasa Indonesia.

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
3. Route `/api/chat` memakai timeout 20 detik per percobaan, maksimal 1 retry untuk 429/500/503/timeout, lalu satu kali fallback ke `GEMINI_FALLBACK_MODEL` bila model utama masih timeout atau 503.
4. Jika `GEMINI_API_KEY` kosong, fitur lain tetap berjalan dan chatbot menampilkan pesan bahwa layanan AI belum dikonfigurasi.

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
- Perubahan data yang diusulkan AI hanya diterapkan setelah pengguna menekan tombol konfirmasi.
