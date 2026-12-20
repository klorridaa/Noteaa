"use client"

import Link from "next/link"
import { useMemo, useState } from "react"
import { useUser } from "@clerk/nextjs"
import {
  AlertCircle,
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  CheckSquare,
  ChevronRight,
  Clock,
  FolderKanban,
  Loader2,
  Sparkles,
  TrendingUp,
  type LucideIcon,
} from "lucide-react"
import { toast } from "sonner"
import { ErrorState, PageSkeleton } from "@/components/shared/states"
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

type DashboardStat = {
  href: string
  label: string
  value: string
  helper: string
  icon: LucideIcon
  tone: string
  progress?: number
}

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

  const stats: DashboardStat[] = [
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
      progress: derived.overallProgress,
    },
  ]

  return (
    <div className="space-y-5 animate-fade-in">
      {today ? (
        <section className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-base font-semibold leading-tight text-foreground">
              {firstName ? `Halo, ${firstName}.` : "Halo."}
            </p>
            <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
              <CalendarDays className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{formatDateId(today, "long")}</span>
            </p>
          </div>
          <Button
            asChild
            size="sm"
            className="h-10 rounded-full px-4 text-xs font-semibold shadow-sm sm:h-11 sm:text-sm"
          >
            <Link href="/chatbot">
              <Sparkles className="size-4" aria-hidden="true" />
              Tanya Asisten AI
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </Button>
        </section>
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

      <div className="grid auto-rows-fr grid-cols-2 gap-3 md:grid-cols-4">
        {stats.map((stat) => (
          <Link
            key={stat.label}
            href={stat.href}
            className="group relative flex h-full min-w-0 flex-col gap-2.5 rounded-2xl border border-border bg-card p-3 shadow-card transition-all hover:border-primary/35 hover:shadow-pop/30 focus-visible:ring-2 focus-visible:ring-ring sm:p-4"
          >
            <div className="flex w-full items-start justify-between gap-2">
              <span className={`flex size-9 shrink-0 items-center justify-center rounded-xl ${stat.tone}`}>
                <stat.icon className="size-5" aria-hidden="true" />
              </span>
              <ChevronRight
                className="mt-1 size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary"
                aria-hidden="true"
              />
            </div>
            <div className="w-full min-w-0">
              <p className="text-[11px] font-medium text-muted-foreground sm:text-xs">{stat.label}</p>
              <p className="mt-0.5 truncate text-xl font-extrabold leading-tight text-foreground sm:text-2xl">
                {stat.value}
              </p>
              {typeof stat.progress === "number" ? (
                <Progress
                  value={stat.progress}
                  className="mt-2 h-1.5"
                  aria-label={`Progres keseluruhan ${stat.progress}%`}
                />
              ) : null}
              <p
                className="mt-1 line-clamp-2 text-[11px] leading-snug text-muted-foreground sm:text-xs"
                title={stat.helper}
              >
                {stat.helper}
              </p>
            </div>
          </Link>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-2xl border border-border bg-card p-4 shadow-card">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-base font-bold text-foreground">Fokus hari ini</h2>
              <p className="text-xs text-muted-foreground">Tugas hari ini dan yang terlambat</p>
            </div>
            <Link
              href="/tasks"
              className="inline-flex min-h-11 shrink-0 items-center gap-1 whitespace-nowrap rounded-xl px-2 text-xs font-semibold text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring"
            >
              Lihat semua
              <ChevronRight className="size-4" />
            </Link>
          </div>

          {focusTasks.length === 0 ? (
            <div className="flex items-start gap-3 rounded-xl border border-dashed border-border bg-background/40 p-3.5">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <CheckCircle2 className="size-5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-foreground">Tidak ada tugas mendesak</p>
                <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                  Tugas yang jatuh tempo hari ini atau terlambat akan muncul di sini.
                </p>
              </div>
            </div>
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
              <div className="min-w-0">
                <h2 className="text-base font-bold text-foreground">Acara terdekat</h2>
                <p className="text-xs text-muted-foreground">Jadwal mendatang di kalendermu</p>
              </div>
              <Link
                href="/calendar"
                className="inline-flex min-h-11 shrink-0 items-center gap-1 whitespace-nowrap rounded-xl px-2 text-xs font-semibold text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring"
              >
                Lihat semua
                <ChevronRight className="size-4" />
              </Link>
            </div>

            {derived.upcoming.length === 0 ? (
              <div className="flex items-start gap-3 rounded-xl border border-dashed border-border bg-background/40 p-3.5">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-info/12 text-info">
                  <CalendarDays className="size-5" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground">Belum ada acara mendatang</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                    Jadwalkan acara agar tidak terlewat.
                  </p>
                </div>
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
              <div className="min-w-0">
                <h2 className="text-base font-bold text-foreground">Progres project</h2>
                <p className="text-xs text-muted-foreground">Berdasarkan tugas terkait</p>
              </div>
              <Link
                href="/project"
                className="inline-flex min-h-11 shrink-0 items-center gap-1 whitespace-nowrap rounded-xl px-2 text-xs font-semibold text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring"
              >
                Lihat semua
                <ChevronRight className="size-4" />
              </Link>
            </div>

            {derived.projectProgress.length === 0 ? (
              <div className="flex items-start gap-3 rounded-xl border border-dashed border-border bg-background/40 p-3.5">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <FolderKanban className="size-5" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground">Belum ada project</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                    Buat project untuk memantau progres tugas besar.
                  </p>
                </div>
              </div>
            ) : (
              <ul className="space-y-3">
                {derived.projectProgress.slice(0, 4).map((project) => (
                  <li key={project.id} className="flex items-start gap-2.5">
                    <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                      <FolderKanban className="size-4" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <Link
                          href="/project"
                          title={project.name}
                          className="min-w-0 break-words text-sm font-medium leading-snug text-foreground hover:underline"
                        >
                          {project.name}
                        </Link>
                        <span className="shrink-0 text-xs font-semibold text-muted-foreground">
                          {project.progress}%
                        </span>
                      </div>
                      <Progress
                        value={project.progress}
                        className="mt-1.5 h-1.5"
                        aria-label={`Progres ${project.name}`}
                      />
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        {project.completed} dari {project.total} tugas selesai
                      </p>
                    </div>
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
