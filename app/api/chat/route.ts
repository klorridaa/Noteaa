import {
  getAuthenticatedUserId,
  getUserCollection,
} from "@/lib/user-data-api"
import {
  callGemini,
  DEFAULT_GEMINI_FALLBACK_MODEL,
  DEFAULT_GEMINI_MODEL,
  resolveGeminiModelName,
  type GeminiContent,
  type GeminiFailure,
} from "@/lib/chat-ai"
import {
  isScheduleRecapRequest,
  looksLikeActionPromise,
  parseAssistantContent,
  type ActionContexts,
  type ActionParseDiagnostics,
  type ParsedAssistantContent,
} from "@/lib/chat-action-parser"
import { buildScheduleRecap } from "@/lib/chat-recap"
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
// 20 actions (1 project + up to 12 staged tasks) need more room than 1024 tokens.
const maxOutputTokens = 2_048
const correctionBudgetMs = 60_000
const functionBudgetMs = 85_000
const slowResponseMessage = "Asisten sedang lambat, coba lagi."
const actionFallbackMessage =
  "Saya belum berhasil menyiapkan perubahannya, coba ulangi atau perjelas permintaannya"
const correctionInstruction =
  'Jawaban sebelumnya menjanjikan perubahan tetapi tidak menyertakan aksi yang valid. Ulangi sekarang. Balas HANYA JSON valid dengan "reply" singkat dan "actions" yang benar-benar diminta. Jika ini permintaan jadwal project, sertakan 1 create_project dan 6-12 create_task bertahap dengan nama project PERSIS sama. Jangan mengajak konfirmasi jika actions kosong.'

const sensitiveMessagePatterns = [
  /\b(?:CLERK_SECRET_KEY|GEMINI_API_KEY|GOOGLE_API_KEY|GOOGLE_GENERATIVE_AI_API_KEY|FIREBASE_ADMIN_PRIVATE_KEY|NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY)\s*=/i,
  /\bAIza[0-9A-Za-z_-]{16,}\b/,
  /\bAQ\.[A-Za-z0-9_-]{24,}\b/,
  /\bsk_(?:test|live)_[A-Za-z0-9_-]{12,}\b/,
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
]

function isPriority(value: unknown): value is "High" | "Medium" | "Low" {
  return value === "High" || value === "Medium" || value === "Low"
}

function formatCounts(counts: Record<string, number>) {
  const entries = Object.entries(counts).filter(([, count]) => count > 0)
  return entries.length ? entries.map(([key, count]) => `${key}=${count}`).join(",") : "-"
}

function logParsedActions(
  label: string,
  parsed: ParsedAssistantContent,
  finishReason: string | null,
  model: string,
) {
  const diagnostics: ActionParseDiagnostics = parsed.diagnostics
  console.info(
    `[chat] parse ${label} model=${model} finishReason=${finishReason ?? "-"} jsonValid=${parsed.jsonValid} jsonTruncated=${parsed.jsonTruncated} hadActionsField=${parsed.hadActionsField} rawActions=${diagnostics.returned} validActions=${diagnostics.valid} rejectedActions=${diagnostics.rejected} reasons=${formatCounts(diagnostics.reasons)} warnings=${formatCounts(diagnostics.warnings)} replyChars=${parsed.reply.length}`,
  )
}

function appendCorrection(contents: GeminiContent[], correction: string): GeminiContent[] {
  const copy = contents.map((content) => ({
    role: content.role,
    parts: content.parts.map((part) => ({ ...part })),
  }))
  const last = copy[copy.length - 1]
  if (last && last.role === "user") {
    last.parts[0].text = `${last.parts[0].text}\n\n${correction}`
  } else {
    copy.push({ role: "user", parts: [{ text: correction }] })
  }
  return copy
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

    const noStore = { "Cache-Control": "private, no-store" }
    const contexts: ActionContexts = { tasks, projects, events, notes }

    // A schedule recap must cover overdue, today, next 7 days, and undated items.
    // Building it deterministically avoids the model only listing today's agenda.
    if (isScheduleRecapRequest(trimmedMessage)) {
      const recap = buildScheduleRecap(tasks, projects, events)
      console.info(`[chat] deterministic schedule recap chars=${recap.length}`)
      return Response.json({ reply: recap, actions: [] }, { headers: noStore })
    }

    const isFirstMessage = compactHistory.length === 0
    const systemInstruction = buildSystemInstruction(tasks, projects, events, notes, isFirstMessage)
    const baseContents = buildGeminiContents(compactHistory, trimmedMessage)

    const geminiResult = await callGemini({
      apiKey,
      primaryModel,
      fallbackModel,
      systemInstruction,
      contents: baseContents,
      maxOutputTokens,
    })
    if (!geminiResult.ok) {
      return geminiFailureResponse(geminiResult)
    }

    const { content, finishReason, promptBlockReason } = geminiResult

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

    let parsed = parseAssistantContent(content, finishReason, contexts)
    logParsedActions("primary", parsed, finishReason, geminiResult.model)

    let correctionUsed = false
    const shouldCorrect =
      parsed.actions.length === 0 &&
      (looksLikeActionPromise(parsed.reply) || parsed.jsonTruncated)
    if (shouldCorrect) {
      const remainingBudget = functionBudgetMs - (Date.now() - requestStartedAt)
      if (remainingBudget > 12_000) {
        correctionUsed = true
        console.warn(
          `[chat] no valid actions but reply promised a change (jsonTruncated=${parsed.jsonTruncated}); requesting one correction (remainingBudgetMs=${remainingBudget})`,
        )
        const correctionResult = await callGemini({
          apiKey,
          primaryModel,
          fallbackModel,
          systemInstruction,
          contents: appendCorrection(baseContents, correctionInstruction),
          maxOutputTokens,
          maxTotalMs: Math.min(correctionBudgetMs, remainingBudget),
        })
        if (correctionResult.ok) {
          const corrected = parseAssistantContent(
            correctionResult.content,
            correctionResult.finishReason,
            contexts,
          )
          logParsedActions("correction", corrected, correctionResult.finishReason, correctionResult.model)
          if (corrected.actions.length > 0) {
            parsed = corrected
          } else if (!parsed.reply.trim()) {
            parsed = corrected
          }
        } else {
          console.warn(`[chat] correction request failed kind=${correctionResult.kind} attempts=${correctionResult.attempts}`)
        }
      }
    }

    let reply = parsed.reply.trim()
    if (parsed.actions.length === 0 && looksLikeActionPromise(reply)) {
      reply = actionFallbackMessage
    }
    if (!reply) {
      reply =
        parsed.actions.length > 0
          ? "Perubahan sudah disiapkan. Tinjau usulannya lalu terapkan."
          : "Maaf, saya belum bisa menyusun jawaban. Coba ulangi pertanyaannya."
    }

    console.info(
      `[chat] actions final raw=${parsed.diagnostics.returned} valid=${parsed.diagnostics.valid} rejected=${parsed.diagnostics.rejected} reasons=${formatCounts(parsed.diagnostics.reasons)} warnings=${formatCounts(parsed.diagnostics.warnings)} finishReason=${finishReason ?? "-"} jsonTruncated=${parsed.jsonTruncated} correction=${correctionUsed} totalDurationMs=${Date.now() - requestStartedAt}`,
    )

    return Response.json({ reply, actions: parsed.actions }, { headers: noStore })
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
