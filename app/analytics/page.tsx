import type { Metadata } from "next"
import { AppShell } from "@/components/app-shell"
import { AnalyticsContent } from "@/components/analytics/analytics-content"

export const metadata: Metadata = { title: "Analytics" }

export default function AnalyticsPage() {
  return (
    <AppShell>
      <AnalyticsContent />
    </AppShell>
  )
}
