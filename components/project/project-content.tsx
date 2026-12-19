"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { useSearchParams } from "next/navigation"
import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  FolderKanban,
  FolderPlus,
  Layers,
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
import { Progress } from "@/components/ui/progress"
import { useTodayKey } from "@/hooks/use-today"
import { useUserCollection } from "@/hooks/use-user-collection"
import { formatDateId, isValidDateKey } from "@/lib/date"
import { getProjectProgress, normalizeProjectName } from "@/lib/labels"
import type { ProjectRecord, TaskRecord } from "@/lib/user-data"
import { cn } from "@/lib/utils"

type ProjectFormValues = { name: string; dueDate: string }

function ProjectForm({
  mode,
  initial,
  saving,
  onCancel,
  onSubmit,
}: {
  mode: "create" | "edit"
  initial: ProjectFormValues
  saving: boolean
  onCancel: () => void
  onSubmit: (values: ProjectFormValues) => Promise<void>
}) {
  const [values, setValues] = useState<ProjectFormValues>(initial)
  const [errors, setErrors] = useState<Partial<Record<keyof ProjectFormValues, string>>>({})
  const [formError, setFormError] = useState<string | null>(null)

  function update<K extends keyof ProjectFormValues>(key: K, value: ProjectFormValues[K]) {
    setValues((previous) => ({ ...previous, [key]: value }))
    if (errors[key]) setErrors((previous) => ({ ...previous, [key]: undefined }))
  }

  function validate() {
    const nextErrors: Partial<Record<keyof ProjectFormValues, string>> = {}
    const name = values.name.trim()
    if (!name) nextErrors.name = "Nama project wajib diisi."
    else if (name.length > 200) nextErrors.name = "Nama project maksimal 200 karakter."
    if (values.dueDate && !isValidDateKey(values.dueDate)) nextErrors.dueDate = "Tanggal tidak valid."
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
      setFormError(error instanceof Error ? error.message : "Project gagal disimpan. Silakan coba lagi.")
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
        <Label htmlFor="project-name">Nama project</Label>
        <Input
          id="project-name"
          value={values.name}
          onChange={(event) => update("name", event.target.value)}
          placeholder="Contoh: Peluncuran aplikasi"
          maxLength={200}
          aria-invalid={Boolean(errors.name)}
          autoFocus
        />
        {errors.name ? <p className="text-xs text-destructive">{errors.name}</p> : null}
        <p className="text-xs text-muted-foreground">
          Progres dihitung otomatis dari tugas yang memakai nama project ini.
        </p>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="project-due">Target selesai (opsional)</Label>
        <Input
          id="project-due"
          type="date"
          value={values.dueDate}
          onChange={(event) => update("dueDate", event.target.value)}
          aria-invalid={Boolean(errors.dueDate)}
        />
        {errors.dueDate ? <p className="text-xs text-destructive">{errors.dueDate}</p> : null}
      </div>

      <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" onClick={onCancel} disabled={saving}>
          Batal
        </Button>
        <Button type="submit" disabled={saving}>
          {saving ? <Loader2 className="size-4 animate-spin" /> : null}
          {saving ? "Menyimpan..." : mode === "create" ? "Tambah project" : "Simpan perubahan"}
        </Button>
      </div>
    </form>
  )
}

export function ProjectContent() {
  const searchParams = useSearchParams()
  const today = useTodayKey()
  const {
    items: projects,
    loading: projectsLoading,
    error: projectsError,
    refresh: refreshProjects,
    addItem: addProject,
    updateItem: updateProject,
    deleteItem: deleteProject,
  } = useUserCollection<ProjectRecord>("projects")
  const {
    items: tasks,
    loading: tasksLoading,
    error: tasksError,
    refresh: refreshTasks,
  } = useUserCollection<TaskRecord>("tasks")

  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<ProjectRecord | null>(null)
  const [deleting, setDeleting] = useState<ProjectRecord | null>(null)
  const [saving, setSaving] = useState(false)
  const [highlightId, setHighlightId] = useState<string | null>(null)
  const handledNewRef = useRef<string | null>(null)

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
    setHighlightId(searchParams.get("highlight"))
  }, [searchParams])

  useEffect(() => {
    if (!highlightId || projectsLoading) return
    document.getElementById(`project-${highlightId}`)?.scrollIntoView({ block: "center", behavior: "smooth" })
  }, [highlightId, projectsLoading, projects])

  const loading = projectsLoading || tasksLoading
  const error = projectsError ?? tasksError
  const progressList = useMemo(() => getProjectProgress(projects, tasks), [projects, tasks])
  const orphanCount = useMemo(() => {
    const names = new Set(projects.map((project) => normalizeProjectName(project.name ?? "")))
    return tasks.filter((task) => {
      const key = normalizeProjectName(task.project ?? "")
      return key.length > 0 && !names.has(key)
    }).length
  }, [projects, tasks])

  function openCreate() {
    setEditing(null)
    setFormOpen(true)
  }

  function openEdit(project: ProjectRecord) {
    setEditing(project)
    setFormOpen(true)
  }

  async function handleSubmit(values: ProjectFormValues) {
    if (saving) return
    setSaving(true)
    const payload = { name: values.name.trim(), dueDate: values.dueDate }
    try {
      if (editing) {
        await updateProject(editing.id, payload)
        toast.success("Perubahan project disimpan.")
      } else {
        const duplicate = projects.some(
          (project) => normalizeProjectName(project.name ?? "") === normalizeProjectName(payload.name),
        )
        if (duplicate) {
          throw new Error("Nama project sudah dipakai. Gunakan nama lain.")
        }
        await addProject({ ...payload, createdAt: Date.now() })
        toast.success("Project baru ditambahkan.")
      }
      setFormOpen(false)
      setEditing(null)
    } catch (error) {
      const message = error instanceof Error ? error.message : "Project gagal disimpan. Silakan coba lagi."
      toast.error(message)
      throw new Error(message)
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete() {
    if (!deleting) return
    try {
      await deleteProject(deleting.id)
      toast.success("Project dihapus. Tugas terkait tetap tersimpan.")
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Project gagal dihapus.")
      throw error
    }
  }

  if (loading && !error) {
    return <PageSkeleton />
  }

  return (
    <div className="space-y-4 animate-fade-in">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">
          {projects.length} project · {tasks.length} tugas tercatat
          {orphanCount > 0 ? ` · ${orphanCount} tugas memakai nama project di luar daftar` : ""}
        </p>
        <Button type="button" onClick={openCreate} className="rounded-xl sm:w-auto">
          <FolderPlus className="size-4" />
          Tambah project
        </Button>
      </div>

      {error ? (
        <ErrorState
          message={error}
          onRetry={() => {
            refreshProjects()
            refreshTasks()
          }}
        />
      ) : null}

      {projects.length === 0 ? (
        <EmptyState
          icon={FolderKanban}
          title="Belum ada project"
          description="Kelompokkan tugas-tugas besar dalam satu project agar progresnya mudah dipantau."
          action={
            <Button type="button" onClick={openCreate} className="rounded-xl">
              <Plus className="size-4" />
              Tambah project
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {progressList.map((item) => {
            const project = projects.find((entry) => entry.id === item.id)
            const overdueProject =
              Boolean(today && item.dueDate && item.dueDate < today && item.progress < 100)
            return (
              <article
                key={item.id}
                id={`project-${item.id}`}
                className={cn(
                  "animate-fade-in flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 shadow-card",
                  highlightId === item.id && "ring-2 ring-primary ring-offset-2 ring-offset-background",
                )}
              >
                <div className="flex items-start gap-3">
                  <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary">
                    <Layers className="size-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <h2 className="truncate text-base font-bold text-foreground">{item.name}</h2>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                      {item.dueDate ? (
                        <span
                          className={cn(
                            "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-2xs font-medium",
                            overdueProject
                              ? "bg-destructive/10 text-destructive"
                              : "bg-muted text-muted-foreground",
                          )}
                        >
                          <CalendarDays className="size-3" />
                          {overdueProject ? "Lewat target · " : "Target · "}
                          {formatDateId(item.dueDate, "short")}
                        </span>
                      ) : (
                        <span className="text-2xs text-muted-foreground">Tanpa target tanggal</span>
                      )}
                    </div>
                  </div>
                  <div className="flex shrink-0">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => project && openEdit(project)}
                      aria-label={`Edit project ${item.name}`}
                      className="rounded-xl text-muted-foreground hover:text-foreground"
                    >
                      <Pencil className="size-4" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => project && setDeleting(project)}
                      aria-label={`Hapus project ${item.name}`}
                      className="rounded-xl text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-foreground">{item.progress}% selesai</span>
                    <span className="text-muted-foreground">
                      {item.completed}/{item.total} tugas
                    </span>
                  </div>
                  <Progress value={item.progress} aria-label={`Progres ${item.name}`} className="h-2" />
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1">
                    <CheckCircle2 className="size-3.5 text-primary" />
                    {item.completed} selesai
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <AlertCircle className="size-3.5 text-warning-foreground dark:text-warning" />
                    {item.active} aktif
                  </span>
                  {item.total === 0 ? (
                    <span className="text-2xs text-muted-foreground">
                      Belum ada tugas dengan nama project ini.
                    </span>
                  ) : null}
                </div>
              </article>
            )
          })}
        </div>
      )}

      <ResponsiveDialog
        open={formOpen}
        onOpenChange={(open) => {
          if (saving) return
          setFormOpen(open)
          if (!open) setEditing(null)
        }}
        title={editing ? "Edit project" : "Tambah project"}
        description={
          editing
            ? "Perbarui nama atau target project. Tugas terkait mengikuti nama project."
            : "Buat project baru untuk mengelompokkan tugas."
        }
      >
        {formOpen ? (
          <ProjectForm
            key={editing?.id ?? "create"}
            mode={editing ? "edit" : "create"}
            initial={
              editing
                ? { name: editing.name ?? "", dueDate: isValidDateKey(editing.dueDate) ? editing.dueDate : "" }
                : { name: "", dueDate: "" }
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
        title="Hapus project ini?"
        description={
          deleting
            ? `Project "${deleting.name}" akan dihapus. Tugas yang terkait tidak ikut terhapus dan tetap tersimpan di halaman Tugas.`
            : "Project akan dihapus permanen."
        }
        confirmLabel="Hapus project"
        onConfirm={handleDelete}
      />
    </div>
  )
}
