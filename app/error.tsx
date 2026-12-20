"use client"

import { AlertTriangle, RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"

export default function Error({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-xl flex-col items-center justify-center gap-4 px-4 text-center">
      <span className="flex size-14 items-center justify-center rounded-2xl bg-destructive/10 text-destructive">
        <AlertTriangle className="size-7" aria-hidden="true" />
      </span>
      <h1 className="text-xl font-bold text-foreground">Halaman mengalami kendala</h1>
      <p className="text-sm text-muted-foreground">Data dan akunmu tetap aman. Muat ulang bagian ini atau kembali ke aplikasi.</p>
      <Button type="button" onClick={reset} className="min-h-11">
        <RefreshCw className="size-4" />
        Coba lagi
      </Button>
    </main>
  )
}
