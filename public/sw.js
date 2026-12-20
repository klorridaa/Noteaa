/*
 * Noteaa service worker.
 *
 * Aturan penting:
 * - JANGAN pernah men-cache respons API, halaman berisi data pengguna, atau
 *   navigasi biasa. Hanya aset statis dan halaman offline yang disimpan.
 * - Navigasi selalu network-first; saat offline tampilkan /offline.
 */
const CACHE_NAME = "noteaa-static-v2";
const OFFLINE_URL = "/offline";
const PRECACHE = [
  OFFLINE_URL,
  "/manifest.webmanifest",
  "/android-chrome-192x192.png",
  "/android-chrome-512x512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  );
});

function isCacheableStaticAsset(url) {
  if (url.origin !== self.location.origin) return false;
  const p = url.pathname;
  // Hanya aset statis Next.js dan ikon/manifest aplikasi.
  return (
    p.startsWith("/_next/static/") ||
    p.startsWith("/android-chrome-") ||
    p === "/manifest.webmanifest" ||
    p === "/icon.svg" ||
    p === "/icon-light-32x32.png" ||
    p === "/icon-dark-32x32.png" ||
    p === "/apple-icon.png"
  );
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);

  // Jangan pernah menyentuh API, auth Clerk, atau origin lain.
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/__clerk")) return;

  // Navigasi: network-first, fallback ke halaman offline. Respons tidak di-cache.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(() =>
        caches.match(OFFLINE_URL).then((cached) => cached || Response.error()),
      ),
    );
    return;
  }

  // Aset statis: cache-first, lalu simpan salinan di cache.
  if (isCacheableStaticAsset(url)) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((response) => {
          if (response && response.ok && response.type === "basic") {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        });
      }),
    );
  }
});
