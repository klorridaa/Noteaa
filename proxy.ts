import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server"

// Rute publik yang wajib bisa diakses tanpa login, termasuk berkas verifikasi
// Trusted Web Activity (Digital Asset Links), manifest PWA, service worker,
// halaman offline, dan ikon aplikasi. Jangan hapus entri di sini: middleware
// Clerk akan mengalihkan berkas tersebut ke /sign-in dan verifikasi TWA gagal.
const isPublicRoute = createRouteMatcher([
  "/sign-in(.*)",
  "/sign-up(.*)",
  "/.well-known/(.*)",
  "/manifest.webmanifest",
  "/sw.js",
  "/offline",
  "/android-chrome-(.*)",
  "/icon.svg",
  "/icon-light-32x32.png",
  "/icon-dark-32x32.png",
  "/apple-icon.png",
  "/favicon.ico",
])

export default clerkMiddleware(async (auth, request) => {
  const isApiRequest = request.nextUrl.pathname.startsWith("/api/")
  // API handlers return a JSON 401 themselves; Clerk's default browser redirect
  // would otherwise turn unauthenticated API responses into a misleading 307.
  if (!isPublicRoute(request) && !isApiRequest) {
    await auth.protect()
  }
})

export const config = {
  matcher: [
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/__clerk/:path*",
    "/(api|trpc)(.*)",
  ],
}
