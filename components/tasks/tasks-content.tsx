"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { useSearchParams } from "next/navigation"
import {
  AlertCircle,
  CalendarDays,
  Check,
  CheckSquare,
  FolderKanban,
  Loader2,
  Pencil,
  Plus,
  Tag,
  Trash2,
} from "lucide-react"
import { toast } from "sonner"
import { ConfirmDialog } from "@/components/shared/confirm-dialog"
import { ResponsiveDialog } from "@/components/shared/responsive-dialog"
import { EmptyState, ErrorState, ListSkeleton } from "@/components/shared/states"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { useTodayKey } from "@/hooks/use-today"
import { useUserCollection } from "@/hooks/use-user-collection"
import { formatDateId, isValidDateKey } from "@/lib/date"
import {
  PRIORITY_ORDER,
  cleanTags,
  isPriority,
  isTaskOverdue,
  parseTagsInput,
  priorityLabel,
} from "@/lib/labels"
import type { ProjectRecord, TaskRecord } from "@/lib/user-data"
import { cn } from "@/lib/utils"

type TaskFilter = "all" | "active" | "done" | "overdue"
type TaskSort = "due" | "priority" | "newest" | "title"

type TaskFormValues = {
  title: string
  project: string
  priority: "High" | "Medium" | "Low"
  dueDate: string
  tags: string
}

const emptyForm: TaskFormValues = {
  title: "",
  project: "",
  priority: "Medium",
  dueDate: "",
  tags: "",
}

const priorityBadge: Record<"High" | "Medium" | "Low", string> = {
  High: "bg-destructive/12 text-destructive border-destructive/25",
  Medium: "bg-warning/25 text-warning-foreground border-warning/40 dark:text-warning",
  Low: "bg-info/12 text-info border-info/25",
}

const filterLabels: { value: TaskFilter; label: string }[] = [
  { value: "all", label: "Semua" },
  { value: "active", label: "Aktif" },
  { value: "done", label: "Selesai" },
  { value: "overdue", label: "Terlambat" },
]

const sortLabels: { value: TaskSort; label: string }[] = [
  { value: "due", label: "Tenggat terdekat" },
  { value: "priority", label: "Prioritas tertinggi" },
  { value: "newest", label: "Terbaru" },
  { value: "title", label: "Judul A–Z" },
]

function TaskForm({
  mode,
  initial,
  projectNames,
  saving,
  onCancel,
  onSubmit,
}: {
  mode: "create" | "edit"
  initial: TaskFormValues
  projectNames: string[]
  saving: boolean
  onCancel: () => void
  onSubmit: (values: TaskFormValues) => Promise<void>
}) {
  const [values, setValues] = useState<TaskFormValues>(initial)
  const [errors, setErrors] = useState<Partial<Record<keyof TaskFormValues, string>>>({})
  const [formError, setFormError] = useState<string | null>(null)

  function update<K extends keyof TaskFormValues>(key: K, value: TaskFormValues[K]) {
    setValues((previous) => ({ ...previous, [key]: value }))
    if (errors[key]) setErrors((previous) => ({ ...previous, [key]: undefined }))
  }

  function validate() {
    const nextErrors: Partial<Record<keyof TaskFormValues, string>> = {}
    const title = values.title.trim()
    if (!title) nextErrors.title = "Judul tugas wajib diisi."
    else if (title.length > 200) nextErrors.title = "Judul tugas maksimal 200 karakter."
    if (values.project.trim().length > 200) nextErrors.project = "Nama project maksimal 200 karakter."
    if (values.dueDate && !isValidDateKey(values.dueDate)) nextErrors.dueDate = "Tanggal tidak valid."
    const tags = parseTagsInput(values.tags)
    if (values.tags.split(",").filter((part) => part.trim()).length > 10) {
      nextErrors.tags = "Maksimal 10 tag."
    }
    if (tags.some((tag) => tag.length > 40)) nextErrors.tags = "Setiap tag maksimal 40 karakter."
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
      setFormError(error instanceof Error ? error.message : "Tugas gagal disimpan. Silakan coba lagi.")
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
        <Label htmlFor="task-title">Judul tugas</Label>
        <Input
          id="task-title"
          value={values.title}
          onChange={(event) => update("title", event.target.value)}
          placeholder="Contoh: Selesaikan laporan mingguan"
          maxLength={200}
          aria-invalid={Boolean(errors.title)}
          autoFocus
        />
        {errors.title ? <p className="text-xs text-destructive">{errors.title}</p> : null}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="task-project">Project (opsional)</Label>
          <Input
            id="task-project"
            list="task-project-options"
            value={values.project}
            onChange={(event) => update("project", event.target.value)}
            placeholder="Pilih atau tulis nama project"
            maxLength={200}
            aria-invalid={Boolean(errors.project)}
          />
          <datalist id="task-project-options">
            {projectNames.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
          {errors.project ? <p className="text-xs text-destructive">{errors.project}</p> : null}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="task-priority">Prioritas</Label>
          <Select
            value={values.priority}
            onValueChange={(value) => update("priority", isPriority(value) ? value : "Medium")}
          >
            <SelectTrigger id="task-priority" className="w-full">
              <SelectValue placeholder="Pilih prioritas" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="High">Tinggi</SelectItem>
              <SelectItem value="Medium">Sedang</SelectItem>
              <SelectItem value="Low">Rendah</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="task-due">Tenggat (opsional)</Label>
        <Input
          id="task-due"
          type="date"
          value={values.dueDate}
          onChange={(event) => update("dueDate", event.target.value)}
          aria-invalid={Boolean(errors.dueDate)}
        />
        {errors.dueDate ? <p className="text-xs text-destructive">{errors.dueDate}</p> : null}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="task-tags">Tag (opsional)</Label>
        <Textarea
          id="task-tags"
          value={values.tags}
          onChange={(event) => update("tags", event.target.value)}
          placeholder="Pisahkan dengan koma, contoh: kerja, laporan, penting"
          className="min-h-20"
          aria-invalid={Boolean(errors.tags)}
        />
        <p className="text-xs text-muted-foreground">Maksimal 10 tag, dipisahkan koma.</p>
        {errors.tags ? <p className="text-xs text-destructive">{errors.tags}</p> : null}
      </div>

      <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" onClick={onCancel} disabled={saving} className="sm:w-auto">
          Batal
        </Button>
        <Button type="submit" disabled={saving} className="sm:w-auto">
          {saving ? <Loader2 className="size-4 animate-spin" /> : null}
          {saving ? "Menyimpan..." : mode === "create" ? "Tambah tugas" : "Simpan perubahan"}
        </Button>
      </div>
    </form>
  )
}

function TaskCard({
  task,
  today,
  highlighted,
  busy,
  onToggle,
  onEdit,
  onDelete,
}: {
  task: TaskRecord
  today: string | null
  highlighted: boolean
  busy: boolean
  onToggle: () => void
  onEdit: () => void
  onDelete: () => void
}) {
  const overdue = isTaskOverdue(task, today)
  const priority = isPriority(task.priority) ? task.priority : "Medium"
  const tags = cleanTags(task.tags)
  const due = typeof task.dueDate === "string" && isValidDateKey(task.dueDate) ? task.dueDate : ""
  const isDoneToday = Boolean(today && due && due === today)

  return (
    <li
      id={`task-${task.id}`}
      className={cn(
        "animate-fade-in flex items-start gap-2 rounded-2xl border border-border bg-card p-3 shadow-card transition-shadow sm:gap-3 sm:p-4",
        task.completed && "bg-card/70",
        overdue && "border-destructive/35",
        highlighted && "ring-2 ring-primary ring-offset-2 ring-offset-background",
      )}
    >
      <button
        type="button"
        role="checkbox"
        aria-checked={task.completed}
        aria-label={task.completed ? `Tandai "${task.title}" belum selesai` : `Tandai "${task.title}" selesai`}
        onClick={onToggle}
        disabled={busy}
        className="flex size-11 shrink-0 items-center justify-center rounded-xl transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
      >
        <span
          className={cn(
            "flex size-6 items-center justify-center rounded-lg border-2 transition-colors",
            task.completed
              ? "border-primary bg-primary text-primary-foreground"
              : overdue
                ? "border-destructive/70 bg-background"
                : "border-input bg-background",
          )}
        >
          {busy ? (
            <Loader2 className="size-3.5 animate-spin text-muted-foreground" />
          ) : task.completed ? (
            <Check className="size-4" strokeWidth={3} />
          ) : null}
        </span>
      </button>

      <div className="min-w-0 flex-1 space-y-1.5 py-0.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <p
            className={cn(
              "text-sm font-semibold leading-snug text-foreground sm:text-[15px]",
              task.completed && "text-muted-foreground line-through",
            )}
          >
            {task.title}
          </p>
          {overdue ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-destructive px-2 py-0.5 text-2xs font-semibold text-destructive-foreground">
              <AlertCircle className="size-3" />
              Terlambat
            </span>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          <span
            className={cn(
              "inline-flex items-center rounded-full border px-2 py-0.5 text-2xs font-semibold",
              priorityBadge[priority],
            )}
          >
            {priorityLabel(priority)}
          </span>
          {task.project ? (
            <span className="inline-flex max-w-full items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-2xs font-medium text-secondary-foreground">
              <FolderKanban className="size-3 shrink-0" />
              <span className="truncate">{task.project}</span>
            </span>
          ) : null}
          {due ? (
            <span
              className={cn(
                "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-2xs font-medium",
                overdue
                  ? "bg-destructive/10 text-destructive"
                  : isDoneToday
                    ? "bg-primary/10 text-primary"
                    : "bg-muted text-muted-foreground",
              )}
            >
              <CalendarDays className="size-3" />
              {isDoneToday ? "Hari ini · " : ""}
              {formatDateId(due, "short")}
            </span>
          ) : null}
          {tags.map((tag) => (
            <span
              key={tag}
              className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-2xs text-muted-foreground"
            >
              <Tag className="size-2.5" />
              {tag}
            </span>
          ))}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-0.5">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onEdit}
          aria-label={`Edit tugas ${task.title}`}
          className="rounded-xl text-muted-foreground hover:text-foreground"
        >
          <Pencil className="size-4" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onDelete}
          aria-label={`Hapus tugas ${task.title}`}
          className="rounded-xl text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
        >
          <Trash2 className="size-4" />
        </Button>
      </div>
    </li>
  )
}

export function TasksContent() {
  const searchParams = useSearchParams()
  const today = useTodayKey()
  const { items: tasks, loading, error, refresh, addItem, updateItem, deleteItem } = useUserCollection<TaskRecord>("tasks")
  const { items: projects } = useUserCollection<ProjectRecord>("projects")
  const [filter, setFilter] = useState<TaskFilter>("all")
  const [sort, setSort] = useState<TaskSort>("due")
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<TaskRecord | null>(null)
  const [deleting, setDeleting] = useState<TaskRecord | null>(null)
  const [saving, setSaving] = useState(false)
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set())
  const [highlightId, setHighlightId] = useState<string | null>(null)
  const handledNewRef = useRef<string | null>(null)

  const projectNames = useMemo(() => {
    const names = new Set<string>()
    for (const project of projects) {
      if (project.name?.trim()) names.add(project.name.trim())
    }
    for (const task of tasks) {
      if (task.project?.trim()) names.add(task.project.trim())
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b, "id"))
  }, [projects, tasks])

  useEffect(() => {
    if (searchParams.get("new") === "1") {
      const key = searchParams.toString()
      if (handledNewRef.current !== key) {
        handledNewRef.current = key
        setEditing(null)
        setFormOpen(true)
      }
    }
  }, [searchParams])

  useEffect(() => {
    const filterParam = searchParams.get("filter")
    if (filterParam === "all" || filterParam === "active" || filterParam === "done" || filterParam === "overdue") {
      setFilter(filterParam)
    }
  }, [searchParams])

  useEffect(() => {
    const highlight = searchParams.get("highlight")
    if (!highlight) {
      setHighlightId(null)
      return
    }
    setHighlightId(highlight)
  }, [searchParams])

  useEffect(() => {
    if (!highlightId || loading) return
    const element = document.getElementById(`task-${highlightId}`)
    if (element) {
      element.scrollIntoView({ block: "center", behavior: "smooth" })
    }
  }, [highlightId, loading, tasks])

  const counts = useMemo(() => {
    const active = tasks.filter((task) => !task.completed).length
    const done = tasks.length - active
    const overdue = tasks.filter((task) => isTaskOverdue(task, today)).length
    return { all: tasks.length, active, done, overdue }
  }, [tasks, today])

  const visibleTasks = useMemo(() => {
    const filtered = tasks.filter((task) => {
      if (filter === "active") return !task.completed
      if (filter === "done") return task.completed
      if (filter === "overdue") return isTaskOverdue(task, today)
      return true
    })

    const byDue = (task: TaskRecord) => (isValidDateKey(task.dueDate) ? task.dueDate : "9999-12-31")
    const priority = (task: TaskRecord) => PRIORITY_ORDER[isPriority(task.priority) ? task.priority : "Medium"]

    return [...filtered].sort((a, b) => {
      if (sort === "due") {
        const diff = byDue(a).localeCompare(byDue(b))
        return diff !== 0 ? diff : priority(a) - priority(b)
      }
      if (sort === "priority") {
        const diff = priority(a) - priority(b)
        return diff !== 0 ? diff : byDue(a).localeCompare(byDue(b))
      }
      if (sort === "newest") {
        return (b.createdAt ?? 0) - (a.createdAt ?? 0)
      }
      return (a.title ?? "").localeCompare(b.title ?? "", "id")
    })
  }, [filter, sort, tasks, today])

  function openCreate() {
    setEditing(null)
    setFormOpen(true)
  }

  function openEdit(task: TaskRecord) {
    setEditing(task)
    setFormOpen(true)
  }

  async function handleSubmit(values: TaskFormValues) {
    if (saving) return
    setSaving(true)
    const payload = {
      title: values.title.trim(),
      project: values.project.trim(),
      priority: values.priority,
      dueDate: values.dueDate,
      tags: parseTagsInput(values.tags),
    }
    try {
      if (editing) {
        await updateItem(editing.id, payload)
        toast.success("Perubahan tugas disimpan.")
      } else {
        await addItem({ ...payload, completed: false, createdAt: Date.now() })
        toast.success("Tugas baru ditambahkan.")
      }
      setFormOpen(false)
      setEditing(null)
    } catch (error) {
      const message = error instanceof Error ? error.message : "Tugas gagal disimpan. Silakan coba lagi."
      toast.error(message)
      throw new Error(message)
    } finally {
      setSaving(false)
    }
  }

  async function handleToggle(task: TaskRecord) {
    if (busyIds.has(task.id)) return
    setBusyIds((previous) => new Set(previous).add(task.id))
    try {
      await updateItem(task.id, { completed: !task.completed })
      toast.success(task.completed ? "Tugas dibuka kembali." : "Tugas ditandai selesai.")
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Status tugas gagal diubah.")
    } finally {
      setBusyIds((previous) => {
        const next = new Set(previous)
        next.delete(task.id)
        return next
      })
    }
  }

  async function handleDelete() {
    if (!deleting) return
    try {
      await deleteItem(deleting.id)
      toast.success("Tugas dihapus.")
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Tugas gagal dihapus.")
      throw error
    }
  }

  return (
    <div className="space-y-4 animate-fade-in">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">
          {loading ? "Memuat tugas..." : `${counts.active} aktif · ${counts.done} selesai${counts.overdue ? ` · ${counts.overdue} terlambat` : ""}`}
        </p>
        <Button type="button" onClick={openCreate} className="rounded-xl sm:w-auto">
          <Plus className="size-4" />
          Tambah tugas
        </Button>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="tablist"
          aria-label="Filter tugas"
          className="scrollbar-thin -mx-1 flex gap-2 overflow-x-auto px-1 pb-1"
        >
          {filterLabels.map((item) => {
            const active = filter === item.value
            return (
              <button
                key={item.value}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFilter(item.value)}
                className={cn(
                  "inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full border px-4 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                  active
                    ? "border-primary bg-primary text-primary-foreground shadow-sm"
                    : "border-border bg-card text-muted-foreground hover:bg-accent hover:text-accent-foreground",
                )}
              >
                {item.label}
                <span
                  className={cn(
                    "rounded-full px-1.5 py-0.5 text-2xs font-semibold",
                    active ? "bg-primary-foreground/20 text-primary-foreground" : "bg-muted text-muted-foreground",
                  )}
                >
                  {counts[item.value]}
                </span>
              </button>
            )
          })}
        </div>

        <div className="flex items-center gap-2">
          <Label htmlFor="task-sort" className="shrink-0 text-xs text-muted-foreground">
            Urutkan
          </Label>
          <Select value={sort} onValueChange={(value) => setSort(value as TaskSort)}>
            <SelectTrigger id="task-sort" className="w-full min-w-44 sm:w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {sortLabels.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {error ? <ErrorState message={error} onRetry={refresh} /> : null}

      {loading ? (
        <ListSkeleton rows={5} />
      ) : visibleTasks.length === 0 ? (
        <EmptyState
          icon={CheckSquare}
          title={
            tasks.length === 0
              ? "Belum ada tugas"
              : filter === "overdue"
                ? "Tidak ada tugas terlambat"
                : filter === "done"
                  ? "Belum ada tugas selesai"
                  : filter === "active"
                    ? "Semua tugas sudah selesai"
                    : "Tidak ada tugas di filter ini"
          }
          description={
            tasks.length === 0
              ? "Mulai catat pekerjaan pertamamu agar lebih mudah dipantau."
              : filter === "overdue"
                ? "Kerja bagus! Semua tenggat masih terkendali."
                : "Coba ganti filter atau tambah tugas baru."
          }
          action={
            <Button type="button" onClick={openCreate} className="rounded-xl">
              <Plus className="size-4" />
              Tambah tugas
            </Button>
          }
        />
      ) : (
        <ul className="space-y-2.5 sm:space-y-3">
          {visibleTasks.map((task) => (
            <TaskCard
              key={task.id}
              task={task}
              today={today}
              highlighted={highlightId === task.id}
              busy={busyIds.has(task.id)}
              onToggle={() => void handleToggle(task)}
              onEdit={() => openEdit(task)}
              onDelete={() => setDeleting(task)}
            />
          ))}
        </ul>
      )}

      <ResponsiveDialog
        open={formOpen}
        onOpenChange={(open) => {
          if (saving) return
          setFormOpen(open)
          if (!open) setEditing(null)
        }}
        title={editing ? "Edit tugas" : "Tambah tugas"}
        description={
          editing ? "Perbarui detail tugas lalu simpan perubahan." : "Isi detail tugas baru. Judul wajib diisi."
        }
      >
        {formOpen ? (
          <TaskForm
            key={editing?.id ?? "create"}
            mode={editing ? "edit" : "create"}
            initial={
              editing
                ? {
                    title: editing.title ?? "",
                    project: editing.project ?? "",
                    priority: isPriority(editing.priority) ? editing.priority : "Medium",
                    dueDate: isValidDateKey(editing.dueDate) ? editing.dueDate : "",
                    tags: cleanTags(editing.tags).join(", "),
                  }
                : emptyForm
            }
            projectNames={projectNames}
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
        title="Hapus tugas ini?"
        description={
          deleting
            ? `Tugas "${deleting.title}" akan dihapus permanen dan tidak bisa dikembalikan.`
            : "Tugas akan dihapus permanen."
        }
        confirmLabel="Hapus tugas"
        onConfirm={handleDelete}
      />
    </div>
  )
}
