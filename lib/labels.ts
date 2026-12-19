import { diffInDays, formatDateId } from "@/lib/date"
import type { ProjectRecord, TaskRecord } from "@/lib/user-data"

export type TaskPriority = "High" | "Medium" | "Low"

export const PRIORITY_LABELS: Record<TaskPriority, string> = {
  High: "Tinggi",
  Medium: "Sedang",
  Low: "Rendah",
}

export const PRIORITY_ORDER: Record<TaskPriority, number> = {
  High: 0,
  Medium: 1,
  Low: 2,
}

export function isPriority(value: unknown): value is TaskPriority {
  return value === "High" || value === "Medium" || value === "Low"
}

export function priorityLabel(value: unknown): string {
  return isPriority(value) ? PRIORITY_LABELS[value] : "Sedang"
}

export function isTaskOverdue(task: Pick<TaskRecord, "completed" | "dueDate">, today: string | null): boolean {
  if (!today) return false
  return !task.completed && Boolean(task.dueDate) && task.dueDate < today
}

export function normalizeProjectName(value: string): string {
  return value.trim().toLocaleLowerCase("id-ID")
}

/** Normalise arbitrary tag lists: trim, drop empties, dedupe case-insensitively. */
export function cleanTags(tags: unknown): string[] {
  if (!Array.isArray(tags)) return []
  const seen = new Set<string>()
  const result: string[] = []
  for (const tag of tags) {
    if (typeof tag !== "string") continue
    const trimmed = tag.trim().slice(0, 40)
    if (!trimmed) continue
    const key = trimmed.toLocaleLowerCase("id-ID")
    if (seen.has(key)) continue
    seen.add(key)
    result.push(trimmed)
    if (result.length >= 10) break
  }
  return result
}

export function parseTagsInput(value: string): string[] {
  return cleanTags(value.split(","))
}

export type ProjectProgress = {
  id: string
  name: string
  dueDate: string
  total: number
  completed: number
  active: number
  progress: number
}

export function getProjectProgress(projects: ProjectRecord[], tasks: TaskRecord[]): ProjectProgress[] {
  const counts = new Map<string, { total: number; completed: number }>()
  for (const task of tasks) {
    const key = normalizeProjectName(task.project ?? "")
    if (!key) continue
    const entry = counts.get(key) ?? { total: 0, completed: 0 }
    entry.total += 1
    if (task.completed) entry.completed += 1
    counts.set(key, entry)
  }

  return projects.map((project) => {
    const entry = counts.get(normalizeProjectName(project.name)) ?? { total: 0, completed: 0 }
    const progress = entry.total ? Math.round((entry.completed / entry.total) * 100) : 0
    return {
      id: project.id,
      name: project.name,
      dueDate: project.dueDate ?? "",
      total: entry.total,
      completed: entry.completed,
      active: entry.total - entry.completed,
      progress,
    }
  })
}

export function describeDueDate(dueDate: string, today: string | null): string {
  if (!dueDate) return ""
  const formatted = formatDateId(dueDate, "short")
  if (!today) return formatted
  const diff = diffInDays(today, dueDate)
  if (diff === null) return formatted
  if (diff === 0) return `Hari ini · ${formatted}`
  if (diff === 1) return `Besok · ${formatted}`
  if (diff === 2) return `Lusa · ${formatted}`
  return formatted
}
