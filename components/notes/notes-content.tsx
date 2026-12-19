"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { useSearchParams } from "next/navigation"
import {
  AlertCircle,
  FileText,
  Loader2,
  Pencil,
  Plus,
  Search,
  StickyNote,
  Trash2,
  X,
} from "lucide-react"
import { toast } from "sonner"
import { ConfirmDialog } from "@/components/shared/confirm-dialog"
import { ResponsiveDialog } from "@/components/shared/responsive-dialog"
import { EmptyState, ErrorState, PageSkeleton } from "@/components/shared/states"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { useUserCollection } from "@/hooks/use-user-collection"
import { formatDateId, timestampToDateKey } from "@/lib/date"
import type { NoteRecord } from "@/lib/user-data"
import { cn } from "@/lib/utils"

type NoteFormValues = { title: string; content: string }

function NoteForm({
  mode,
  initial,
  saving,
  onCancel,
  onSubmit,
}: {
  mode: "create" | "edit"
  initial: NoteFormValues
  saving: boolean
  onCancel: () => void
  onSubmit: (values: NoteFormValues) => Promise<void>
}) {
  const [values, setValues] = useState<NoteFormValues>(initial)
  const [errors, setErrors] = useState<Partial<Record<keyof NoteFormValues, string>>>({})
  const [formError, setFormError] = useState<string | null>(null)

  function update<K extends keyof NoteFormValues>(key: K, value: NoteFormValues[K]) {
    setValues((previous) => ({ ...previous, [key]: value }))
    if (errors[key]) setErrors((previous) => ({ ...previous, [key]: undefined }))
  }

  function validate() {
    const nextErrors: Partial<Record<keyof NoteFormValues, string>> = {}
    const title = values.title.trim()
    if (!title) nextErrors.title = "Judul catatan wajib diisi."
    else if (title.length > 200) nextErrors.title = "Judul catatan maksimal 200 karakter."
    if (values.content.length > 10_000) nextErrors.content = "Isi catatan maksimal 10.000 karakter."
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
      setFormError(error instanceof Error ? error.message : "Catatan gagal disimpan. Silakan coba lagi.")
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
        <Label htmlFor="note-title">Judul</Label>
        <Input
          id="note-title"
          value={values.title}
          onChange={(event) => update("title", event.target.value)}
          placeholder="Contoh: Ide konten minggu ini"
          maxLength={200}
          aria-invalid={Boolean(errors.title)}
          autoFocus
        />
        {errors.title ? <p className="text-xs text-destructive">{errors.title}</p> : null}
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor="note-content">Isi catatan</Label>
          <span className="text-2xs text-muted-foreground">{values.content.length}/10.000</span>
        </div>
        <Textarea
          id="note-content"
          value={values.content}
          onChange={(event) => update("content", event.target.value)}
          placeholder="Tuliskan isi catatanmu di sini..."
          className="min-h-40"
          maxLength={10_000}
          aria-invalid={Boolean(errors.content)}
        />
        {errors.content ? <p className="text-xs text-destructive">{errors.content}</p> : null}
      </div>

      <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" onClick={onCancel} disabled={saving}>
          Batal
        </Button>
        <Button type="submit" disabled={saving}>
          {saving ? <Loader2 className="size-4 animate-spin" /> : null}
          {saving ? "Menyimpan..." : mode === "create" ? "Tambah catatan" : "Simpan perubahan"}
        </Button>
      </div>
    </form>
  )
}

export function NotesContent() {
  const searchParams = useSearchParams()
  const { items: notes, loading, error, refresh, addItem, updateItem, deleteItem } =
    useUserCollection<NoteRecord>("notes")
  const [query, setQuery] = useState("")
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<NoteRecord | null>(null)
  const [deleting, setDeleting] = useState<NoteRecord | null>(null)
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
    if (!highlightId || loading) return
    const element = document.getElementById(`note-${highlightId}`)
    element?.scrollIntoView({ block: "center", behavior: "smooth" })
  }, [highlightId, loading, notes])

  const sortedNotes = useMemo(
    () => [...notes].sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0)),
    [notes],
  )

  const filteredNotes = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase("id-ID")
    if (!needle) return sortedNotes
    return sortedNotes.filter((note) => {
      const title = (note.title ?? "").toLocaleLowerCase("id-ID")
      const content = (note.content ?? "").toLocaleLowerCase("id-ID")
      return title.includes(needle) || content.includes(needle)
    })
  }, [query, sortedNotes])

  function openCreate() {
    setEditing(null)
    setFormOpen(true)
  }

  function openEdit(note: NoteRecord) {
    setEditing(note)
    setFormOpen(true)
  }

  async function handleSubmit(values: NoteFormValues) {
    if (saving) return
    setSaving(true)
    const payload = { title: values.title.trim(), content: values.content.trim(), updatedAt: Date.now() }
    try {
      if (editing) {
        await updateItem(editing.id, payload)
        toast.success("Perubahan catatan disimpan.")
      } else {
        await addItem(payload)
        toast.success("Catatan baru ditambahkan.")
      }
      setFormOpen(false)
      setEditing(null)
    } catch (error) {
      const message = error instanceof Error ? error.message : "Catatan gagal disimpan. Silakan coba lagi."
      toast.error(message)
      throw new Error(message)
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete() {
    if (!deleting) return
    try {
      await deleteItem(deleting.id)
      toast.success("Catatan dihapus.")
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Catatan gagal dihapus.")
      throw error
    }
  }

  return (
    <div className="space-y-4 animate-fade-in">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Cari catatan..."
            aria-label="Cari catatan"
            className="pl-9 pr-11"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Hapus pencarian"
              className="absolute right-0 top-1/2 flex size-11 -translate-y-1/2 items-center justify-center rounded-xl text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="size-4" />
            </button>
          ) : null}
        </div>
        <Button type="button" onClick={openCreate} className="rounded-xl sm:w-auto">
          <Plus className="size-4" />
          Tambah catatan
        </Button>
      </div>

      {error ? <ErrorState message={error} onRetry={refresh} /> : null}

      {loading && !error ? (
        <PageSkeleton />
      ) : notes.length === 0 ? (
        <EmptyState
          icon={StickyNote}
          title="Belum ada catatan"
          description="Simpan ide, ringkasan rapat, atau pengingat agar tidak mudah hilang."
          action={
            <Button type="button" onClick={openCreate} className="rounded-xl">
              <Plus className="size-4" />
              Tambah catatan
            </Button>
          }
        />
      ) : filteredNotes.length === 0 ? (
        <EmptyState
          icon={FileText}
          title="Catatan tidak ditemukan"
          description={`Tidak ada catatan yang cocok dengan "${query.trim()}". Coba kata kunci lain.`}
          action={
            <Button type="button" variant="outline" onClick={() => setQuery("")} className="rounded-xl">
              Hapus pencarian
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {filteredNotes.map((note) => {
            const updatedKey = timestampToDateKey(note.updatedAt)
            return (
              <article
                key={note.id}
                id={`note-${note.id}`}
                className={cn(
                  "animate-fade-in flex min-h-40 flex-col rounded-2xl border border-border bg-card p-4 shadow-card transition-shadow hover:shadow-pop/40",
                  highlightId === note.id && "ring-2 ring-primary ring-offset-2 ring-offset-background",
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-start gap-2">
                    <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-warning/20 text-warning-foreground dark:text-warning">
                      <StickyNote className="size-4" />
                    </span>
                    <h2 className="line-clamp-2 text-[15px] font-semibold leading-snug text-foreground">
                      {note.title || "Tanpa judul"}
                    </h2>
                  </div>
                  <div className="flex shrink-0 items-center">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => openEdit(note)}
                      aria-label={`Edit catatan ${note.title || "tanpa judul"}`}
                      className="rounded-xl text-muted-foreground hover:text-foreground"
                    >
                      <Pencil className="size-4" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => setDeleting(note)}
                      aria-label={`Hapus catatan ${note.title || "tanpa judul"}`}
                      className="rounded-xl text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                </div>
                <p className="mt-2 line-clamp-3 flex-1 whitespace-pre-line text-sm leading-relaxed text-muted-foreground">
                  {note.content?.trim() ? note.content : "Belum ada isi catatan."}
                </p>
                <p className="mt-3 text-2xs font-medium text-muted-foreground">
                  {updatedKey ? `Diperbarui ${formatDateId(updatedKey, "short")}` : "Baru saja"}
                </p>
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
        title={editing ? "Edit catatan" : "Tambah catatan"}
        description={
          editing ? "Perbarui judul atau isi catatan lalu simpan." : "Beri judul dan tulis isi catatanmu."
        }
      >
        {formOpen ? (
          <NoteForm
            key={editing?.id ?? "create"}
            mode={editing ? "edit" : "create"}
            initial={
              editing
                ? { title: editing.title ?? "", content: editing.content ?? "" }
                : { title: "", content: "" }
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
        title="Hapus catatan ini?"
        description={
          deleting
            ? `Catatan "${deleting.title || "tanpa judul"}" akan dihapus permanen dan tidak bisa dikembalikan.`
            : "Catatan akan dihapus permanen."
        }
        confirmLabel="Hapus catatan"
        onConfirm={handleDelete}
      />
    </div>
  )
}
