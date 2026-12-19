import {
  getAuthenticatedUserId,
  getUserCollection,
} from "@/lib/user-data-api"
import type { ChatAction } from "@/lib/chat-actions"
import {
  callGemini,
  DEFAULT_GEMINI_FALLBACK_MODEL,
  DEFAULT_GEMINI_MODEL,
  resolveGeminiModelName,
  type GeminiFailure,
} from "@/lib/chat-ai"
import {
  buildGeminiContents,
  buildSystemInstruction,
  type EventContext,
  type NoteContext,
  type ProjectContext,
  type TaskContext,
} from "@/lib/chat-prompt"

export const runtime = "nodejs"
// Worst-case Gemini work is ~61s (2 primary attempts + 1 fallback); 90s stays
// below the 300s Vercel Hobby/Pro function limit while leaving room for Firestore.
export const maxDuration = 90

const maxMessageLength = 4_000
const conversationLimit = 12
const contextLimit = 30
const notesContextLimit = 12
const noteContentLimit = 4_000
const historyContentLimit = 1_500
const maxOutputTokens = 1024
const slowResponseMessage = "Asisten sedang lambat, coba lagi."

const sensitiveMessagePatterns = [
  /\b(?:CLERK_SECRET_KEY|GEMINI_API_KEY|GOOGLE_API_KEY|GOOGLE_GENERATIVE_AI_API_KEY|FIREBASE_ADMIN_PRIVATE_KEY|NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY)\s*=/i,
  /\bAIza[0-9A-Za-z_-]{16,}\b/,
  /\bAQ\.[A-Za-z0-9_-]{24,}\b/,
  /\bsk_(?:test|live)_[A-Za-z0-9_-]{12,}\b/,
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
]

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function isPriority(value: unknown): value is "High" | "Medium" | "Low" {
  return value === "High" || value === "Medium" || value === "Low"
}

function parseActions(
  value: unknown,
  tasks: TaskContext[],
  projects: ProjectContext[],
  events: EventContext[],
  notes: NoteContext[],
): ChatAction[] {
  if (!Array.isArray(value)) return []

  const taskById = new Map(tasks.map((item) => [item.id, item]))
  const projectById = new Map(projects.map((item) => [item.id, item]))
  const eventById = new Map(events.map((item) => [item.id, item]))
  const noteById = new Map(notes.map((item) => [item.id, item]))
  const parsed: ChatAction[] = []

  for (const candidate of value.slice(0, 8)) {
    if (!isRecord(candidate)) continue

    if (
      candidate.type === "create_task" &&
      typeof candidate.title === "string" &&
      candidate.title.trim().length > 0 &&
      candidate.title.length <= 200 &&
      (candidate.project === undefined || (typeof candidate.project === "string" && candidate.project.length <= 200)) &&
      (candidate.priority === undefined || isPriority(candidate.priority)) &&
      (candidate.dueDate === undefined || (typeof candidate.dueDate === "string" && candidate.dueDate.length <= 20)) &&
      (candidate.tags === undefined ||
        (Array.isArray(candidate.tags) &&
          candidate.tags.length <= 10 &&
          candidate.tags.every((tag) => typeof tag === "string" && tag.length <= 40)))
    ) {
      parsed.push({
        type: "create_task",
        title: candidate.title.trim(),
        project: typeof candidate.project === "string" ? candidate.project.trim() : "",
        priority: isPriority(candidate.priority) ? candidate.priority : "Medium",
        dueDate: typeof candidate.dueDate === "string" ? candidate.dueDate : "",
        tags: Array.isArray(candidate.tags) ? candidate.tags : [],
      })
      continue
    }

    if (candidate.type === "update_task" && typeof candidate.taskId === "string" && isRecord(candidate.updates)) {
      const task = taskById.get(candidate.taskId)
      const updates = candidate.updates
      const cleanUpdates: Extract<ChatAction, { type: "update_task" }>["updates"] = {}
      if (typeof updates.title === "string" && updates.title.trim() && updates.title.length <= 200) {
        cleanUpdates.title = updates.title.trim()
      }
      if (typeof updates.project === "string" && updates.project.length <= 200) {
        cleanUpdates.project = updates.project.trim()
      }
      if (isPriority(updates.priority)) cleanUpdates.priority = updates.priority
      if (typeof updates.dueDate === "string" && updates.dueDate.length <= 20) {
        cleanUpdates.dueDate = updates.dueDate
      }
      if (
        Array.isArray(updates.tags) &&
        updates.tags.length <= 10 &&
        updates.tags.every((tag) => typeof tag === "string" && tag.length <= 40)
      ) {
        cleanUpdates.tags = updates.tags
      }
      if (typeof updates.completed === "boolean") cleanUpdates.completed = updates.completed

      if (task && Object.keys(cleanUpdates).length > 0) {
        parsed.push({
          type: "update_task",
          taskId: task.id,
          taskTitle: task.title,
          updates: cleanUpdates,
        })
      }
      continue
    }

    if (candidate.type === "delete_task" && typeof candidate.taskId === "string") {
      const task = taskById.get(candidate.taskId)
      if (task) parsed.push({ type: "delete_task", taskId: task.id, taskTitle: task.title })
      continue
    }

    if (
      candidate.type === "create_project" &&
      typeof candidate.name === "string" &&
      candidate.name.trim() &&
      candidate.name.length <= 200 &&
      (candidate.dueDate === undefined || (typeof candidate.dueDate === "string" && candidate.dueDate.length <= 20))
    ) {
      parsed.push({
        type: "create_project",
        name: candidate.name.trim(),
        dueDate: typeof candidate.dueDate === "string" ? candidate.dueDate : "",
      })
      continue
    }

    if (candidate.type === "update_project" && typeof candidate.projectId === "string" && isRecord(candidate.updates)) {
      const project = projectById.get(candidate.projectId)
      const updates: Extract<ChatAction, { type: "update_project" }>["updates"] = {}
      if (typeof candidate.updates.name === "string" && candidate.updates.name.trim() && candidate.updates.name.length <= 200) {
        updates.name = candidate.updates.name.trim()
      }
      if (typeof candidate.updates.dueDate === "string" && candidate.updates.dueDate.length <= 20) {
        updates.dueDate = candidate.updates.dueDate
      }
      if (project && Object.keys(updates).length) {
        parsed.push({ type: "update_project", projectId: project.id, projectName: project.name, updates })
      }
      continue
    }

    if (candidate.type === "delete_project" && typeof candidate.projectId === "string") {
      const project = projectById.get(candidate.projectId)
      if (project) {
        parsed.push({ type: "delete_project", projectId: project.id, projectName: project.name })
      }
      continue
    }

    if (
      candidate.type === "create_event" &&
      typeof candidate.title === "string" &&
      candidate.title.trim() &&
      candidate.title.length <= 200 &&
      typeof candidate.date === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(candidate.date) &&
      (candidate.time === undefined || (typeof candidate.time === "string" && candidate.time.length <= 10))
    ) {
      parsed.push({
        type: "create_event",
        title: candidate.title.trim(),
        date: candidate.date,
        time: typeof candidate.time === "string" ? candidate.time : "",
      })
      continue
    }

    if (candidate.type === "update_event" && typeof candidate.eventId === "string" && isRecord(candidate.updates)) {
      const event = eventById.get(candidate.eventId)
      const updates: Extract<ChatAction, { type: "update_event" }>["updates"] = {}
      if (typeof candidate.updates.title === "string" && candidate.updates.title.trim() && candidate.updates.title.length <= 200) {
        updates.title = candidate.updates.title.trim()
      }
      if (typeof candidate.updates.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(candidate.updates.date)) {
        updates.date = candidate.updates.date
      }
      if (typeof candidate.updates.time === "string" && candidate.updates.time.length <= 10) {
        updates.time = candidate.updates.time
      }
      if (event && Object.keys(updates).length) {
        parsed.push({ type: "update_event", eventId: event.id, eventTitle: event.title, updates })
      }
      continue
    }

    if (candidate.type === "delete_event" && typeof candidate.eventId === "string") {
      const event = eventById.get(candidate.eventId)
      if (event) parsed.push({ type: "delete_event", eventId: event.id, eventTitle: event.title })
      continue
    }

    if (
      candidate.type === "create_note" &&
      typeof candidate.title === "string" &&
      candidate.title.trim().length > 0 &&
      candidate.title.length <= 200 &&
      typeof candidate.content === "string" &&
      candidate.content.length <= 10_000
    ) {
      parsed.push({
        type: "create_note",
        title: candidate.title.trim(),
        content: candidate.content.trim(),
      })
      continue
    }

    if (candidate.type === "update_note" && typeof candidate.noteId === "string" && isRecord(candidate.updates)) {
      const note = noteById.get(candidate.noteId)
      const updates: Extract<ChatAction, { type: "update_note" }>["updates"] = {}
      if (typeof candidate.updates.title === "string" && candidate.updates.title.trim() && candidate.updates.title.length <= 200) {
        updates.title = candidate.updates.title.trim()
      }
      if (typeof candidate.updates.content === "string" && candidate.updates.content.length <= 10_000) {
        updates.content = candidate.updates.content
      }
      if (note && Object.keys(updates).length) {
        parsed.push({ type: "update_note", noteId: note.id, noteTitle: note.title, updates })
      }
      continue
    }

    if (candidate.type === "delete_note" && typeof candidate.noteId === "string") {
      const note = noteById.get(candidate.noteId)
      if (note) parsed.push({ type: "delete_note", noteId: note.id, noteTitle: note.title })
    }
  }

  return parsed
}

function parseAssistantResponse(
  content: string,
  tasks: TaskContext[],
  projects: ProjectContext[],
  events: EventContext[],
  notes: NoteContext[],
) {
  const json = content.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "")
  try {
    const result: unknown = JSON.parse(json)
    if (isRecord(result) && typeof result.reply === "string" && result.reply.trim()) {
      return { reply: result.reply.trim(), actions: parseActions(result.actions, tasks, projects, events, notes) }
    }
  } catch {
    // Fall back to the model's plain-text response when it does not follow the requested JSON format.
  }
  return { reply: content.trim(), actions: [] as ChatAction[] }
}

function geminiFailureResponse(failure: GeminiFailure) {
  const noStore = { "Cache-Control": "private, no-store" }
  if (failure.kind === "timeout") {
    console.warn(
      `[chat] returning 504 timeout response after ${failure.totalDurationMs}ms (model=${failure.model}, attempts=${failure.attempts}, retries=${failure.retries}, fallback=${failure.usedFallback})`,
    )
    return Response.json({ error: slowResponseMessage }, { status: 504, headers: noStore })
  }

  const detail = failure.detail ?? ""
  const upstreamStatus = failure.kind === "http" ? failure.httpStatus : undefined
  const apiKeyRejected =
    failure.apiReason === "API_KEY_INVALID" ||
    failure.apiReason === "API_KEY_EXPIRED" ||
    failure.apiReason === "API_KEY_SERVICE_BLOCKED" ||
    failure.apiStatus === "UNAUTHENTICATED" ||
    /api key (?:not valid|invalid|expired)/i.test(detail)
  const error = apiKeyRejected
    ? "Konfigurasi API AI ditolak. Periksa GEMINI_API_KEY di environment server."
    : upstreamStatus === 400
      ? "Permintaan ke layanan AI tidak valid. Coba lagi atau periksa konfigurasi model."
      : upstreamStatus === 401 || upstreamStatus === 403
        ? "Konfigurasi API AI ditolak. Periksa GEMINI_API_KEY di environment server."
        : upstreamStatus === 404
          ? "Model AI tidak ditemukan atau sedang tidak tersedia. Periksa GEMINI_MODEL."
          : upstreamStatus === 429
            ? "Batas penggunaan AI tercapai. Tunggu sebentar lalu coba lagi."
            : upstreamStatus === 503
              ? "Layanan AI sedang sibuk dan model cadangan juga belum berhasil. Coba lagi sebentar lagi."
              : upstreamStatus && upstreamStatus >= 500
                ? "Layanan AI sedang bermasalah. Coba lagi nanti."
                : failure.kind !== "http"
                  ? "Layanan AI sedang bermasalah. Coba lagi nanti."
                  : "Permintaan AI ditolak. Periksa konfigurasi model lalu coba lagi."
  return Response.json({ error }, { status: upstreamStatus === 429 ? 429 : 502, headers: noStore })
}

function isSameOrigin(request: Request) {
  const origin = request.headers.get("origin")
  return !origin || origin === new URL(request.url).origin
}

const BLOCKED_FINISH_REASONS = new Set([
  "SAFETY",
  "RECITATION",
  "BLOCKLIST",
  "PROHIBITED_CONTENT",
  "SPII",
  "IMAGE_SAFETY",
])

export async function POST(request: Request) {
  const requestStartedAt = Date.now()
  const userId = await getAuthenticatedUserId()
  if (!userId) return Response.json({ error: "Silakan login kembali." }, { status: 401 })
  if (!isSameOrigin(request)) return Response.json({ error: "Permintaan tidak valid." }, { status: 403 })

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return Response.json({ error: "Pesan tidak valid." }, { status: 400 })
  }

  const message =
    typeof body === "object" && body !== null && "message" in body
      ? body.message
      : undefined
  if (typeof message !== "string" || !message.trim() || message.length > maxMessageLength) {
    return Response.json({ error: "Pesan tidak valid." }, { status: 400 })
  }
  if (sensitiveMessagePatterns.some((pattern) => pattern.test(message))) {
    return Response.json(
      { error: "Pesan tampaknya berisi credential atau API key. Hapus credential sebelum mengirim pesan." },
      { status: 400 },
    )
  }

  const apiKey =
    process.env.GEMINI_API_KEY?.trim() ||
    process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim() ||
    process.env.GOOGLE_API_KEY?.trim()
  if (!apiKey) {
    console.error("Gemini is not configured: GEMINI_API_KEY is missing.")
    return Response.json(
      { error: "Layanan AI belum dikonfigurasi. Pastikan GEMINI_API_KEY sudah diatur di environment server." },
      { status: 503 },
    )
  }
  const primaryModel = resolveGeminiModelName(process.env.GEMINI_MODEL, DEFAULT_GEMINI_MODEL)
  const fallbackModel = resolveGeminiModelName(process.env.GEMINI_FALLBACK_MODEL, DEFAULT_GEMINI_FALLBACK_MODEL)

  try {
    const [historySnapshot, tasksSnapshot, projectsSnapshot, eventsSnapshot, notesSnapshot] = await Promise.all([
      getUserCollection(userId, "chatMessages").orderBy("createdAt", "desc").limit(conversationLimit).get(),
      getUserCollection(userId, "tasks").limit(contextLimit).get(),
      getUserCollection(userId, "projects").limit(contextLimit).get(),
      getUserCollection(userId, "events").limit(contextLimit).get(),
      getUserCollection(userId, "notes").orderBy("updatedAt", "desc").limit(notesContextLimit).get(),
    ])
    const trimmedMessage = message.trim()
    const history = historySnapshot.docs
      .reverse()
      .map((document) => document.data())
      .filter(
        (item): item is { role: "user" | "assistant"; text: string } =>
          (item.role === "user" || item.role === "assistant") && typeof item.text === "string",
      )
      .map((item) => ({ role: item.role, content: item.text }))
    // The client saves the current user message before calling this endpoint,
    // so the newest history entry is usually the same message we are about to send.
    const latestHistoryItem = history[history.length - 1]
    if (latestHistoryItem && latestHistoryItem.role === "user" && latestHistoryItem.content.trim() === trimmedMessage) {
      history.pop()
    }
    const compactHistory = history.map((item) => ({
      role: item.role,
      content: item.content.slice(0, historyContentLimit),
    }))
    const tasks: TaskContext[] = tasksSnapshot.docs.map((document) => {
      const data = document.data()
      return {
        id: document.id,
        title: typeof data.title === "string" ? data.title : "",
        project: typeof data.project === "string" ? data.project : "",
        priority: isPriority(data.priority) ? data.priority : "Medium",
        dueDate: typeof data.dueDate === "string" ? data.dueDate : "",
        completed: data.completed === true,
        tags: Array.isArray(data.tags) ? data.tags.filter((tag): tag is string => typeof tag === "string") : [],
      }
    })
    const projects: ProjectContext[] = projectsSnapshot.docs.map((document) => {
      const data = document.data()
      return {
        id: document.id,
        name: typeof data.name === "string" ? data.name : "",
        dueDate: typeof data.dueDate === "string" ? data.dueDate : "",
      }
    })
    const events: EventContext[] = eventsSnapshot.docs.map((document) => {
      const data = document.data()
      return {
        id: document.id,
        title: typeof data.title === "string" ? data.title : "",
        date: typeof data.date === "string" ? data.date : "",
        time: typeof data.time === "string" ? data.time : "",
      }
    })
    const notes: NoteContext[] = notesSnapshot.docs.map((document) => {
      const data = document.data()
      return {
        id: document.id,
        title: typeof data.title === "string" ? data.title : "",
        content:
          typeof data.content === "string"
            ? data.content.slice(0, noteContentLimit)
            : "",
        contentTruncated:
          typeof data.content === "string" && data.content.length > noteContentLimit,
        updatedAt: typeof data.updatedAt === "number" ? data.updatedAt : null,
      }
    })

    const contextLoadedAt = Date.now()
    console.info(
      `[chat] context loaded in ${contextLoadedAt - requestStartedAt}ms (history=${compactHistory.length}, tasks=${tasks.length}, projects=${projects.length}, events=${events.length}, notes=${notes.length}, primaryModel=${primaryModel}, fallbackModel=${fallbackModel})`,
    )

    const geminiResult = await callGemini({
      apiKey,
      primaryModel,
      fallbackModel,
      systemInstruction: buildSystemInstruction(tasks, projects, events, notes),
      contents: buildGeminiContents(compactHistory, trimmedMessage),
      maxOutputTokens,
    })
    if (!geminiResult.ok) {
      return geminiFailureResponse(geminiResult)
    }

    const { content, finishReason, promptBlockReason } = geminiResult
    const noStore = { "Cache-Control": "private, no-store" }

    if (promptBlockReason || (finishReason && BLOCKED_FINISH_REASONS.has(finishReason))) {
      console.error(
        `Gemini response was blocked (model=${geminiResult.model}, finishReason=${finishReason ?? "none"}, blockReason=${promptBlockReason ?? "none"}).`,
      )
      return Response.json(
        { error: "Permintaan diblokir oleh filter keamanan AI. Coba ubah kalimatmu lalu kirim lagi." },
        { status: 502, headers: noStore },
      )
    }

    if (!content) {
      console.error(
        `Gemini returned an empty response (model=${geminiResult.model}, finishReason=${finishReason ?? "unknown"}, promptTokens=${geminiResult.usage.promptTokens}, outputTokens=${geminiResult.usage.outputTokens}, thoughtTokens=${geminiResult.usage.thoughtTokens}).`,
      )
      return Response.json(
        {
          error:
            finishReason === "MAX_TOKENS"
              ? "Jawaban AI terlalu panjang sehingga terpotong. Coba minta yang lebih singkat."
              : "Asisten AI tidak memberikan jawaban. Coba lagi.",
        },
        { status: 502, headers: noStore },
      )
    }

    const assistantResponse = parseAssistantResponse(content, tasks, projects, events, notes)
    return Response.json(assistantResponse, { headers: noStore })
  } catch (error) {
    if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
      console.error(`Request timed out after ${Date.now() - requestStartedAt}ms.`)
      return Response.json(
        { error: slowResponseMessage },
        { status: 504, headers: { "Cache-Control": "private, no-store" } },
      )
    }
    console.error(
      `Failed to generate an AI response after ${Date.now() - requestStartedAt}ms.`,
      error instanceof Error ? error.message : "Unknown error",
    )
    return Response.json(
      { error: "Asisten AI sedang bermasalah. Coba lagi nanti." },
      { status: 502, headers: { "Cache-Control": "private, no-store" } },
    )
  }
}
