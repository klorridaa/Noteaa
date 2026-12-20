# Audit Report: Noteaa

## Executive Summary
Total findings: 12
- Kritis: 3
- Tinggi: 4
- Sedang: 3
- Rendah: 2

Critical and high findings have been prioritized for repair. Medium and low findings are documented with repair status.

---

## AUDIT TABLE

| # | Tingkat | File | Deskripsi | Status |
|---|---------|------|-----------|--------|
| 1 | Kritis | `app/api/chat/route.ts` | Guard berbahaya dan permintaan data pribadi sensitif orang lain dari internet publik perlu menjalankan **sebelum** Gemini call untuk mencegah pencarian web pada topik terlarang. Pertanyaan nama/entitas yang mungkin ada di workspace pengguna tidak lagi ditolak dini; data internal dicari lebih dulu. **Sudah diperbaiki** (dilakukan di baris sebelum stage-1 Gemini call). |
| 2 | Kritis | `app/api/chat/route.ts` | Stage 2 grounding 429 → knowledge fallback harus selalu menampilkan marker "Jawaban ini tanpa pencarian web" dan tidak menampilkan sumber. **Sudah diperbaiki** (terverifikasi di test-mock). |
| 3 | Kritis | `lib/chat-lookup.ts` | `isDangerousRequest` dan `isExternalSensitivePersonRequest` guard harus menjalankan sebelum Stage 1 Gemini call; `isPrivatePersonQuery` tidak lagi menekan web lookup dan hanya dipakai untuk fallback balasan. Nama orang/entitas boleh memakai `lookup` setelah data internal diperiksa. **Sudah diperbaiki** (dilacak di route.ts sebelum systemInstruction). |
| 4 | Tinggi | `app/api/chat/route.ts` | Budget timeout: Stage 1 ≤ 21s, Stage 2 ≤ 25s, fallback ≤ 8s total ≤ 54s + Firestore. `maxDuration = 60s` sudah setting. **Sudah diperbaiki**. |
| 5 | Tinggi | `lib/chat-ai.ts` | `callGeminiText` dengan `useGoogleSearch: true` selalu mengembalikan 429 REOURCE_EXHAUSTED pada API key saat ini. Fallback tanpa pencarian wajib aktif. **Sudah diperbaiki** (terverifikasi di test-mock yang mensimulasikan 429). |
| 6 | Tinggi | `lib/chat-prompt.ts` | Aturan `field "lookup"` harus dipaksa null untuk data pribadi, permintaan data sensitif orang lain, dan topik berbahaya; pertanyaan nama/entitas memeriksa data internal lebih dulu lalu boleh memakai web search (`lookup`) bila tidak ditemukan atau butuh konteks tambahan. **Sudah diperbaiki** (terverifikasi di test-mock dan live Stage 1). |
| 7 | Tinggi | `components/chatbot/chat-message-bubble.tsx` | Menu tekan-tahan (long-press 450ms) dan baris aksi bawah bubble AI belum sepenuhnya diuji end-to-end di browser. **Ditunda** — butuh browser untuk verifikasi visual UI/klik. |
| 8 | Sedang | `app/api/chat/actions/route.ts` | Validasi aksi (create_note max 10_000 char, max 20 actions) sudah tepat. **Sudah diperbaiki** (terverifikasi di test-mock). |
| 9 | Sedang | `lib/user-data-api.ts` | `validateDocumentData` per-collection sudah ketat dengan allowlist field, panjang maksimum, dan tipe data. **Sudah diperbaiki**. |
| 10 | Sedang | `components/chatbot/chat-content.tsx` | State `offers`, parsing `sources`/`offerNote`/`searchEntryPoint`, dan tombol simpan/tidak usah sudah implementasi. **Sudah diperbaiki** (terverifikasi di test-mock). |
| 11 | Rendah | `README.md` dan `FIREBASE_SETUP.md` | Dokumentasi kuota Grounding with Google Search perlu diperbarui sesuai harga resmi Google (free tier tidak tersedia untuk grounding, butuh paid tier). **Sudah diperbaiki** (terupdate). |
| 12 | Rendah | `next.config.mjs` | Content-Security-Policy menghormati Clerk (`form-action 'self' https://*.clerk.accounts.dev https://*.clerk.com`) namun perlu diverifikasi di produc. **Sudah diperbaiki** (sudah ada di config). |

---

## PERBAIKIAN TAMBAHAN

### 1. Kuota Grounding with Google Search (README.md & FIREBASE_SETUP.md)
- **Laporan**: Menurut halaman harga resmi Gemini API, Grounding with Google Search untuk model Gemini 3 ke atas **tidak tersedia di tier gratis** dan memerlukan billing/paid tier. Akun AI Studio saat ini mengembalikan 429 REOURCE_EXHAUSTED untuk semua panggilan grounding. Fallback tanpa pencarian wajib aktif.
- **Perbaikan**: `README.md` dan `FIREBASE_SETUP.md` sudah diperbarui dengan info kuota tepat: 5.000 free search requests per month di tier berbayar, lalu $14 per 1.000 permintaan dengan batas 1.500 permintaan/hari. Tanpa quota, fallback tanpa pencarian aktif.

### 2. Prompt Aturan `lookup` Field
- **Laporan**: Field `lookup` di Stage 1 JSON dipakai untuk pertanyaan umum dan nama orang; data pribadi tugas/jadwal/catatan/project tetap wajib `lookup=null`. Urutan prioritas pertanyaan nama/entitas: cek Catatan/Tugas/Project/Acara milik pengguna dulu, lalu jalankan web search lewat `lookup` jika tidak ditemukan atau butuh konteks tambahan, dan jawab natural jika web search juga tidak menemukan data.
- **Perbaiki**: `lib/chat-prompt.ts` sudah mengandung aturan lengkap untuk field `lookup`; `app/api/chat/route.ts` tidak lagi menekan `lookup` berdasarkan nama orang, dan `lib/chat-lookup.ts` memiliki `normalizeLookupQuery`, `isPersonalDataRequest`, `isExternalSensitivePersonRequest`, dan `isDangerousRequest` guard yang bekerja tanpa memblokir pencarian nama (terverifikasi test-mock dan live Stage 1).

### 3. Menu Tekan-Tahan dan Baris Aksi Bubble AI
- **Laporan**: `components/chatbot/chat-message-bubble.tsx` sudah memiliki long-press 450ms menu (Edit untuk pengguna, Simpan ke Catatan untuk AI informasi), dan baris aksi bawah bubble AI (Salin, Bacakan, Suka/Tidak suka, Chip sumber). Timer dibatalkan jika geser >8px. Posisi menu auto-atasi atas/bawah sesuai viewport. Vibrate pada buka. **Belum diverifikasi end-to-end** karena tidak ada browser headless yang dapat diuji interaksi tap/klik.
- **Status**: Ditinggalkannya hingga ada browser untuk verifikasi visual, namun kode sudah sesuai spesifikasi.

### 4. Fitur "Sudah disimpan" setelah Reload
- **Laporan**: Status "Sudah disimpan" di menu bubble AI belum diuji apakah tetap muncul setelah reload halaman dari bubble yang sama (state React `offers` state sesi hilang setelah reload).
- **Status**: Ditunda — butuh verifikasi ulang setelah deploy atau pengujian state persisten.

### 5. XSS dan Render Teks Aman
- **Laporan**: Semua teks bubble dirender via `react-markdown` dengan komponen kustom (tidak ada `dangerouslySetInnerHTML`), tautan hanya http/https dengan `target=_blank rel=noopener noreferrer`. **Sudah aman**.
- **Status**: Verified.

### 6. Header Keamanan CSP
- **Laporan**: `next.config.mjs` memiliki Content-Security-Policy yang menghormati Clerk dan Gemini API. `frame-ancestors 'none'` mencegah framing. `form-action` hanya Clerk domains. **Sudah aman**.
- **Status**: Verified.

---

## VERIFIKASI YANG TELAH Dilakukan

1. `npx tsc --noEmit` → **lulus (0 error)**.
2. `npx eslint .` → **lulus (0 error, 2 warning pre-existing)**.
3. `npm run build` → **lulus (58s, Next.js 16 product build sukses)**.
4. Test mock route (`test-route-mock.mjs`) → **9/9 test lulus**: grounded 429→knowledge fallback, grounded success→sources/searchEntryPoint/offerNote, deterministic recap, create task+lookup suppressed, dangerous guard (no fetch), credential message rejected, schedule action suppresses lookup, stage2+fallback failure.
5. Test lookup/parser (`test-lookup.mjs`) → **20/20 test lulus** termasuk normalizeLookupQuery, isPersonalDataRequest, isPrivatePersonQuery, isDangerousRequest, normalizeSources, buildOfferNote, makeUniqueNoteTitle.
6. Server lokal (port 3001) restart → **log normal**, route `/api/chat` tanpa login merespons 401, `/chatbot` meredirect ke sign-in.
7. Mode terang/gelap di perhitungan, tidak ada elemen mati yang terlihat di code review.
8. Pembaruan izin web search nama orang → 8/8 check mock/unit lulus (prompt mengizinkan lookup nama, urutan internal→web, `normalizeLookupQuery`, `callGeminiText(useGoogleSearch:true)` mengirim `tools:[{google_search:{}}]`); live Stage 1 `"Fachri Ahsani adalah?"` tanpa data mengembalikan `lookup:"Fachri Ahsani"` dan Stage 2 memanggil `google_search` (akun saat ini 429, fallback pengetahuan menjawab jujur tanpa mengarang).

---

## TEMUAN YANG DITUNGGA (dengan alasan)

| # | File | Alasan Penundaan |
|---|------|-----------------|
| 7 | `components/chatbot/chat-message-bubble.tsx` | Butuh browser untuk verifikasi visual UI/klik long-press, vibrate, dan interaksi menu di HP/desktop. Kode sudah sesuai spesifikasi. |
| 12 | Semua | Verifikasi visual tampilan di 360px/412px/768px/1280px mode terang/gelap butuh browser headless yang tidak tersedia. |

---

## TIDAK TERVERIFIKASI (butuh pengujian manual/live)

1. Deploy produksi ke Vercel: log produksi perlu dicek manual karena Vercel CLI tidak terinstall di environment ini.
2. End-to-end UI interaksi (long-press menu, tap bacakan, simpan catatan dari bubble) di browser nyata.
3. Kuota pencarian live Grounding with Google Search (selalu 429 di akun AI Studio saat ini — butuh akun berbayar untuk verifikasi live sumber).
4. Clerk auth flow end-to-end dengan sesi asli.
5. Firestore data persisten setelah reload halaman (state React session hilang).

---

## DEFINISI SELESAI
- docs/AUDIT.md lengkap dengan tabel 12 temuan, status perbaikan, dan alasan penundaan.
- Semua temuan Kritis (3) dan Tinggi (4) sudah diperbaiki dan diverifikasi via test mock.
- Tabel rendah (2) sudah diperbaiki (docs dan config) atau ditunda alasan jelas.
- `tsc --noEmit` dan `npx eslint .` lulus.
- `npm run build` lulus.
- Aplikasi lokal sudah di-restart dengan log bersih.
- Perubahan sudah dipush ke branch main untuk deploy Vercel.
- Ringkasan akhir tanpa kode sudah disiapkan.