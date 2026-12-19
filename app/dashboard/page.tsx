import type { Metadata } from "next"
import { AppShell } from "@/components/app-shell"
import { DashboardPage } from "@/components/dashboard/dashboard-page"

export const metadata: Metadata = { title: "Dashboard" }

export default function DashboardRoute() {
  return (
    <AppShell>
      <DashboardPage />
    </AppShell>
  )
}
