"use client"

import Link from "next/link"
import { useMemo, useState } from "react"
import { useUser } from "@clerk/nextjs"
import {
  AlertCircle,
  ArrowRight,
  CalendarDays,
  CheckSquare,
  ChevronRight,
  Clock,
  FolderKanban,
  Loader2,
  Plus,
  TrendingUp,
} from "lucide-react"
import { toast } from "sonner"
import { EmptyState, ErrorState, PageSkeleton } from "@/components/shared/states"
import { Button } from "@/components/ui/button"
import { Progress } from "@/components/ui/progress"
import { useTodayKey } from "@/hooks/use-today"
import { useUserCollection } from "@/hooks/use-user-collection"
import {
  formatDateId,
  formatRelativeDateId,
  formatTimeId,
  isValidDateKey,
} from "@/lib/date"
import {
  describeDueDate,
  getProjectProgress,
  isTaskOverdue,
  priorityLabel,
} from "@/lib/labels"
import type { EventRecord, ProjectRecord, TaskRecord } from "@/lib/user-data"
import { cn } from "@/lib/utils"

export function DashboardPage() {
  const today = useTodayKey()
  const { user } = useUser()
  const {
    items: tasks,
    loading: tasksLoading,
    error: tasksError,
    refresh: refreshTasks,
    updateItem: updateTask,
  } = useUserCollection<TaskRecord>("tasks")
  const {
    items: projects,
    loading: projectsLoading,
    error: projectsError,
    refresh: refreshProjects,
  } = useUserCollection<ProjectRecord>("projects")
  const {
    items: events,
    loading: eventsLoading,
    error: eventsError,
    refresh: refreshEvents,
  } = useUserCollection<EventRecord>("events")
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set())

  const loading = tasksLoading || projectsLoading || eventsLoading || !today
  const error = tasksError ?? projectsError ?? eventsError

  const derived = useMemo(() => {
    if (!today) {
      return {
        todayTasks: [] as TaskRecord[],
        doneToday: 0,
        overdue: [] as TaskRecord[],
        upcoming: [] as EventRecord[],
        focus: [] as TaskRecord[],
        nextEvent: null as EventRecord | null,
        projectProgress: getProjectProgress(projects, tasks),
        overallProgress: 0,
        completedAll: 0,
      }
    }

    const todayTasks = tasks.filter((task) => task.dueDate === today)
    const doneToday = todayTasks.filter((task) => task.completed).length
    const overdue = tasks
      .filter((task) => isTaskOverdue(task, today))
      .sort((a, b) => (a.dueDate ?? "").localeCompare(b.dueDate ?? ""))
    const upcoming = events
      .filter((event) => isValidDateKey(event.date) && event.date >= today)
      .sort((a, b) => {
        const dateDiff = (a.date ?? "").localeCompare(b.date ?? "")
        return dateDiff !== 0 ? dateDiff : (a.time || "99:99").localeCompare(b.time || "99:99")
      })
    const activeToday = tasks
      .filter((task) => !task.completed && task.dueDate === today)
      .sort((a, b) => (a.priority === "High" ? -1 : b.priority === "High" ? 1 : 0))
    const focus = [...overdue, ...activeToday].slice(0, 5)
    const projectProgress = getProjectProgress(projects, tasks).sort((a, b) => {
      if (a.active === 0 && b.active > 0) return 1
      if (b.active === 0 && a.active > 0) return -1
      return b.progress - a.progress
    })
    const completedAll = tasks.filter((task) => task.completed).length
    const overallProgress = tasks.length ? Math.round((completedAll / tasks.length) * 100) : 0

    return {
      todayTasks,
      doneToday,
      overdue,
      upcoming,
      nextEvent: upcoming[0] ?? null,
      projectProgress,
      overallProgress,
      completedAll,
      focus,
    }
  }, [events, projects, tasks, today])

  async function handleToggle(task: TaskRecord) {
    if (busyIds.has(task.id)) return
    setBusyIds((previous) => new Set(previous).add(task.id))
    try {
      await updateTask(task.id, { completed: !task.completed })
      toast.success(task.completed ? "Tugas dibuka kembali." : "Tugas ditandai selesai.")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Status tugas gagal diubah.")
    } finally {
      setBusyIds((previous) => {
        const next = new Set(previous)
        next.delete(task.id)
        return next
      })
    }
  }

  if (loading && !error) {
    return <PageSkeleton />
  }

  const focusTasks = derived.focus
  const todayTaskCount = derived.todayTasks.filter((task) => !task.completed).length
  const firstName = user?.firstName || user?.username || ""

  const stats = [
    {
      href: "/tasks?filter=active",
      label: "Tugas hari ini",
      value: String(todayTaskCount),
      helper: derived.doneToday > 0 ? `${derived.doneToday} selesai hari ini` : "Belum ada yang selesai",
      icon: CheckSquare,
      tone: "bg-primary/12 text-primary",
    },
    {
      href: "/tasks?filter=overdue",
      label: "Terlambat",
      value: String(derived.overdue.length),
      helper: derived.overdue.length > 0 ? "Perlu segera diselesaikan" : "Semua masih terkendali",
      icon: AlertCircle,
      tone:
        derived.overdue.length > 0
          ? "bg-destructive/12 text-destructive"
          : "bg-primary/12 text-primary",
    },
    {
      href: derived.nextEvent ? `/calendar?date=${encodeURIComponent(derived.nextEvent.date)}` : "/calendar",
      label: "Acara terdekat",
      value: derived.nextEvent
        ? formatRelativeDateId(derived.nextEvent.date, today ?? "")
        : "—",
      helper: derived.nextEvent
        ? `${derived.nextEvent.time ? `${formatTimeId(derived.nextEvent.time)} · ` : ""}${derived.nextEvent.title}`
        : "Belum ada acara mendatang",
      icon: CalendarDays,
      tone: "bg-info/12 text-info",
    },
    {
      href: "/project",
      label: "Progres",
      value: `${derived.overallProgress}%`,
      helper: `${derived.completedAll} dari ${tasks.length} tugas selesai`,
      icon: TrendingUp,
      tone: "bg-warning/20 text-warning-foreground dark:text-warning",
    },
  ]

  return (
    <div className="space-y-5 animate-fade-in">
      {today ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-muted-foreground">
            {firstName ? `Halo, ${firstName}. ` : ""}
            <span className="font-medium text-foreground">{formatDateId(today, "long")}</span>
          </p>
          <Button asChild size="sm" className="rounded-xl">
            <Link href="/chatbot">
              Tanya Asisten AI
              <ArrowRight className="size-4" />
            </Link>
          </Button>
        </div>
      ) : null}

      {error ? (
        <ErrorState
          message={error}
          onRetry={() => {
            refreshTasks()
            refreshProjects()
            refreshEvents()
          }}
        />
      ) : null}

      <div className="grid grid-cols-2 gap-3">
        {stats.map((stat) => (
          <Link
            key={stat.label}
            href={stat.href}
            className="group relative flex min-h-28 flex-col justify-between gap-2 rounded-2xl border border-border bg-card p-3.5 shadow-card transition-all hover:border-primary/35 hover:shadow-pop/30 focus-visible:ring-2 focus-visible:ring-ring sm:p-4"
          >
            <div className="flex items-start justify-between gap-2">
              <span className={`flex size-9 items-center justify-center rounded-xl ${stat.tone}`}>
                <stat.icon className="size-5" />
              </span>
              <ChevronRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-medium text-muted-foreground">{stat.label}</p>
              <p className="truncate text-2xl font-extrabold leading-tight text-foreground">{stat.value}</p>
              <p className="mt-0.5 line-clamp-1 text-2xs text-muted-foreground" title={stat.helper}>
                {stat.helper}
              </p>
            </div>
          </Link>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-2xl border border-border bg-card p-4 shadow-card">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-foreground">Fokus hari ini</h2>
              <p className="text-xs text-muted-foreground">Tugas hari ini dan yang terlambat</p>
            </div>
            <Link
              href="/tasks"
              className="inline-flex min-h-11 items-center gap-1 rounded-xl px-2 text-xs font-semibold text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring"
            >
              Lihat semua
              <ChevronRight className="size-4" />
            </Link>
          </div>

          {focusTasks.length === 0 ? (
            <EmptyState
              icon={CheckSquare}
              title="Tidak ada tugas mendesak"
              description="Tugas yang jatuh tempo hari ini atau terlambat akan muncul di sini."
              className="border-0 bg-background/40 py-8"
              action={
                <Button asChild variant="outline" size="sm" className="rounded-xl">
                  <Link href="/tasks?new=1">
                    <Plus className="size-4" />
                    Tambah tugas
                  </Link>
                </Button>
              }
            />
          ) : (
            <ul className="space-y-2">
              {focusTasks.map((task) => {
                const overdue = isTaskOverdue(task, today)
                const busy = busyIds.has(task.id)
                return (
                  <li
                    key={task.id}
                    className={cn(
                      "flex items-center gap-2 rounded-xl border border-border bg-background p-2",
                      overdue && "border-destructive/35",
                    )}
                  >
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={task.completed}
                      aria-label={`Tandai "${task.title}" selesai`}
                      onClick={() => void handleToggle(task)}
                      disabled={busy}
                      className="flex size-11 shrink-0 items-center justify-center rounded-xl hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
                    >
                      <span
                        className={cn(
                          "flex size-6 items-center justify-center rounded-lg border-2 border-input bg-card",
                          overdue && "border-destructive/60",
                        )}
                      >
                        {busy ? <Loader2 className="size-3.5 animate-spin text-muted-foreground" /> : null}
                      </span>
                    </button>
                    <div className="min-w-0 flex-1 py-1">
                      <p className="truncate text-sm font-medium text-foreground">{task.title}</p>
                      <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-2xs text-muted-foreground">
                        <span className={cn(overdue && "font-semibold text-destructive")}>
                          {overdue ? "Terlambat · " : ""}
                          {task.dueDate ? describeDueDate(task.dueDate, today) : ""}
                        </span>
                        <span>Prioritas {priorityLabel(task.priority)}</span>
                      </p>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </section>

        <div className="space-y-4">
          <section className="rounded-2xl border border-border bg-card p-4 shadow-card">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-foreground">Acara terdekat</h2>
                <p className="text-xs text-muted-foreground">Jadwal mendatang di kalendermu</p>
              </div>
              <Link
                href="/calendar"
                className="inline-flex min-h-11 items-center gap-1 rounded-xl px-2 text-xs font-semibold text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring"
              >
                Lihat semua
                <ChevronRight className="size-4" />
              </Link>
            </div>

            {derived.upcoming.length === 0 ? (
              <div className="flex flex-col items-start gap-2 rounded-xl border border-dashed border-border bg-background/40 p-4">
                <p className="text-sm font-medium text-foreground">Belum ada acara mendatang</p>
                <p className="text-xs text-muted-foreground">Jadwalkan acara agar tidak terlewat.</p>
                <Button asChild variant="outline" size="sm" className="rounded-xl">
                  <Link href="/calendar?new=1">
                    <Plus className="size-4" />
                    Tambah acara
                  </Link>
                </Button>
              </div>
            ) : (
              <ul className="space-y-2">
                {derived.upcoming.slice(0, 3).map((event) => (
                  <li key={event.id}>
                    <Link
                      href={`/calendar?date=${encodeURIComponent(event.date)}`}
                      className="flex items-center gap-3 rounded-xl border border-border bg-background p-2.5 transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span className="flex size-11 shrink-0 flex-col items-center justify-center rounded-xl bg-info/12 text-info">
                        <CalendarDays className="size-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-foreground">{event.title}</span>
                        <span className="mt-0.5 flex items-center gap-1 text-2xs text-muted-foreground">
                          <Clock className="size-3" />
                          {formatRelativeDateId(event.date, today ?? "")}
                          {event.time ? ` · ${formatTimeId(event.time)}` : " · Sepanjang hari"}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-2xl border border-border bg-card p-4 shadow-card">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-foreground">Progres project</h2>
                <p className="text-xs text-muted-foreground">Berdasarkan tugas terkait</p>
              </div>
              <Link
                href="/project"
                className="inline-flex min-h-11 items-center gap-1 rounded-xl px-2 text-xs font-semibold text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring"
              >
                Lihat semua
                <ChevronRight className="size-4" />
              </Link>
            </div>

            {derived.projectProgress.length === 0 ? (
              <div className="flex flex-col items-start gap-2 rounded-xl border border-dashed border-border bg-background/40 p-4">
                <p className="text-sm font-medium text-foreground">Belum ada project</p>
                <p className="text-xs text-muted-foreground">Buat project untuk memantau progres tugas besar.</p>
                <Button asChild variant="outline" size="sm" className="rounded-xl">
                  <Link href="/project?new=1">
                    <FolderKanban className="size-4" />
                    Tambah project
                  </Link>
                </Button>
              </div>
            ) : (
              <ul className="space-y-3">
                {derived.projectProgress.slice(0, 4).map((project) => (
                  <li key={project.id} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-sm">
                      <Link
                        href="/project"
                        className="truncate font-medium text-foreground hover:underline"
                      >
                        {project.name}
                      </Link>
                      <span className="shrink-0 text-xs font-semibold text-muted-foreground">
                        {project.completed}/{project.total} · {project.progress}%
                      </span>
                    </div>
                    <Progress value={project.progress} className="h-2" aria-label={`Progres ${project.name}`} />
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}
