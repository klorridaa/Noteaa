import { Suspense } from "react"
import { AppShell } from "@/components/app-shell"
import { NotesContent } from "@/components/notes/notes-content"
import { PageSkeleton } from "@/components/shared/states"

export default function NotesPage() {
  return (
    <AppShell>
      <Suspense fallback={<PageSkeleton />}>
        <NotesContent />
      </Suspense>
    </AppShell>
  )
}
