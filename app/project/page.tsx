import type { Metadata } from "next"
import { Suspense } from "react"
import { AppShell } from "@/components/app-shell"
import { ProjectContent } from "@/components/project/project-content"
import { PageSkeleton } from "@/components/shared/states"

export const metadata: Metadata = { title: "Project" }

export default function ProjectPage() {
  return (
    <AppShell>
      <Suspense fallback={<PageSkeleton />}>
        <ProjectContent />
      </Suspense>
    </AppShell>
  )
}
