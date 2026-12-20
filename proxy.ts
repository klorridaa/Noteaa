import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server"

const isPublicRoute = createRouteMatcher(["/sign-in(.*)", "/sign-up(.*)"])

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