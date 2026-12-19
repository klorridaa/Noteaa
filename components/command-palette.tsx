"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import {
  BarChart3,
  Bot,
  CalendarDays,
  CheckSquare,
  FolderKanban,
  LayoutDashboard,
  Search,
  Settings,
  StickyNote,
} from "lucide-react"
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command"
import { formatDateId } from "@/lib/date"
import type { EventRecord, NoteRecord, ProjectRecord, TaskRecord } from "@/lib/user-data"

type SearchData = {
  tasks: TaskRecord[]
  notes: NoteRecord[]
  projects: ProjectRecord[]
  events: EventRecord[]
}

const quickLinks = [
  { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
  { label: "Tugas", href: "/tasks", icon: CheckSquare },
  { label: "Kalender", href: "/calendar", icon: CalendarDays },
  { label: "Catatan", href: "/notes", icon: StickyNote },
  { label: "Asisten AI", href: "/chatbot", icon: Bot },
  { label: "Project", href: "/project", icon: FolderKanban },
  { label: "Analytics", href: "/analytics", icon: BarChart3 },
  { label: "Pengaturan", href: "/settings", icon: Settings },
]

export function CommandPalette({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const router = useRouter()
  const [data, setData] = useState<SearchData | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault()
        onOpenChange(!open)
      }
    }
    document.addEventListener("keydown", onKeyDown)
    return () => document.removeEventListener("keydown", onKeyDown)
  }, [onOpenChange, open])

  useEffect(() => {
    if (!open) return
    let active = true
    setLoading(true)
    setError(null)

    const collections = ["tasks", "notes", "projects", "events"] as const
    void Promise.all(
      collections.map(async (name) => {
        const response = await fetch(`/api/user-data/${name}`, { cache: "no-store" })
        if (!response.ok) throw new Error("load failed")
        return response.json() as Promise<unknown>
      }),
    )
      .then(([tasks, notes, projects, events]) => {
        if (!active) return
        setData({
          tasks: Array.isArray(tasks) ? (tasks as TaskRecord[]) : [],
          notes: Array.isArray(notes) ? (notes as NoteRecord[]) : [],
          projects: Array.isArray(projects) ? (projects as ProjectRecord[]) : [],
          events: Array.isArray(events) ? (events as EventRecord[]) : [],
        })
      })
      .catch(() => {
        if (active) setError("Data pencarian belum bisa dimuat. Coba lagi sebentar.")
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [open])

  function go(href: string) {
    onOpenChange(false)
    router.push(href)
  }

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Pencarian global"
      description="Cari tugas, catatan, project, dan acara di Noteaa"
    >
      <CommandInput placeholder="Cari tugas, catatan, project, atau acara..." />
      <CommandList className="max-h-[min(70dvh,420px)]">
        <CommandEmpty>
          {loading ? "Memuat data..." : "Tidak ada hasil yang cocok."}
        </CommandEmpty>
        {error ? (
          <p role="alert" className="px-3 py-2 text-sm text-destructive">
            {error}
          </p>
        ) : null}

        <CommandGroup heading="Navigasi">
          {quickLinks.map((item) => (
            <CommandItem key={item.href} value={`halaman ${item.label}`} onSelect={() => go(item.href)}>
              <item.icon className="size-4" />
              <span>{item.label}</span>
            </CommandItem>
          ))}
        </CommandGroup>

        {data && data.tasks.length > 0 ? (
          <>
            <CommandSeparator />
            <CommandGroup heading="Tugas">
              {data.tasks.map((task) => (
                <CommandItem
                  key={task.id}
                  value={`tugas ${task.title ?? ""} ${task.project ?? ""} ${Array.isArray(task.tags) ? task.tags.join(" ") : ""}`}
                  onSelect={() => go(`/tasks?highlight=${encodeURIComponent(task.id)}`)}
                >
                  <CheckSquare className="size-4" />
                  <span className="flex-1 truncate">{task.title}</span>
                  {task.dueDate ? (
                    <span className="text-xs text-muted-foreground">{formatDateId(task.dueDate, "medium")}</span>
                  ) : null}
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        ) : null}

        {data && data.notes.length > 0 ? (
          <>
            <CommandSeparator />
            <CommandGroup heading="Catatan">
              {data.notes.map((note) => (
                <CommandItem
                  key={note.id}
                  value={`catatan ${note.title ?? ""} ${(note.content ?? "").slice(0, 200)}`}
                  onSelect={() => go(`/notes?highlight=${encodeURIComponent(note.id)}`)}
                >
                  <StickyNote className="size-4" />
                  <span className="flex-1 truncate">{note.title || "Tanpa judul"}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        ) : null}

        {data && data.projects.length > 0 ? (
          <>
            <CommandSeparator />
            <CommandGroup heading="Project">
              {data.projects.map((project) => (
                <CommandItem
                  key={project.id}
                  value={`project ${project.name ?? ""}`}
                  onSelect={() => go(`/project?highlight=${encodeURIComponent(project.id)}`)}
                >
                  <FolderKanban className="size-4" />
                  <span className="flex-1 truncate">{project.name}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        ) : null}

        {data && data.events.length > 0 ? (
          <>
            <CommandSeparator />
            <CommandGroup heading="Acara">
              {data.events.map((event) => (
                <CommandItem
                  key={event.id}
                  value={`acara ${event.title ?? ""} ${event.date ?? ""}`}
                  onSelect={() =>
                    go(
                      `/calendar?date=${encodeURIComponent(event.date ?? "")}&highlight=${encodeURIComponent(event.id)}`,
                    )
                  }
                >
                  <CalendarDays className="size-4" />
                  <span className="flex-1 truncate">{event.title}</span>
                  <span className="text-xs text-muted-foreground">
                    {event.date ? formatDateId(event.date, "medium") : ""}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        ) : null}

        {data && !loading && !error ? (
          <p className="flex items-center gap-1.5 px-3 pb-2 pt-1 text-2xs text-muted-foreground">
            <Search className="size-3" />
            Tekan Enter untuk membuka hasil.
          </p>
        ) : null}
      </CommandList>
    </CommandDialog>
  )
}
