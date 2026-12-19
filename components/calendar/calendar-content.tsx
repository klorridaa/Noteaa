"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { useSearchParams } from "next/navigation"
import {
  AlertCircle,
  CalendarDays,
  CalendarPlus,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Clock,
  Loader2,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react"
import { toast } from "sonner"
import { ConfirmDialog } from "@/components/shared/confirm-dialog"
import { ResponsiveDialog } from "@/components/shared/responsive-dialog"
import { EmptyState, ErrorState, PageSkeleton } from "@/components/shared/states"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useTodayKey } from "@/hooks/use-today"
import { useUserCollection } from "@/hooks/use-user-collection"
import {
  formatDateId,
  formatMonthLabelId,
  formatTimeId,
  getMonthGrid,
  getMonthKeyFromDateKey,
  isValidDateKey,
  shiftMonthKey,
  todayKey,
} from "@/lib/date"
import { isPriority, isTaskOverdue, priorityLabel } from "@/lib/labels"
import type { EventRecord, TaskRecord } from "@/lib/user-data"
import { cn } from "@/lib/utils"

const weekdayHeaders = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"]

type EventFormValues = { title: string; date: string; time: string }

function EventForm({
  mode,
  initial,
  saving,
  onCancel,
  onSubmit,
}: {
  mode: "create" | "edit"
  initial: EventFormValues
  saving: boolean
  onCancel: () => void
  onSubmit: (values: EventFormValues) => Promise<void>
}) {
  const [values, setValues] = useState<EventFormValues>(initial)
  const [errors, setErrors] = useState<Partial<Record<keyof EventFormValues, string>>>({})
  const [formError, setFormError] = useState<string | null>(null)

  function update<K extends keyof EventFormValues>(key: K, value: EventFormValues[K]) {
    setValues((previous) => ({ ...previous, [key]: value }))
    if (errors[key]) setErrors((previous) => ({ ...previous, [key]: undefined }))
  }

  function validate() {
    const nextErrors: Partial<Record<keyof EventFormValues, string>> = {}
    const title = values.title.trim()
    if (!title) nextErrors.title = "Nama acara wajib diisi."
    else if (title.length > 200) nextErrors.title = "Nama acara maksimal 200 karakter."
    if (!values.date || !isValidDateKey(values.date)) nextErrors.date = "Tanggal acara wajib diisi dengan benar."
    if (values.time && !/^\d{2}:\d{2}$/.test(values.time)) nextErrors.time = "Format waktu tidak valid."
    setErrors(nextErrors)
    return Object.keys(nextErrors).length === 0
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    if (saving) return
    setFormError(null)
    if (!validate()) return
    try {
      await onSubmit(values)
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Acara gagal disimpan. Silakan coba lagi.")
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      {formError ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <span>{formError}</span>
        </div>
      ) : null}

      <div className="space-y-1.5">
        <Label htmlFor="event-title">Nama acara</Label>
        <Input
          id="event-title"
          value={values.title}
          onChange={(event) => update("title", event.target.value)}
          placeholder="Contoh: Rapat tim desain"
          maxLength={200}
          aria-invalid={Boolean(errors.title)}
          autoFocus
        />
        {errors.title ? <p className="text-xs text-destructive">{errors.title}</p> : null}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="event-date">Tanggal</Label>
          <Input
            id="event-date"
            type="date"
            value={values.date}
            onChange={(event) => update("date", event.target.value)}
            aria-invalid={Boolean(errors.date)}
          />
          {errors.date ? <p className="text-xs text-destructive">{errors.date}</p> : null}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="event-time">Waktu (opsional)</Label>
          <Input
            id="event-time"
            type="time"
            value={values.time}
            onChange={(event) => update("time", event.target.value)}
            aria-invalid={Boolean(errors.time)}
          />
          {errors.time ? <p className="text-xs text-destructive">{errors.time}</p> : null}
        </div>
      </div>

      <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" onClick={onCancel} disabled={saving}>
          Batal
        </Button>
        <Button type="submit" disabled={saving}>
          {saving ? <Loader2 className="size-4 animate-spin" /> : null}
          {saving ? "Menyimpan..." : mode === "create" ? "Tambah acara" : "Simpan perubahan"}
        </Button>
      </div>
    </form>
  )
}

export function CalendarContent() {
  const searchParams = useSearchParams()
  const today = useTodayKey()
  const {
    items: events,
    loading: eventsLoading,
    error: eventsError,
    refresh: refreshEvents,
    addItem: addEvent,
    updateItem: updateEvent,
    deleteItem: deleteEvent,
  } = useUserCollection<EventRecord>("events")
  const {
    items: tasks,
    loading: tasksLoading,
    error: tasksError,
    refresh: refreshTasks,
  } = useUserCollection<TaskRecord>("tasks")

  const [monthKey, setMonthKey] = useState<string | null>(null)
  const [selectedDate, setSelectedDate] = useState<string | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<EventRecord | null>(null)
  const [formDate, setFormDate] = useState("")
  const [deleting, setDeleting] = useState<EventRecord | null>(null)
  const [saving, setSaving] = useState(false)
  const [highlightId, setHighlightId] = useState<string | null>(null)
  const initializedRef = useRef(false)
  const handledQueryRef = useRef<string | null>(null)

  // Initialise the visible month/date once "today" is known on the client.
  useEffect(() => {
    if (!today || initializedRef.current) return
    initializedRef.current = true
    const dateParam = searchParams.get("date")
    const initial = isValidDateKey(dateParam) ? dateParam : today
    setSelectedDate(initial)
    setMonthKey(getMonthKeyFromDateKey(initial))
  }, [searchParams, today])

  // Handle query parameters (?new=1, ?date=, ?highlight=).
  useEffect(() => {
    const queryKey = searchParams.toString()
    if (handledQueryRef.current === queryKey) return
    const dateParam = searchParams.get("date")
    const highlight = searchParams.get("highlight")
    const wantsNew = searchParams.get("new") === "1"

    if (isValidDateKey(dateParam)) {
      setSelectedDate(dateParam)
      setMonthKey(getMonthKeyFromDateKey(dateParam))
      handledQueryRef.current = queryKey
    }
    if (wantsNew && today) {
      const base = isValidDateKey(dateParam) ? dateParam : (selectedDate ?? today)
      setEditing(null)
      setFormDate(base)
      setFormOpen(true)
      handledQueryRef.current = queryKey
    }
    if (highlight) {
      setHighlightId(highlight)
      handledQueryRef.current = queryKey
    }
  }, [searchParams, selectedDate, today])

  // When an event is highlighted, jump to its date once the events are loaded.
  useEffect(() => {
    if (!highlightId || eventsLoading) return
    const event = events.find((item) => item.id === highlightId)
    if (event && isValidDateKey(event.date)) {
      setSelectedDate(event.date)
      setMonthKey(getMonthKeyFromDateKey(event.date))
      const element = document.getElementById(`event-${event.id}`)
      element?.scrollIntoView({ block: "center", behavior: "smooth" })
    }
  }, [events, eventsLoading, highlightId])

  const eventsByDate = useMemo(() => {
    const map = new Map<string, EventRecord[]>()
    for (const event of events) {
      if (!isValidDateKey(event.date)) continue
      const list = map.get(event.date) ?? []
      list.push(event)
      map.set(event.date, list)
    }
    for (const list of map.values()) {
      list.sort((a, b) => (a.time || "99:99").localeCompare(b.time || "99:99"))
    }
    return map
  }, [events])

  const tasksByDate = useMemo(() => {
    const map = new Map<string, TaskRecord[]>()
    for (const task of tasks) {
      if (!isValidDateKey(task.dueDate)) continue
      const list = map.get(task.dueDate) ?? []
      list.push(task)
      map.set(task.dueDate, list)
    }
    return map
  }, [tasks])

  const grid = useMemo(() => (monthKey ? getMonthGrid(monthKey) : []), [monthKey])
  const selectedEvents = selectedDate ? (eventsByDate.get(selectedDate) ?? []) : []
  const selectedTasks = selectedDate ? (tasksByDate.get(selectedDate) ?? []) : []

  function openCreate(date?: string) {
    setEditing(null)
    setFormDate(date && isValidDateKey(date) ? date : (selectedDate ?? todayKey()))
    setFormOpen(true)
  }

  function openEdit(event: EventRecord) {
    setEditing(event)
    setFormDate(isValidDateKey(event.date) ? event.date : todayKey())
    setFormOpen(true)
  }

  function changeMonth(delta: number) {
    if (!monthKey) return
    const next = shiftMonthKey(monthKey, delta)
    setMonthKey(next)
    setSelectedDate(`${next}-01`)
  }

  function goToday() {
    if (!today) return
    setSelectedDate(today)
    setMonthKey(getMonthKeyFromDateKey(today))
  }

  async function handleSubmit(values: EventFormValues) {
    if (saving) return
    setSaving(true)
    const payload = { title: values.title.trim(), date: values.date, time: values.time }
    try {
      if (editing) {
        await updateEvent(editing.id, payload)
        toast.success("Perubahan acara disimpan.")
      } else {
        await addEvent({ ...payload, createdAt: Date.now() })
        toast.success("Acara baru ditambahkan.")
      }
      setSelectedDate(values.date)
      setMonthKey(getMonthKeyFromDateKey(values.date))
      setFormOpen(false)
      setEditing(null)
    } catch (error) {
      const message = error instanceof Error ? error.message : "Acara gagal disimpan. Silakan coba lagi."
      toast.error(message)
      throw new Error(message)
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete() {
    if (!deleting) return
    try {
      await deleteEvent(deleting.id)
      toast.success("Acara dihapus.")
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Acara gagal dihapus.")
      throw error
    }
  }

  const loading = eventsLoading || tasksLoading || !today || !monthKey
  const error = eventsError ?? tasksError

  if (loading && !error) {
    return <PageSkeleton />
  }

  return (
    <div className="space-y-4 animate-fade-in">
      {error ? (
        <ErrorState
          message={error}
          onRetry={() => {
            refreshEvents()
            refreshTasks()
          }}
        />
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => changeMonth(-1)}
            aria-label="Bulan sebelumnya"
            className="rounded-xl"
            disabled={!monthKey}
          >
            <ChevronLeft className="size-5" />
          </Button>
          <h2 className="min-w-36 text-center text-base font-bold text-foreground sm:min-w-44 sm:text-lg">
            {monthKey ? formatMonthLabelId(monthKey) : "Memuat..."}
          </h2>
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => changeMonth(1)}
            aria-label="Bulan berikutnya"
            className="rounded-xl"
            disabled={!monthKey}
          >
            <ChevronRight className="size-5" />
          </Button>
        </div>
        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" onClick={goToday} className="rounded-xl" disabled={!today}>
            Hari ini
          </Button>
          <Button type="button" onClick={() => openCreate()} className="rounded-xl">
            <CalendarPlus className="size-4" />
            Tambah acara
          </Button>
        </div>
      </div>

      <div className="rounded-2xl border border-border bg-card p-2 shadow-card sm:p-4">
        <div className="grid grid-cols-7 pb-1.5">
          {weekdayHeaders.map((day, index) => (
            <div
              key={day}
              className={cn(
                "text-center text-2xs font-semibold uppercase tracking-wide sm:text-xs",
                index >= 5 ? "text-destructive/80" : "text-muted-foreground",
              )}
            >
              {day}
            </div>
          ))}
        </div>

        {monthKey ? (
          <div className="grid grid-cols-7 gap-px overflow-hidden rounded-xl border border-border bg-border">
            {grid.map((cell) => {
              const dayEvents = eventsByDate.get(cell.key) ?? []
              const dayTasks = tasksByDate.get(cell.key) ?? []
              const isSelected = selectedDate === cell.key
              const isToday = today === cell.key
              return (
                <button
                  key={cell.key}
                  type="button"
                  onClick={() => setSelectedDate(cell.key)}
                  aria-pressed={isSelected}
                  aria-label={`${formatDateId(cell.key, "long")}, ${dayEvents.length} acara, ${dayTasks.length} tenggat tugas`}
                  className={cn(
                    "relative flex min-h-14 flex-col items-center justify-between gap-1 p-1 text-center transition-colors focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:min-h-20 sm:p-2",
                    cell.inCurrentMonth ? "bg-card" : "bg-muted/40",
                    isSelected && "bg-primary/12",
                    isSelected && "ring-2 ring-inset ring-primary",
                    "hover:bg-accent/60",
                  )}
                >
                  <span
                    className={cn(
                      "flex size-6 items-center justify-center rounded-full text-xs font-semibold sm:text-sm",
                      !cell.inCurrentMonth && "text-muted-foreground/60",
                      isToday && "bg-primary text-primary-foreground shadow-sm",
                      !isToday && cell.inCurrentMonth && "text-foreground",
                    )}
                  >
                    {cell.day}
                  </span>
                  <span className="flex h-1.5 items-center justify-center gap-0.5 sm:h-2">
                    {dayEvents.slice(0, 3).map((event) => (
                      <span key={event.id} className="size-1.5 rounded-full bg-primary sm:size-2" />
                    ))}
                    {dayTasks.slice(0, 3 - Math.min(dayEvents.length, 3)).map((task) => (
                      <span
                        key={task.id}
                        className={cn(
                          "size-1.5 rounded-full sm:size-2",
                          task.completed ? "bg-muted-foreground/40" : "bg-warning",
                        )}
                      />
                    ))}
                    {dayEvents.length + dayTasks.length > 3 ? (
                      <span className="ml-0.5 text-[8px] font-semibold leading-none text-muted-foreground">
                        +
                      </span>
                    ) : null}
                  </span>
                </button>
              )
            })}
          </div>
        ) : null}

        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 px-1 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-primary" />
            Acara
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-warning" />
            Tenggat tugas
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-muted-foreground/40" />
            Tugas selesai
          </span>
        </div>
      </div>

      {selectedDate ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <section className="rounded-2xl border border-border bg-card p-4 shadow-card">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-foreground">{formatDateId(selectedDate, "long")}</h2>
                <p className="text-xs text-muted-foreground">Agenda acara</p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => openCreate(selectedDate)}
                className="rounded-xl"
              >
                <Plus className="size-4" />
                Acara
              </Button>
            </div>

            {selectedEvents.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border bg-background/50 px-4 py-6 text-center">
                <p className="text-sm font-medium text-foreground">Belum ada acara di tanggal ini</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Tambahkan acara agar jadwalmu di tanggal ini tercatat.
                </p>
              </div>
            ) : (
              <ul className="space-y-2">
                {selectedEvents.map((event) => (
                  <li
                    key={event.id}
                    id={`event-${event.id}`}
                    className={cn(
                      "flex items-start gap-2 rounded-xl border border-border bg-background p-2.5",
                      highlightId === event.id && "ring-2 ring-primary ring-offset-2 ring-offset-card",
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-foreground">{event.title}</p>
                      <p className="mt-0.5 inline-flex items-center gap-1 text-xs text-muted-foreground">
                        <Clock className="size-3" />
                        {event.time ? formatTimeId(event.time) : "Sepanjang hari"}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => openEdit(event)}
                      aria-label={`Edit acara ${event.title}`}
                      className="rounded-xl text-muted-foreground hover:text-foreground"
                    >
                      <Pencil className="size-4" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => setDeleting(event)}
                      aria-label={`Hapus acara ${event.title}`}
                      className="rounded-xl text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-2xl border border-border bg-card p-4 shadow-card">
            <div className="mb-3">
              <h2 className="text-base font-bold text-foreground">Tenggat tugas</h2>
              <p className="text-xs text-muted-foreground">Tugas yang jatuh tempo di tanggal terpilih</p>
            </div>

            {selectedTasks.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border bg-background/50 px-4 py-6 text-center">
                <p className="text-sm font-medium text-foreground">Tidak ada tenggat tugas</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Saat kamu membuat tugas dengan tanggal jatuh tempo ini, tugasnya muncul di sini.
                </p>
              </div>
            ) : (
              <ul className="space-y-2">
                {selectedTasks.map((task) => {
                  const overdue = isTaskOverdue(task, today)
                  return (
                    <li
                      key={task.id}
                      className={cn(
                        "flex items-center gap-2.5 rounded-xl border border-border bg-background p-2.5",
                        overdue && "border-destructive/35",
                      )}
                    >
                      <span
                        className={cn(
                          "flex size-8 shrink-0 items-center justify-center rounded-lg",
                          task.completed
                            ? "bg-primary/12 text-primary"
                            : overdue
                              ? "bg-destructive/10 text-destructive"
                              : "bg-warning/20 text-warning-foreground dark:text-warning",
                        )}
                      >
                        {overdue ? <AlertCircle className="size-4" /> : <CheckSquare className="size-4" />}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p
                          className={cn(
                            "truncate text-sm font-medium text-foreground",
                            task.completed && "text-muted-foreground line-through",
                          )}
                        >
                          {task.title}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {isPriority(task.priority) ? priorityLabel(task.priority) : "Sedang"}
                          {task.project ? ` · ${task.project}` : ""}
                          {overdue ? " · Terlambat" : task.completed ? " · Selesai" : ""}
                        </p>
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
        </div>
      ) : null}

      {!error && events.length === 0 && tasks.length === 0 && !loading ? (
        <EmptyState
          icon={CalendarDays}
          title="Kalendermu masih sepi"
          description="Tambahkan acara pertamamu supaya jadwal harian lebih mudah dipantau."
          action={
            <Button type="button" onClick={() => openCreate()} className="rounded-xl">
              <CalendarPlus className="size-4" />
              Tambah acara
            </Button>
          }
        />
      ) : null}

      <ResponsiveDialog
        open={formOpen}
        onOpenChange={(open) => {
          if (saving) return
          setFormOpen(open)
          if (!open) setEditing(null)
        }}
        title={editing ? "Edit acara" : "Tambah acara"}
        description={
          editing ? "Perbarui detail acara lalu simpan perubahan." : "Isi nama, tanggal, dan waktu acara (opsional)."
        }
      >
        {formOpen ? (
          <EventForm
            key={editing?.id ?? `create-${formDate}`}
            mode={editing ? "edit" : "create"}
            initial={
              editing
                ? {
                    title: editing.title ?? "",
                    date: isValidDateKey(editing.date) ? editing.date : formDate,
                    time: typeof editing.time === "string" ? editing.time.slice(0, 5) : "",
                  }
                : { title: "", date: formDate, time: "" }
            }
            saving={saving}
            onCancel={() => {
              if (!saving) {
                setFormOpen(false)
                setEditing(null)
              }
            }}
            onSubmit={handleSubmit}
          />
        ) : null}
      </ResponsiveDialog>

      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(open) => {
          if (!open) setDeleting(null)
        }}
        title="Hapus acara ini?"
        description={
          deleting
            ? `Acara "${deleting.title}" akan dihapus permanen dari kalender.`
            : "Acara akan dihapus permanen."
        }
        confirmLabel="Hapus acara"
        onConfirm={handleDelete}
      />
    </div>
  )
}
