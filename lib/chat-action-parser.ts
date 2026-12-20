import type { ChatAction } from "./chat-actions"
import type { EventContext, NoteContext, ProjectContext, TaskContext } from "./chat-prompt"
import { normalizeLookupQuery } from "./chat-lookup"
import { addDaysToKey, getPromptDateContext, isValidDateKey } from "./date"

export type ActionContexts = {
  tasks: TaskContext[]
  projects: ProjectContext[]
  events: EventContext[]
  notes: NoteContext[]
}

export type ActionParseDiagnostics = {
  returned: number
  valid: number
  rejected: number
  reasons: Record<string, number>
  warnings: Record<string, number>
}

export type ParsedAssistantContent = {
  reply: string
  lookup: string | null
  actions: ChatAction[]
  diagnostics: ActionParseDiagnostics
  jsonValid: boolean
  jsonTruncated: boolean
  hadActionsField: boolean
}

type ParseOneResult = {
  action?: ChatAction
  type: string
  reason?: string
  warning?: string
}

const MAX_ACTIONS = 20
const MAX_TITLE_LENGTH = 200
const MAX_PROJECT_LENGTH = 200
const MAX_TAGS = 10
const MAX_TAG_LENGTH = 40
const MAX_NOTE_CONTENT = 10_000

const ACTION_ALIASES: Record<string, string> = {
  create_task: "create_task",
  add_task: "create_task",
  new_task: "create_task",
  task_create: "create_task",
  tambah_tugas: "create_task",
  buat_tugas: "create_task",
  update_task: "update_task",
  edit_task: "update_task",
  task_update: "update_task",
  ubah_tugas: "update_task",
  delete_task: "delete_task",
  remove_task: "delete_task",
  task_delete: "delete_task",
  hapus_tugas: "delete_task",
  create_project: "create_project",
  add_project: "create_project",
  new_project: "create_project",
  project_create: "create_project",
  tambah_project: "create_project",
  buat_project: "create_project",
  update_project: "update_project",
  edit_project: "update_project",
  project_update: "update_project",
  ubah_project: "update_project",
  delete_project: "delete_project",
  remove_project: "delete_project",
  project_delete: "delete_project",
  hapus_project: "delete_project",
  create_event: "create_event",
  add_event: "create_event",
  new_event: "create_event",
  event_create: "create_event",
  create_calendar_event: "create_event",
  tambah_acara: "create_event",
  buat_acara: "create_event",
  update_event: "update_event",
  edit_event: "update_event",
  event_update: "update_event",
  ubah_acara: "update_event",
  delete_event: "delete_event",
  remove_event: "delete_event",
  event_delete: "delete_event",
  hapus_acara: "delete_event",
  create_note: "create_note",
  add_note: "create_note",
  new_note: "create_note",
  note_create: "create_note",
  tambah_catatan: "create_note",
  buat_catatan: "create_note",
  update_note: "update_note",
  edit_note: "update_note",
  note_update: "update_note",
  ubah_catatan: "update_note",
  delete_note: "delete_note",
  remove_note: "delete_note",
  note_delete: "delete_note",
  hapus_catatan: "delete_note",
}

const MONTH_NAMES: Record<string, number> = {
  jan: 1,
  januari: 1,
  january: 1,
  feb: 2,
  februari: 2,
  february: 2,
  mar: 3,
  maret: 3,
  march: 3,
  apr: 4,
  april: 4,
  mei: 5,
  may: 5,
  jun: 6,
  juni: 6,
  june: 6,
  jul: 7,
  juli: 7,
  july: 7,
  agu: 8,
  agt: 8,
  agustus: 8,
  august: 8,
  sep: 9,
  september: 9,
  okt: 10,
  oktober: 10,
  october: 10,
  nov: 11,
  november: 11,
  des: 12,
  desember: 12,
  december: 12,
}

const WEEKDAYS: Record<string, string> = {
  minggu: "Minggu",
  senin: "Senin",
  selasa: "Selasa",
  rabu: "Rabu",
  kamis: "Kamis",
  jumat: "Jumat",
  "jum'at": "Jumat",
  sabtu: "Sabtu",
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function pick(record: Record<string, unknown>, keys: string[]): unknown {
  for (const key of keys) {
    if (Object.hasOwn(record, key)) return record[key]
  }
  return undefined
}

function asString(value: unknown): string | null {
  if (typeof value !== "string") return null
  return value.trim().replace(/^["'`]+|["'`]+$/g, "").trim()
}

function asBoolean(value: unknown): boolean | undefined {
  if (typeof value === "boolean") return value
  if (typeof value === "number") return value === 1 ? true : value === 0 ? false : undefined
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase()
    if (["true", "ya", "yes", "1", "selesai", "done"].includes(normalized)) return true
    if (["false", "tidak", "no", "0", "belum", "active", "aktif"].includes(normalized)) return false
  }
  return undefined
}

export function normalizePriority(value: unknown): "High" | "Medium" | "Low" | undefined {
  if (typeof value !== "string") return undefined
  const normalized = value
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
  if (["high", "tinggi", "urgent", "penting", "prioritas tinggi", "h", "3"].includes(normalized)) return "High"
  if (["medium", "sedang", "normal", "pertengahan", "prioritas sedang", "m", "2"].includes(normalized)) {
    return "Medium"
  }
  if (["low", "rendah", "ringan", "prioritas rendah", "l", "1"].includes(normalized)) return "Low"
  return undefined
}

function pad(value: number) {
  return String(value).padStart(2, "0")
}

function dateKey(year: number, month: number, day: number) {
  const key = `${year}-${pad(month)}-${pad(day)}`
  return isValidDateKey(key) ? key : null
}

function normalizeDateValue(value: unknown): { value: string; provided: boolean; valid: boolean } {
  if (value === undefined || value === null) return { value: "", provided: false, valid: true }
  if (typeof value !== "string") return { value: "", provided: true, valid: false }

  const text = value
    .trim()
    .toLowerCase()
    .replace(/^(tanggal|tenggat|deadline|due date|pada)\s+/i, "")
    .replace(/\s+/g, " ")
  if (!text) return { value: "", provided: true, valid: true }

  const iso = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[t\s].*)?$/)
  if (iso) {
    const key = dateKey(Number(iso[1]), Number(iso[2]), Number(iso[3]))
    return { value: key ?? "", provided: true, valid: Boolean(key) }
  }

  const numeric = text.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})$/)
  if (numeric) {
    let day = Number(numeric[1])
    let month = Number(numeric[2])
    if (day <= 12 && month > 12) {
      const swap = day
      day = month
      month = swap
    }
    const key = dateKey(Number(numeric[3]), month, day)
    return { value: key ?? "", provided: true, valid: Boolean(key) }
  }

  const dayMonthYear = text.match(/^(\d{1,2})\s+([a-z']+)\s+(\d{4})$/)
  if (dayMonthYear) {
    const month = MONTH_NAMES[dayMonthYear[2]]
    const key = month ? dateKey(Number(dayMonthYear[3]), month, Number(dayMonthYear[1])) : null
    return { value: key ?? "", provided: true, valid: Boolean(key) }
  }

  const monthDayYear = text.match(/^([a-z']+)\s+(\d{1,2}),?\s+(\d{4})$/)
  if (monthDayYear) {
    const month = MONTH_NAMES[monthDayYear[1]]
    const key = month ? dateKey(Number(monthDayYear[3]), month, Number(monthDayYear[2])) : null
    return { value: key ?? "", provided: true, valid: Boolean(key) }
  }

  const context = getPromptDateContext()
  if (/\bhari ini\b|\btoday\b/.test(text)) {
    return { value: context.today, provided: true, valid: true }
  }
  if (/\bbesok\b|\besok\b|\btomorrow\b/.test(text)) {
    return { value: addDaysToKey(context.today, 1), provided: true, valid: true }
  }
  if (/\blusa\b/.test(text)) {
    return { value: addDaysToKey(context.today, 2), provided: true, valid: true }
  }

  for (const [word, weekday] of Object.entries(WEEKDAYS)) {
    if (!new RegExp(`\\b${word}\\b`).test(text)) continue
    const row = context.rows.find((entry) => entry.weekday === weekday)
    if (!row) continue
    const wantsNext = /\b(depan|minggu depan|next)\b/.test(text)
    return {
      value: wantsNext && row.key === context.today ? addDaysToKey(row.key, 7) : row.key,
      provided: true,
      valid: true,
    }
  }

  return { value: "", provided: true, valid: false }
}

function normalizeTimeValue(value: unknown): { value: string; provided: boolean; valid: boolean } {
  if (value === undefined || value === null) return { value: "", provided: false, valid: true }
  if (typeof value !== "string") return { value: "", provided: true, valid: false }
  const text = value.trim().toLowerCase().replace(/^pukul\s+/i, "").replace(/\./g, ":")
  if (!text) return { value: "", provided: true, valid: true }
  const match = text.match(/^(\d{1,2})(?::(\d{1,2}))?$/)
  if (!match) return { value: "", provided: true, valid: false }
  const hour = Number(match[1])
  const minute = match[2] ? Number(match[2]) : 0
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    return { value: "", provided: true, valid: false }
  }
  return { value: `${pad(hour)}:${pad(minute)}`, provided: true, valid: true }
}

export function normalizeTags(value: unknown): string[] {
  const raw = typeof value === "string" ? value.split(/[,;]/) : value
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const tags: string[] = []
  for (const item of raw) {
    if (typeof item !== "string") continue
    const tag = item.trim().slice(0, MAX_TAG_LENGTH)
    if (!tag) continue
    const key = tag.toLocaleLowerCase("id-ID")
    if (seen.has(key)) continue
    seen.add(key)
    tags.push(tag)
    if (tags.length >= MAX_TAGS) break
  }
  return tags
}

function normalizeActionType(value: unknown): string | null {
  if (typeof value !== "string") return null
  const key = value
    .trim()
    .replace(/([a-z])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .replace(/[\s-]+/g, "_")
  return ACTION_ALIASES[key] ?? null
}

function collectCandidates(value: unknown, depth = 0): unknown[] {
  if (depth > 3) return []
  if (Array.isArray(value)) return value
  if (typeof value === "string") {
    try {
      return collectCandidates(JSON.parse(value), depth + 1)
    } catch {
      return []
    }
  }
  if (!isRecord(value)) return []
  if (pick(value, ["type", "action", "action_type", "actionType", "kind", "jenis"]) !== undefined) {
    return [value]
  }
  for (const key of ["actions", "action", "tindakan", "changes", "perubahan", "items", "data"]) {
    if (Object.hasOwn(value, key)) {
      const nested = collectCandidates(value[key], depth + 1)
      if (nested.length > 0) return nested
    }
  }
  const mapped: unknown[] = []
  for (const [key, entry] of Object.entries(value)) {
    const type = normalizeActionType(key)
    if (!type) continue
    if (Array.isArray(entry)) {
      for (const item of entry) {
        if (isRecord(item)) mapped.push({ ...item, type })
      }
    } else if (isRecord(entry)) {
      mapped.push({ ...entry, type })
    }
  }
  return mapped
}

function reject(type: string, reason: string): ParseOneResult {
  return { type, reason }
}

function parseOneAction(raw: unknown, contexts: ActionContexts): ParseOneResult {
  const record = isRecord(raw) ? raw : null
  if (!record) return reject("unknown", "not_object")

  const type = normalizeActionType(pick(record, ["type", "action", "action_type", "actionType", "kind", "jenis"]))
  if (!type) return reject("unknown", "unknown_type")

  if (type === "create_task") {
    const title = asString(pick(record, ["title", "taskTitle", "task_title", "judul", "name"]))
    if (!title) return reject(type, "missing_title")
    if (title.length > MAX_TITLE_LENGTH) return reject(type, "title_too_long")
    const projectRaw = pick(record, ["project", "projectName", "project_name", "nama_project"])
    const project = typeof projectRaw === "string" ? projectRaw.trim() : ""
    if (project.length > MAX_PROJECT_LENGTH) return reject(type, "project_too_long")
    const priorityRaw = pick(record, ["priority", "prioritas"])
    const priority = normalizePriority(priorityRaw) ?? "Medium"
    const due = normalizeDateValue(pick(record, ["dueDate", "due_date", "deadline", "targetDate", "target_date", "tenggat"]))
    if (due.provided && !due.valid) {
      return {
        type,
        warning: "invalid_date_dropped",
        action: {
          type,
          title,
          project,
          priority,
          dueDate: "",
          tags: normalizeTags(pick(record, ["tags", "tag", "labels", "label"])),
        },
      }
    }
    return {
      type,
      action: {
        type,
        title,
        project,
        priority,
        dueDate: due.value,
        tags: normalizeTags(pick(record, ["tags", "tag", "labels", "label"])),
      },
    }
  }

  if (type === "update_task") {
    const taskId = asString(pick(record, ["taskId", "task_id", "id"]))
    if (!taskId) return reject(type, "missing_id")
    const task = contexts.tasks.find((item) => item.id === taskId)
    if (!task) return reject(type, "unknown_task_id")
    const updatesRaw = pick(record, ["updates", "changes", "fields", "perubahan"])
    if (!isRecord(updatesRaw)) return reject(type, "missing_updates")
    const updates: Extract<ChatAction, { type: "update_task" }>["updates"] = {}
    const title = asString(pick(updatesRaw, ["title", "judul"]))
    if (title) {
      if (title.length > MAX_TITLE_LENGTH) return reject(type, "title_too_long")
      updates.title = title
    }
    const projectRaw = pick(updatesRaw, ["project", "projectName", "project_name"])
    if (projectRaw !== undefined) {
      if (typeof projectRaw !== "string") return reject(type, "invalid_project")
      const project = projectRaw.trim()
      if (project.length > MAX_PROJECT_LENGTH) return reject(type, "project_too_long")
      updates.project = project
    }
    const priorityRaw = pick(updatesRaw, ["priority", "prioritas"])
    if (priorityRaw !== undefined) {
      const priority = normalizePriority(priorityRaw)
      if (priority) updates.priority = priority
    }
    const dueRaw = pick(updatesRaw, ["dueDate", "due_date", "deadline", "targetDate", "target_date", "tenggat"])
    if (dueRaw !== undefined) {
      const due = normalizeDateValue(dueRaw)
      if (due.valid) updates.dueDate = due.value
    }
    const tagsRaw = pick(updatesRaw, ["tags", "tag", "labels", "label"])
    if (tagsRaw !== undefined) updates.tags = normalizeTags(tagsRaw)
    const completedRaw = pick(updatesRaw, ["completed", "done", "selesai"])
    if (completedRaw !== undefined) {
      const completed = asBoolean(completedRaw)
      if (completed !== undefined) updates.completed = completed
    }
    if (Object.keys(updates).length === 0) return reject(type, "empty_updates")
    return { type, action: { type, taskId: task.id, taskTitle: task.title, updates } }
  }

  if (type === "delete_task") {
    const taskId = asString(pick(record, ["taskId", "task_id", "id"]))
    if (!taskId) return reject(type, "missing_id")
    const task = contexts.tasks.find((item) => item.id === taskId)
    if (!task) return reject(type, "unknown_task_id")
    return { type, action: { type, taskId: task.id, taskTitle: task.title } }
  }

  if (type === "create_project") {
    const name = asString(pick(record, ["name", "projectName", "project_name", "title", "nama"]))
    if (!name) return reject(type, "missing_name")
    if (name.length > MAX_PROJECT_LENGTH) return reject(type, "name_too_long")
    const due = normalizeDateValue(pick(record, ["dueDate", "due_date", "deadline", "targetDate", "target_date", "tenggat"]))
    if (due.provided && !due.valid) {
      return { type, warning: "invalid_date_dropped", action: { type, name, dueDate: "" } }
    }
    return { type, action: { type, name, dueDate: due.value } }
  }

  if (type === "update_project") {
    const projectId = asString(pick(record, ["projectId", "project_id", "id"]))
    if (!projectId) return reject(type, "missing_id")
    const project = contexts.projects.find((item) => item.id === projectId)
    if (!project) return reject(type, "unknown_project_id")
    const updatesRaw = pick(record, ["updates", "changes", "fields", "perubahan"])
    if (!isRecord(updatesRaw)) return reject(type, "missing_updates")
    const updates: Extract<ChatAction, { type: "update_project" }>["updates"] = {}
    const name = asString(pick(updatesRaw, ["name", "title", "judul"]))
    if (name) {
      if (name.length > MAX_PROJECT_LENGTH) return reject(type, "name_too_long")
      updates.name = name
    }
    const dueRaw = pick(updatesRaw, ["dueDate", "due_date", "deadline", "targetDate", "target_date", "tenggat"])
    if (dueRaw !== undefined) {
      const due = normalizeDateValue(dueRaw)
      if (due.valid) updates.dueDate = due.value
    }
    if (Object.keys(updates).length === 0) return reject(type, "empty_updates")
    return { type, action: { type, projectId: project.id, projectName: project.name, updates } }
  }

  if (type === "delete_project") {
    const projectId = asString(pick(record, ["projectId", "project_id", "id"]))
    if (!projectId) return reject(type, "missing_id")
    const project = contexts.projects.find((item) => item.id === projectId)
    if (!project) return reject(type, "unknown_project_id")
    return { type, action: { type, projectId: project.id, projectName: project.name } }
  }

  if (type === "create_event") {
    const title = asString(pick(record, ["title", "name", "judul"]))
    if (!title) return reject(type, "missing_title")
    if (title.length > MAX_TITLE_LENGTH) return reject(type, "title_too_long")
    const date = normalizeDateValue(pick(record, ["date", "startDate", "start_date", "dateKey", "tanggal"]))
    if (!date.provided || !date.valid || !date.value) return reject(type, "invalid_date")
    const time = normalizeTimeValue(pick(record, ["time", "startTime", "start_time", "waktu"]))
    if (time.provided && !time.valid) {
      return { type, warning: "invalid_time_dropped", action: { type, title, date: date.value, time: "" } }
    }
    return { type, action: { type, title, date: date.value, time: time.value } }
  }

  if (type === "update_event") {
    const eventId = asString(pick(record, ["eventId", "event_id", "id"]))
    if (!eventId) return reject(type, "missing_id")
    const event = contexts.events.find((item) => item.id === eventId)
    if (!event) return reject(type, "unknown_event_id")
    const updatesRaw = pick(record, ["updates", "changes", "fields", "perubahan"])
    if (!isRecord(updatesRaw)) return reject(type, "missing_updates")
    const updates: Extract<ChatAction, { type: "update_event" }>["updates"] = {}
    const title = asString(pick(updatesRaw, ["title", "name", "judul"]))
    if (title) {
      if (title.length > MAX_TITLE_LENGTH) return reject(type, "title_too_long")
      updates.title = title
    }
    const dateRaw = pick(updatesRaw, ["date", "startDate", "start_date", "dateKey", "tanggal"])
    if (dateRaw !== undefined) {
      const date = normalizeDateValue(dateRaw)
      if (date.valid && date.value) updates.date = date.value
    }
    const timeRaw = pick(updatesRaw, ["time", "startTime", "start_time", "waktu"])
    if (timeRaw !== undefined) {
      const time = normalizeTimeValue(timeRaw)
      if (time.valid) updates.time = time.value
    }
    if (Object.keys(updates).length === 0) return reject(type, "empty_updates")
    return { type, action: { type, eventId: event.id, eventTitle: event.title, updates } }
  }

  if (type === "delete_event") {
    const eventId = asString(pick(record, ["eventId", "event_id", "id"]))
    if (!eventId) return reject(type, "missing_id")
    const event = contexts.events.find((item) => item.id === eventId)
    if (!event) return reject(type, "unknown_event_id")
    return { type, action: { type, eventId: event.id, eventTitle: event.title } }
  }

  if (type === "create_note") {
    const title = asString(pick(record, ["title", "name", "judul"]))
    if (!title) return reject(type, "missing_title")
    if (title.length > MAX_TITLE_LENGTH) return reject(type, "title_too_long")
    const contentRaw = pick(record, ["content", "body", "isi", "text"])
    if (contentRaw !== undefined && typeof contentRaw !== "string") return reject(type, "invalid_content")
    const content = typeof contentRaw === "string" ? contentRaw.trim() : ""
    if (content.length > MAX_NOTE_CONTENT) return reject(type, "content_too_long")
    return { type, action: { type, title, content } }
  }

  if (type === "update_note") {
    const noteId = asString(pick(record, ["noteId", "note_id", "id"]))
    if (!noteId) return reject(type, "missing_id")
    const note = contexts.notes.find((item) => item.id === noteId)
    if (!note) return reject(type, "unknown_note_id")
    const updatesRaw = pick(record, ["updates", "changes", "fields", "perubahan"])
    if (!isRecord(updatesRaw)) return reject(type, "missing_updates")
    const updates: Extract<ChatAction, { type: "update_note" }>["updates"] = {}
    const title = asString(pick(updatesRaw, ["title", "name", "judul"]))
    if (title) {
      if (title.length > MAX_TITLE_LENGTH) return reject(type, "title_too_long")
      updates.title = title
    }
    const contentRaw = pick(updatesRaw, ["content", "body", "isi", "text"])
    if (contentRaw !== undefined) {
      if (typeof contentRaw !== "string") return reject(type, "invalid_content")
      if (contentRaw.length > MAX_NOTE_CONTENT) return reject(type, "content_too_long")
      updates.content = contentRaw.trim()
    }
    if (Object.keys(updates).length === 0) return reject(type, "empty_updates")
    return { type, action: { type, noteId: note.id, noteTitle: note.title, updates } }
  }

  if (type === "delete_note") {
    const noteId = asString(pick(record, ["noteId", "note_id", "id"]))
    if (!noteId) return reject(type, "missing_id")
    const note = contexts.notes.find((item) => item.id === noteId)
    if (!note) return reject(type, "unknown_note_id")
    return { type, action: { type, noteId: note.id, noteTitle: note.title } }
  }

  return reject(type, "unsupported_type")
}

function alignCreatedProjectNames(actions: ChatAction[]) {
  const createdProjects = actions.filter(
    (action): action is Extract<ChatAction, { type: "create_project" }> => action.type === "create_project",
  )
  if (createdProjects.length === 0) return
  const normalize = (value: string) => value.trim().toLocaleLowerCase("id-ID")
  for (const action of actions) {
    if (action.type !== "create_task") continue
    if (createdProjects.length === 1) {
      const project = createdProjects[0]
      if (!action.project || normalize(action.project) === normalize(project.name)) {
        action.project = project.name
      }
      continue
    }
    const match = createdProjects.find((project) => normalize(project.name) === normalize(action.project))
    if (match) action.project = match.name
  }
}

function emptyDiagnostics(): ActionParseDiagnostics {
  return { returned: 0, valid: 0, rejected: 0, reasons: {}, warnings: {} }
}

export function parseActions(value: unknown, contexts: ActionContexts): {
  actions: ChatAction[]
  diagnostics: ActionParseDiagnostics
} {
  const diagnostics = emptyDiagnostics()
  const candidates = collectCandidates(value)
  diagnostics.returned = candidates.length
  if (candidates.length > MAX_ACTIONS) {
    diagnostics.reasons["limit:truncated"] = candidates.length - MAX_ACTIONS
  }

  const actions: ChatAction[] = []
  for (const candidate of candidates.slice(0, MAX_ACTIONS)) {
    const result = parseOneAction(candidate, contexts)
    if (result.action) {
      actions.push(result.action)
    } else {
      const key = `${result.type}:${result.reason ?? "unknown"}`
      diagnostics.reasons[key] = (diagnostics.reasons[key] ?? 0) + 1
    }
    if (result.warning) {
      const key = `${result.type}:${result.warning}`
      diagnostics.warnings[key] = (diagnostics.warnings[key] ?? 0) + 1
    }
  }
  alignCreatedProjectNames(actions)
  diagnostics.valid = actions.length
  diagnostics.rejected = Math.max(0, Math.min(candidates.length, MAX_ACTIONS) - actions.length)
  return { actions, diagnostics }
}

function stripCodeFence(value: string) {
  return value
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim()
}

function extractJson(value: string): unknown | null {
  const direct = stripCodeFence(value)
  try {
    return JSON.parse(direct)
  } catch {
    // Try the first JSON object/array embedded in surrounding prose.
  }
  const startObject = direct.indexOf("{")
  const startArray = direct.indexOf("[")
  const start =
    startObject === -1 ? startArray : startArray === -1 ? startObject : Math.min(startObject, startArray)
  if (start === -1) return null
  const end = Math.max(direct.lastIndexOf("}"), direct.lastIndexOf("]"))
  if (end <= start) return null
  try {
    return JSON.parse(direct.slice(start, end + 1))
  } catch {
    return null
  }
}

export function parseAssistantContent(
  content: string,
  finishReason: string | null,
  contexts: ActionContexts,
): ParsedAssistantContent {
  const trimmed = content.trim()
  const parsed = extractJson(trimmed)
  const looksLikeJson = /^[{[]/.test(stripCodeFence(trimmed))
  const jsonValid = parsed !== null
  const jsonTruncated =
    finishReason === "MAX_TOKENS" ||
    (!jsonValid && looksLikeJson && !/[}\]]\s*$/.test(stripCodeFence(trimmed)))

  if (parsed === null) {
    return {
      reply: trimmed,
      lookup: null,
      actions: [],
      diagnostics: emptyDiagnostics(),
      jsonValid: false,
      jsonTruncated,
      hadActionsField: false,
    }
  }

  if (Array.isArray(parsed)) {
    const result = parseActions(parsed, contexts)
    return {
      reply:
        result.actions.length > 0
          ? "Perubahan sudah disiapkan. Tinjau usulannya lalu terapkan."
          : "Maaf, saya belum bisa menyusun jawaban. Coba ulangi pertanyaannya.",
      lookup: null,
      actions: result.actions,
      diagnostics: result.diagnostics,
      jsonValid: true,
      jsonTruncated,
      hadActionsField: true,
    }
  }

  if (!isRecord(parsed)) {
    return {
      reply: trimmed,
      lookup: null,
      actions: [],
      diagnostics: emptyDiagnostics(),
      jsonValid: false,
      jsonTruncated,
      hadActionsField: false,
    }
  }

  const replyRaw = pick(parsed, ["reply", "message", "pesan", "jawaban"])
  let reply = typeof replyRaw === "string" ? replyRaw.trim() : ""
  const lookup = normalizeLookupQuery(
    pick(parsed, ["lookup", "webQuery", "web_query", "searchQuery", "search_query"]),
  )
  const actionsValue = pick(parsed, ["actions", "action", "tindakan", "changes", "perubahan"])
  const hadActionsField = actionsValue !== undefined
  const result = parseActions(actionsValue, contexts)
  if (!reply && result.actions.length > 0) {
    reply = "Perubahan sudah disiapkan. Tinjau usulannya lalu terapkan."
  }
  return {
    reply,
    lookup,
    actions: result.actions,
    diagnostics: result.diagnostics,
    jsonValid: true,
    jsonTruncated,
    hadActionsField,
  }
}

export function looksLikeActionPromise(reply: string): boolean {
  const text = reply.trim()
  if (!text) return false
  if (/\b(tidak|belum)\s+(ada|perlu|bisa).{0,40}(konfirmasi|perubahan|diterapkan|membuat|menyiapkan)/i.test(text)) {
    return false
  }
  return (
    /\b(silakan|mohon|silahkan)\s+(konfirmasi|konfirmasikan|tinjau|periksa|setujui|terapkan)/i.test(text) ||
    /\bkonfirmasikan\b/i.test(text) ||
    /\b(siap|tinggal)\s+(untuk\s+)?(diterapkan|dikonfirmasi|menekan|klik)/i.test(text) ||
    /\bsaya\s+(sudah|telah)\s+(membuat|menambahkan|menyusun|menjadwalkan|menyiapkan)/i.test(text) ||
    /\bberhasil\s+(membuat|menambahkan|menyusun|menjadwalkan|menyiapkan)/i.test(text) ||
    /\bberikut\s+(usulan|rencana perubahan|daftar tugas|perubahannya)\b/i.test(text)
  )
}

export function isScheduleRecapRequest(message: string): boolean {
  const text = message.trim().toLowerCase()
  if (!/\b(recap|rekap|rangkuman|ringkasan)\b/.test(text)) return false
  if (!/\b(jadwal|agenda|kalender)\b/.test(text)) return false
  return !/\b(tambah|buat|ubah|hapus|jadwalkan|susun|rencanakan)\b/.test(
    text.replace(/\b(buat|beri|kasih|minta)\s+(recap|rekap|rangkuman|ringkasan)\b/g, ""),
  )
}
