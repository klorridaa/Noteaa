"use client"

import { useEffect, useMemo, useState } from "react"
import { useUser } from "@clerk/nextjs"
import { Bell, BellRing, CheckCircle2, Info, Loader2, ShieldCheck, SunMoon } from "lucide-react"
import { toast } from "sonner"
import { ErrorState, PageSkeleton } from "@/components/shared/states"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Card } from "@/components/ui/card"
import { Switch } from "@/components/ui/switch"
import { useUserCollection } from "@/hooks/use-user-collection"
import type { PreferencesRecord } from "@/lib/user-data"

const defaultPreferences: Omit<PreferencesRecord, "id"> = {
  pushNotifications: false,
  dailyLogReminder: true,
  teamUpdates: false,
  theme: "light",
}

export function SettingsContent() {
  const { user, isLoaded } = useUser()
  const { items, loading, error, refresh, setItem } = useUserCollection<PreferencesRecord>("settings")
  const [savingKey, setSavingKey] = useState<"pushNotifications" | "dailyLogReminder" | null>(null)

  const preferences = useMemo(() => {
    const stored = items.find((item) => item.id === "account") ?? items[0]
    return {
      ...defaultPreferences,
      ...(stored ?? {}),
      id: stored?.id ?? "account",
    } as PreferencesRecord
  }, [items])

  const displayName = user?.fullName || user?.username || "Pengguna"
  const email = user?.primaryEmailAddress?.emailAddress || ""
  const initials = displayName
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase()

  const [notificationPermission, setNotificationPermission] = useState<string>("unknown")

  useEffect(() => {
    setNotificationPermission("Notification" in window ? Notification.permission : "unsupported")
  }, [])

  async function savePreferences(next: PreferencesRecord) {
    // Keep legacy fields (teamUpdates, theme) intact so existing Firestore docs stay compatible.
    await setItem("account", {
      pushNotifications: next.pushNotifications,
      dailyLogReminder: next.dailyLogReminder,
      teamUpdates: next.teamUpdates ?? false,
      theme: next.theme ?? "light",
    })
  }

  async function handlePushToggle(checked: boolean) {
    if (savingKey) return
    if (checked) {
      if (!("Notification" in window)) {
        toast.error("Browser ini tidak mendukung notifikasi. Pengingat tetap tersedia lewat lonceng aplikasi.")
        return
      }
      setSavingKey("pushNotifications")
      try {
        const permission = await Notification.requestPermission()
        if (permission !== "granted") {
          toast.error("Izin notifikasi browser belum diberikan. Kamu bisa mengizinkannya dari pengaturan browser.")
          return
        }
        await savePreferences({ ...preferences, pushNotifications: true })
        toast.success("Notifikasi browser diaktifkan.")
      } catch {
        toast.error("Izin notifikasi browser tidak dapat diminta. Coba lagi nanti.")
      } finally {
        setSavingKey(null)
      }
      return
    }

    setSavingKey("pushNotifications")
    try {
      await savePreferences({ ...preferences, pushNotifications: false })
      toast.success("Notifikasi browser dimatikan.")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Preferensi gagal disimpan. Silakan coba lagi.")
    } finally {
      setSavingKey(null)
    }
  }

  async function handleReminderToggle(checked: boolean) {
    if (savingKey) return
    setSavingKey("dailyLogReminder")
    try {
      await savePreferences({ ...preferences, dailyLogReminder: checked })
      toast.success(checked ? "Pengingat harian diaktifkan." : "Pengingat harian dimatikan.")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Preferensi gagal disimpan. Silakan coba lagi.")
    } finally {
      setSavingKey(null)
    }
  }

  if (loading && !error) {
    return <PageSkeleton />
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4 animate-fade-in">
      {error ? <ErrorState message={error} onRetry={refresh} /> : null}

      <Card className="gap-4 rounded-2xl p-4 shadow-card sm:p-5">
        <div className="flex items-center gap-2">
          <ShieldCheck className="size-5 text-primary" />
          <h2 className="text-base font-bold text-foreground">Akun</h2>
        </div>
        <div className="flex items-center gap-4">
          <Avatar className="size-16 border border-border">
            {user?.imageUrl ? <AvatarImage src={user.imageUrl} alt={displayName} /> : null}
            <AvatarFallback className="bg-primary/12 text-lg font-bold text-primary">
              {isLoaded ? initials || "N" : "..."}
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <p className="truncate font-semibold text-foreground">{isLoaded ? displayName : "Memuat akun..."}</p>
            <p className="truncate text-sm text-muted-foreground">{isLoaded ? email : ""}</p>
          </div>
        </div>
        <p className="text-sm leading-relaxed text-muted-foreground">
          Ingin mengubah nama, email, atau foto profil? Buka menu akun di pojok kanan atas aplikasi (atau menu
          Lainnya di HP), lalu pilih Kelola akun.
        </p>
      </Card>

      <Card className="gap-2 rounded-2xl p-4 shadow-card sm:p-5">
        <div className="mb-2 flex items-center gap-2">
          <BellRing className="size-5 text-primary" />
          <h2 className="text-base font-bold text-foreground">Notifikasi</h2>
        </div>

        <div className="flex items-center justify-between gap-3 border-b border-border py-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-foreground">Notifikasi browser</p>
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
              Tampilkan pemberitahuan browser saat pengingat harian berbunyi (hanya saat aplikasi terbuka).
            </p>
            <p className="mt-1 text-2xs text-muted-foreground">
              {notificationPermission === "unsupported"
                ? "Browser ini tidak mendukung notifikasi."
                : notificationPermission === "granted"
                  ? "Izin browser: diizinkan."
                  : notificationPermission === "denied"
                    ? "Izin browser: ditolak. Ubah lewat pengaturan situs di browser."
                    : notificationPermission === "default"
                      ? "Izin browser: belum diminta."
                      : "Memeriksa izin browser..."}
            </p>
          </div>
          <span className="flex min-h-11 min-w-11 shrink-0 items-center justify-center">
            <Switch
              checked={preferences.pushNotifications}
              disabled={Boolean(savingKey)}
              onCheckedChange={(checked) => void handlePushToggle(checked)}
              aria-label="Notifikasi browser"
            />
          </span>
        </div>

        <div className="flex items-center justify-between gap-3 py-3">
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
              <Bell className="size-4 text-muted-foreground" />
              Pengingat pencatatan rutin
            </p>
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
              Pengingat harian pukul 08.00 waktu lokal lewat lonceng notifikasi di bagian atas aplikasi.
            </p>
          </div>
          <span className="flex min-h-11 min-w-11 shrink-0 items-center justify-center">
            <Switch
              checked={preferences.dailyLogReminder}
              disabled={Boolean(savingKey)}
              onCheckedChange={(checked) => void handleReminderToggle(checked)}
              aria-label="Pengingat pencatatan rutin"
            />
          </span>
        </div>

        {savingKey ? (
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" />
            Menyimpan preferensi...
          </p>
        ) : null}
      </Card>

      <Card className="gap-3 rounded-2xl p-4 shadow-card sm:p-5">
        <div className="flex items-center gap-2">
          <SunMoon className="size-5 text-primary" />
          <h2 className="text-base font-bold text-foreground">Tampilan</h2>
        </div>
        <div className="flex items-start gap-2 rounded-xl bg-background p-3">
          <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" />
          <p className="text-sm leading-relaxed text-muted-foreground">
            Tema mengikuti pengaturan terang atau gelap perangkatmu secara otomatis dan langsung berubah saat
            perangkat berganti mode. Tidak perlu pengaturan tema manual.
          </p>
        </div>
      </Card>

      <Alert className="rounded-2xl border-border bg-card">
        <Info className="size-4 text-primary" />
        <AlertDescription className="text-muted-foreground">
          Preferensi notifikasi tersimpan di akunmu, jadi tetap berlaku saat kamu masuk dari perangkat lain.
        </AlertDescription>
      </Alert>
    </div>
  )
}
