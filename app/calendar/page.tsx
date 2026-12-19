import type { Metadata } from "next"
import { Suspense } from "react"
import { AppShell } from "@/components/app-shell"
import { CalendarContent } from "@/components/calendar/calendar-content"
import { PageSkeleton } from "@/components/shared/states"

export const metadata: Metadata = { title: "Kalender" }

export default function CalendarPage() {
  return (
    <AppShell>
      <Suspense fallback={<PageSkeleton />}>
        <CalendarContent />
      </Suspense>
    </AppShell>
  )
}
