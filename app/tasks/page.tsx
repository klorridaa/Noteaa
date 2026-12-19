import type { Metadata } from "next"
import { Suspense } from "react"
import { AppShell } from "@/components/app-shell"
import { PageSkeleton } from "@/components/shared/states"
import { TasksContent } from "@/components/tasks/tasks-content"

export const metadata: Metadata = { title: "Tugas" }

export default function TasksPage() {
  return (
    <AppShell>
      <Suspense fallback={<PageSkeleton />}>
        <TasksContent />
      </Suspense>
    </AppShell>
  )
}
