"use client"

import { useMemo } from "react"
import Link from "next/link"
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts"
import { BarChart3, PieChart as PieChartIcon, Plus } from "lucide-react"
import { EmptyState, ErrorState, PageSkeleton } from "@/components/shared/states"
import { Button } from "@/components/ui/button"
import { useTodayKey } from "@/hooks/use-today"
import { useUserCollection } from "@/hooks/use-user-collection"
import {
  addDaysToKey,
  formatDateId,
  getWeekdayShortId,
  timestampToDateKey,
} from "@/lib/date"
import { isPriority, priorityLabel } from "@/lib/labels"
import type { TaskRecord } from "@/lib/user-data"

const tooltipStyle = {
  background: "var(--popover)",
  border: "1px solid var(--border)",
  borderRadius: "12px",
  fontSize: "12px",
  color: "var(--popover-foreground)",
  boxShadow: "var(--shadow-pop)",
}

const axisTick = { fill: "var(--chart-text)", fontSize: 11 }

export function AnalyticsContent() {
  const today = useTodayKey()
  const { items: tasks, loading, error, refresh } = useUserCollection<TaskRecord>("tasks")

  const derived = useMemo(() => {
    const active = tasks.filter((task) => !task.completed).length
    const completed = tasks.length - active
    const activityDays = today
      ? Array.from({ length: 7 }, (_, index) => addDaysToKey(today, index - 6))
      : []
    const activityCounts = new Map(activityDays.map((key) => [key, 0]))
    for (const task of tasks) {
      if (typeof task.createdAt !== "number") continue
      const key = timestampToDateKey(task.createdAt)
      if (key && activityCounts.has(key)) {
        activityCounts.set(key, (activityCounts.get(key) ?? 0) + 1)
      }
    }
    const activity = activityDays.map((key) => ({
      key,
      day: getWeekdayShortId(key),
      tanggal: formatDateId(key, "short"),
      Tugas: activityCounts.get(key) ?? 0,
    }))

    const priorityData = (["High", "Medium", "Low"] as const).map((priority) => {
      const list = tasks.filter((task) =>
        (isPriority(task.priority) ? task.priority : "Medium") === priority,
      )
      return {
        name: priorityLabel(priority),
        Selesai: list.filter((task) => task.completed).length,
        Aktif: list.filter((task) => !task.completed).length,
        total: list.length,
      }
    })

    const projectCounts = new Map<string, number>()
    for (const task of tasks) {
      const name = (task.project ?? "").trim() || "Tanpa project"
      projectCounts.set(name, (projectCounts.get(name) ?? 0) + 1)
    }
    const projectData = Array.from(projectCounts.entries())
      .map(([name, Jumlah]) => ({ name, Jumlah }))
      .sort((a, b) => b.Jumlah - a.Jumlah || a.name.localeCompare(b.name, "id"))
      .slice(0, 6)

    return {
      active,
      completed,
      activity,
      priorityData,
      projectData,
      donut: [
        { name: "Selesai", value: completed, color: "var(--chart-1)" },
        { name: "Aktif", value: active, color: "var(--chart-3)" },
      ],
    }
  }, [tasks, today])

  if (loading && !error) {
    return <PageSkeleton />
  }

  const completionRate = tasks.length ? Math.round((derived.completed / tasks.length) * 100) : 0

  return (
    <div className="space-y-4 animate-fade-in">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">
          Ringkasan visual dari {tasks.length} tugas dan {derived.projectData.length} project teratas.
        </p>
        <Button asChild variant="outline" className="rounded-xl sm:w-auto">
          <Link href="/tasks?new=1">
            <Plus className="size-4" />
            Tambah tugas
          </Link>
        </Button>
      </div>

      {error ? <ErrorState message={error} onRetry={refresh} /> : null}

      {!error && tasks.length === 0 ? (
        <EmptyState
          icon={BarChart3}
          title="Belum ada data untuk dianalisis"
          description="Tambahkan tugas pertamamu, lalu grafik aktivitas, prioritas, dan project akan muncul di sini."
          action={
            <Button asChild className="rounded-xl">
              <Link href="/tasks?new=1">
                <Plus className="size-4" />
                Tambah tugas
              </Link>
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <section className="rounded-2xl border border-border bg-card p-4 shadow-card">
            <div className="mb-3">
              <h2 className="text-base font-bold text-foreground">Aktivitas 7 hari</h2>
              <p className="text-xs text-muted-foreground">Jumlah tugas yang kamu buat setiap hari</p>
            </div>
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={derived.activity} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
                  <CartesianGrid stroke="var(--chart-grid)" vertical={false} strokeDasharray="3 3" />
                  <XAxis dataKey="day" tick={axisTick} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={axisTick} axisLine={false} tickLine={false} />
                  <Tooltip
                    contentStyle={tooltipStyle}
                    cursor={{ fill: "var(--accent)", opacity: 0.45 }}
                    labelFormatter={(_, payload) => {
                      const item = payload?.[0]?.payload as { tanggal?: string } | undefined
                      return item?.tanggal ?? ""
                    }}
                    formatter={(value) => [`${value} tugas`, "Dibuat"]}
                  />
                  <Bar dataKey="Tugas" fill="var(--chart-1)" radius={[6, 6, 0, 0]} maxBarSize={34} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>

          <section className="rounded-2xl border border-border bg-card p-4 shadow-card">
            <div className="mb-3">
              <h2 className="text-base font-bold text-foreground">Selesai vs aktif</h2>
              <p className="text-xs text-muted-foreground">
                {completionRate}% dari seluruh tugas sudah selesai
              </p>
            </div>
            <div className="flex flex-col items-center gap-4 sm:flex-row">
              <div className="relative h-48 w-48 shrink-0">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={derived.donut}
                      dataKey="value"
                      nameKey="name"
                      innerRadius={52}
                      outerRadius={78}
                      paddingAngle={derived.completed && derived.active ? 4 : 0}
                      stroke="var(--card)"
                      strokeWidth={2}
                    >
                      {derived.donut.map((entry) => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip contentStyle={tooltipStyle} formatter={(value) => [`${value} tugas`, ""]} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-2xl font-extrabold text-foreground">{tasks.length}</span>
                  <span className="text-2xs text-muted-foreground">total tugas</span>
                </div>
              </div>
              <ul className="w-full flex-1 space-y-2 text-sm">
                <li className="flex items-center justify-between gap-3 rounded-xl bg-background px-3 py-2">
                  <span className="inline-flex items-center gap-2 text-muted-foreground">
                    <span className="size-2.5 rounded-full bg-chart-1" />
                    Selesai
                  </span>
                  <span className="font-semibold text-foreground">{derived.completed}</span>
                </li>
                <li className="flex items-center justify-between gap-3 rounded-xl bg-background px-3 py-2">
                  <span className="inline-flex items-center gap-2 text-muted-foreground">
                    <span className="size-2.5 rounded-full bg-chart-3" />
                    Aktif
                  </span>
                  <span className="font-semibold text-foreground">{derived.active}</span>
                </li>
              </ul>
            </div>
          </section>

          <section className="rounded-2xl border border-border bg-card p-4 shadow-card">
            <div className="mb-3">
              <h2 className="text-base font-bold text-foreground">Tugas per prioritas</h2>
              <p className="text-xs text-muted-foreground">Perbandingan tugas selesai dan aktif</p>
            </div>
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={derived.priorityData} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
                  <CartesianGrid stroke="var(--chart-grid)" vertical={false} strokeDasharray="3 3" />
                  <XAxis dataKey="name" tick={axisTick} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={axisTick} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "var(--accent)", opacity: 0.45 }} />
                  <Bar dataKey="Selesai" stackId="a" fill="var(--chart-1)" radius={[0, 0, 0, 0]} maxBarSize={40} />
                  <Bar dataKey="Aktif" stackId="a" fill="var(--chart-3)" radius={[6, 6, 0, 0]} maxBarSize={40} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>

          <section className="rounded-2xl border border-border bg-card p-4 shadow-card">
            <div className="mb-3 flex items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-foreground">Tugas per project</h2>
                <p className="text-xs text-muted-foreground">Project dengan tugas terbanyak</p>
              </div>
              <PieChartIcon className="size-4 text-muted-foreground" />
            </div>
            {derived.projectData.length === 0 ? (
              <p className="py-10 text-center text-sm text-muted-foreground">Belum ada data project.</p>
            ) : (
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={derived.projectData}
                    layout="vertical"
                    margin={{ top: 4, right: 12, left: 4, bottom: 0 }}
                  >
                    <CartesianGrid stroke="var(--chart-grid)" horizontal={false} strokeDasharray="3 3" />
                    <XAxis type="number" allowDecimals={false} tick={axisTick} axisLine={false} tickLine={false} />
                    <YAxis
                      type="category"
                      dataKey="name"
                      width={92}
                      tick={axisTick}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(value: string) =>
                        value.length > 13 ? `${value.slice(0, 12)}…` : value
                      }
                    />
                    <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "var(--accent)", opacity: 0.45 }} />
                    <Bar dataKey="Jumlah" fill="var(--chart-2)" radius={[0, 6, 6, 0]} maxBarSize={22} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  )
}
