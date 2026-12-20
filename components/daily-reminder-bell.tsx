"use client"

import { useEffect, useRef, useState } from "react"
import { Bell } from "lucide-react"
import { useAuth } from "@clerk/nextjs"
import { Button } from "@/components/ui/button"
import { useUserCollection } from "@/hooks/use-user-collection"
import { todayKey } from "@/lib/date"
import type { PreferencesRecord } from "@/lib/user-data"

const DEFAULT_MESSAGE = "Pengingat pencatatan rutin setiap hari pukul 08.00."

export function DailyReminderBell() {
  const { userId } = useAuth()
  const { items: preferences } = useUserCollection<PreferencesRecord>("settings")
  const [open, setOpen] = useState(false)
  const [unread, setUnread] = useState(false)
  const [message, setMessage] = useState(DEFAULT_MESSAGE)
  const containerRef = useRef<HTMLDivElement | null>(null)

  const remindersEnabled = preferences[0]?.dailyLogReminder ?? true
  const browserNotificationsEnabled = preferences[0]?.pushNotifications === true

  useEffect(() => {
    if (!userId || !remindersEnabled) {
      setUnread(false)
      return
    }
    const storageKey = `noteaa:daily-reminder:${userId}`
    let timer: ReturnType<typeof setTimeout> | undefined

    function readReminder() {
      try {
        const value = localStorage.getItem(storageKey)
        if (!value) return null
        const parsed: unknown = JSON.parse(value)
        if (
          typeof parsed === "object" &&
          parsed !== null &&
          "date" in parsed &&
          typeof parsed.date === "string" &&
          "read" in parsed &&
          typeof parsed.read === "boolean"
        ) {
          return { date: parsed.date, read: parsed.read }
        }
      } catch {
        console.warn("Could not read the saved daily reminder state.")
      }
      return null
    }

    function scheduleNextReminder() {
      const now = new Date()
      const next = new Date(now)
      next.setHours(8, 0, 0, 0)
      if (next <= now) next.setDate(next.getDate() + 1)
      timer = setTimeout(fireReminder, Math.max(1_000, next.getTime() - now.getTime()))
    }

    function fireReminder() {
      const today = todayKey()
      if (readReminder()?.date !== today) {
        try {
          localStorage.setItem(storageKey, JSON.stringify({ date: today, read: false }))
        } catch {
          console.warn("Could not save the daily reminder state.")
        }
        setUnread(true)
        setMessage("Waktunya mencatat rutinitas harian. Catat aktivitas atau progresmu hari ini.")

        if (
          browserNotificationsEnabled &&
          "Notification" in window &&
          Notification.permission === "granted"
        ) {
          try {
            new Notification("Waktunya mencatat di Noteaa", {
              body: "Catat aktivitas atau progres rutinitasmu hari ini.",
              icon: "/icon.svg",
            })
          } catch (error) {
            console.warn("Could not display the daily browser notification.", error)
          }
        }
      }
      scheduleNextReminder()
    }

    const saved = readReminder()
    if (saved?.date === todayKey()) {
      setUnread(!saved.read)
      if (!saved.read) {
        setMessage("Waktunya mencatat rutinitas harian. Catat aktivitas atau progresmu hari ini.")
      }
      scheduleNextReminder()
    } else if (new Date().getHours() >= 8) {
      fireReminder()
    } else {
      setUnread(false)
      scheduleNextReminder()
    }

    return () => {
      if (timer !== undefined) clearTimeout(timer)
    }
  }, [browserNotificationsEnabled, remindersEnabled, userId])

  useEffect(() => {
    if (!open) return
    function onPointerDown(event: MouseEvent | TouchEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false)
    }
    document.addEventListener("mousedown", onPointerDown)
    document.addEventListener("touchstart", onPointerDown)
    document.addEventListener("keydown", onKeyDown)
    return () => {
      document.removeEventListener("mousedown", onPointerDown)
      document.removeEventListener("touchstart", onPointerDown)
      document.removeEventListener("keydown", onKeyDown)
    }
  }, [open])

  function toggleOpen() {
    const nextOpen = !open
    setOpen(nextOpen)
    if (nextOpen && unread && userId) {
      setUnread(false)
      try {
        localStorage.setItem(
          `noteaa:daily-reminder:${userId}`,
          JSON.stringify({ date: todayKey(), read: true }),
        )
      } catch {
        console.warn("Could not mark the daily reminder as read.")
      }
    }
  }

  return (
    <div ref={containerRef} className="relative">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label="Notifikasi pengingat harian"
        aria-expanded={open}
        aria-controls="daily-reminder-panel"
        onClick={toggleOpen}
        className="relative rounded-xl"
      >
        <Bell className="size-5" />
        {unread ? (
          <span className="absolute right-2.5 top-2.5 size-2 rounded-full bg-destructive ring-2 ring-background" />
        ) : null}
      </Button>
      {open ? (
        <div
          id="daily-reminder-panel"
          role="status"
          className="animate-pop absolute right-0 top-full z-50 mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-2xl border border-border bg-popover p-4 text-sm text-popover-foreground shadow-pop"
        >
          <p className="font-semibold">Pengingat harian</p>
          <p className="mt-1 text-muted-foreground">{remindersEnabled ? message : DEFAULT_MESSAGE}</p>
          <p className="mt-2 text-xs text-muted-foreground">
            {remindersEnabled
              ? "Pengingat aktif pukul 08.00 waktu lokal."
              : "Pengingat harian sedang dimatikan di Pengaturan."}
          </p>
        </div>
      ) : null}
    </div>
  )
}
