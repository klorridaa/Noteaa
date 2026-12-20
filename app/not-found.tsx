import Link from "next/link"
import { Home, SearchX } from "lucide-react"
import { AppShell } from "@/components/app-shell"
import { Button } from "@/components/ui/button"

export default function NotFound() {
  return (
    <AppShell>
      <main className="mx-auto flex min-h-[55dvh] w-full max-w-xl flex-col items-center justify-center gap-4 px-4 text-center">
        <span className="flex size-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
          <SearchX className="size-7" aria-hidden="true" />
        </span>
        <h1 className="text-xl font-bold text-foreground">Halaman tidak ditemukan</h1>
        <p className="text-sm text-muted-foreground">Tautan mungkin sudah berubah atau halaman tidak tersedia.</p>
        <Button asChild className="min-h-11">
          <Link href="/dashboard">
            <Home className="size-4" />
            Kembali ke Dashboard
          </Link>
        </Button>
      </main>
    </AppShell>
  )
}
