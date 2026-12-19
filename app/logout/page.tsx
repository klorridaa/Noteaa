"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { useClerk } from "@clerk/nextjs"
import { Loader2, LogOut } from "lucide-react"
import { toast } from "sonner"
import { AppShell } from "@/components/app-shell"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"

export default function LogoutPage() {
  const router = useRouter()
  const { signOut } = useClerk()
  const [busy, setBusy] = useState(false)

  async function handleSignOut() {
    if (busy) return
    setBusy(true)
    try {
      await signOut({ redirectUrl: "/sign-in" })
    } catch {
      toast.error("Gagal keluar dari akun. Silakan coba lagi.")
      setBusy(false)
    }
  }

  return (
    <AppShell>
      <div className="flex min-h-[60dvh] items-center justify-center">
        <Card className="w-full max-w-md gap-5 rounded-2xl p-6 text-center shadow-card">
          <div className="mx-auto flex size-16 items-center justify-center rounded-2xl bg-primary/12 text-primary">
            <LogOut className="size-8" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-xl font-bold text-foreground">Keluar dari Noteaa?</h2>
            <p className="text-sm leading-relaxed text-muted-foreground">
              Kamu perlu masuk kembali untuk melihat tugas, catatan, dan jadwalmu. Datamu tetap tersimpan aman.
            </p>
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <Button
              type="button"
              variant="outline"
              className="flex-1"
              onClick={() => router.back()}
              disabled={busy}
            >
              Batal
            </Button>
            <Button
              type="button"
              variant="destructive"
              className="flex-1"
              onClick={() => void handleSignOut()}
              disabled={busy}
            >
              {busy ? <Loader2 className="size-4 animate-spin" /> : <LogOut className="size-4" />}
              {busy ? "Keluar..." : "Ya, keluar"}
            </Button>
          </div>
        </Card>
      </div>
    </AppShell>
  )
}
