import type { Metadata } from "next"
import { AppShell } from "@/components/app-shell"
import { HelpContent } from "@/components/help/help-content"

export const metadata: Metadata = { title: "Bantuan" }

export default function HelpPage() {
  return (
    <AppShell>
      <HelpContent />
    </AppShell>
  )
}
