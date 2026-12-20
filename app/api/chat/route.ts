import { getAuthenticatedUserId, getUserCollection } from "@/lib/user-data-api"
import { isSameOriginMutation, logSafeServerError, readJsonBody } from "@/lib/api-utils"
import { consumeDailyUserLimit, DAILY_CHAT_LIMIT, rateLimitResponse } from "@/lib/api-rate-limit"
import { createActionProposalTicket, createAssistantMessageTicket } from "@/lib/chat-security"
import type { ChatAction } from "@/lib/chat-actions"
import {
  callGemini,
  callGeminiText,
  DEFAULT_GEMINI_FALLBACK_MODEL,
  DEFAULT_GEMINI_MODEL,
  resolveGeminiModelName,
  type GeminiContent,
  type GeminiFailure,
  type GeminiTextFailure,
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
  buildInternalFallbackReply,
  buildInternalNotFoundReply,
  buildOfferNote,
  DANGEROUS_TOPIC_REPLY,
  EXTERNAL_SENSITIVE_DATA_REPLY,
  extractInternalSearchTopic,
  findInternalReferences,
  hasInternalEntityTopic,
  isDangerousRequest,
  isExternalSensitivePersonRequest,
  isInternalPrivacyRefusal,
  isPersonalDataRequest,
  isPrivatePersonQuery,
  isSearchPromiseReply,
  normalizeLookupQuery,
  withNoWebSearchMarker,
} from "@/lib/chat-lookup"
import {
  buildGeminiContents,
  buildSystemInstruction,
  NO_SEARCH_ANSWER_INSTRUCTION,
  SEARCH_ANSWER_INSTRUCTION,
  type EventContext,
  type NoteContext,
  type ProjectContext,
  type TaskContext,
} from "@/lib/chat-prompt"

export const runtime = "nodejs"
// Keep the two-stage flow within the Vercel function limit. Budgets:
// Stage 1 <= 21s, Stage 2 <= 25s, knowledge fallback <= 8s (total <= 54s)
// plus Firestore context loading.
export const maxDuration = 60

const maxMessageLength = 4_000
const conversationLimit = 12
const contextLimit = 30
const notesContextLimit = 12
const noteContentLimit = 4_000
const historyContentLimit = 1_500
// 20 actions (1 project + up to 12 staged tasks) need more room than 1024 tokens.
const maxOutputTokens = 2_048
const searchMaxOutputTokens = 1_024
const routeBudgetMs = 54_000
const stage1BudgetMs = 21_000
const stage2TimeoutMs = 25_000
const stage2FallbackMaxMs = 8_000
const correctionBudgetMs = 16_000
const slowResponseMessage = "Asisten sedang lambat, coba lagi."
const actionFallbackMessage =
  "Saya belum berhasil menyiapkan perubahannya, coba ulangi atau perjelas permintaannya"
const correctionInstruction =
  'Jawaban sebelumnya menjanjikan perubahan tetapi tidak menyertakan aksi yang valid. Ulangi sekarang. Balas HANYA JSON valid dengan "reply" singkat, "lookup": null, dan "actions" yang benar-benar diminta. Jika ini permintaan jadwal project, sertakan 1 create_project dan 6-12 create_task bertahap dengan nama project PERSIS sama. Jangan mengajak konfirmasi jika actions kosong.'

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
    `[chat] parse ${label} model=${model} finishReason=${finishReason ?? "-"} jsonValid=${parsed.jsonValid} jsonTruncated=${parsed.jsonTruncated} hadActionsField=${parsed.hadActionsField} lookup=${parsed.lookup ? "yes" : "no"} rawActions=${diagnostics.returned} validActions=${diagnostics.valid} rejectedActions=${diagnostics.rejected} reasons=${formatCounts(diagnostics.reasons)} warnings=${formatCounts(diagnostics.warnings)} replyChars=${parsed.reply.length}`,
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

function geminiTextFailureResponse(failure: GeminiTextFailure) {
  const noStore = { "Cache-Control": "private, no-store" }
  if (failure.kind === "timeout") {
    console.warn(`[chat] returning 504 timeout response after ${failure.durationMs}ms (model=${failure.model})`)
    return Response.json({ error: slowResponseMessage }, { status: 504, headers: noStore })
  }
  const upstreamStatus = failure.kind === "http" ? failure.httpStatus : undefined
  const error =
    upstreamStatus === 429
      ? "Batas penggunaan AI tercapai. Tunggu sebentar lalu coba lagi."
      : "Asisten AI sedang bermasalah. Coba lagi nanti."
  return Response.json({ error }, { status: upstreamStatus === 429 ? 429 : 502, headers: noStore })
}

const BLOCKED_FINISH_REASONS = new Set([
  "SAFETY",
  "RECITATION",
  "BLOCKLIST",
  "PROHIBITED_CONTENT",
  "SPII",
  "IMAGE_SAFETY",
])

function assistantResponsePayload(userId: string, reply: string, payload: Record<string, unknown>) {
  const sources = Array.isArray(payload.sources)
    ? payload.sources as { title: string; url: string }[]
    : []
  const actions = Array.isArray(payload.actions) ? payload.actions as ChatAction[] : []
  const actionTicket = actions.length ? createActionProposalTicket(userId, actions) : null
  const messageTicket = createAssistantMessageTicket(userId, reply, sources, actionTicket?.nonce)
  return {
    ...payload,
    assistantMessageTicket: messageTicket.token,
    ...(actionTicket ? { actionTicket: actionTicket.token } : {}),
  }
}

export async function POST(request: Request) {
  const requestStartedAt = Date.now()
  const userId = await getAuthenticatedUserId()
  if (!userId) return Response.json({ error: "Silakan login kembali." }, { status: 401 })
  if (!isSameOriginMutation(request)) return Response.json({ error: "Permintaan tidak valid." }, { status: 403 })

  const parsedBody = await readJsonBody(request, 16 * 1024)
  if (!parsedBody.ok) {
    return Response.json(
      { error: parsedBody.reason === "too_large" ? "Pesan terlalu besar." : "Pesan tidak valid." },
      { status: parsedBody.reason === "too_large" ? 413 : 400 },
    )
  }
  const body: unknown = parsedBody.value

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
    const rateLimit = await consumeDailyUserLimit(userId, "chat", DAILY_CHAT_LIMIT)
    if (!rateLimit.allowed) {
      return rateLimitResponse(
        rateLimit.retryAfterSeconds,
        "Batas harian Asisten AI tercapai. Coba lagi setelah tengah malam waktu Jakarta.",
      )
    }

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
    const internalReferences = findInternalReferences(trimmedMessage, { tasks, projects, events, notes })
    console.info(
      `[chat] internal references=${internalReferences.length} kinds=${internalReferences.map((reference) => reference.kind).join(",") || "-"}`,
    )

    // A schedule recap must cover overdue, today, next 7 days, and undated items.
    // Building it deterministically avoids the model only listing today's agenda.
    if (isScheduleRecapRequest(trimmedMessage)) {
      const recap = buildScheduleRecap(tasks, projects, events)
      console.info(
        `[chat] deterministic schedule recap chars=${recap.length} lookup used=false totalMs=${Date.now() - requestStartedAt} sources=0`,
      )
      return Response.json(
        assistantResponsePayload(userId, recap, {
          reply: recap,
          actions: [],
          sources: [],
          offerNote: null,
          searchEntryPoint: null,
        }),
        { headers: noStore },
      )
    }

    // Deterministic guards run before any Gemini call so dangerous topics and
    // explicit requests for other people's sensitive data from the public web
    // are refused. Name questions about the user's own workspace are allowed.
    if (isDangerousRequest(trimmedMessage)) {
      console.info(
        `[chat] lookup used=false mode=dangerous stage1Ms=0 totalMs=${Date.now() - requestStartedAt} sources=0`,
      )
      return Response.json(
        assistantResponsePayload(userId, DANGEROUS_TOPIC_REPLY, {
          reply: DANGEROUS_TOPIC_REPLY,
          actions: [],
          sources: [],
          offerNote: null,
          searchEntryPoint: null,
        }),
        { headers: noStore },
      )
    }

    if (isExternalSensitivePersonRequest(trimmedMessage)) {
      console.info(
        `[chat] lookup used=false mode=external_sensitive stage1Ms=0 totalMs=${Date.now() - requestStartedAt} sources=0`,
      )
      return Response.json(
        assistantResponsePayload(userId, EXTERNAL_SENSITIVE_DATA_REPLY, {
          reply: EXTERNAL_SENSITIVE_DATA_REPLY,
          actions: [],
          sources: [],
          offerNote: null,
          searchEntryPoint: null,
        }),
        { headers: noStore },
      )
    }

    const unmatchedPrivatePersonQuery =
      isPrivatePersonQuery(trimmedMessage) && internalReferences.length === 0

    const isFirstMessage = compactHistory.length === 0
    const systemInstruction = buildSystemInstruction(
      tasks,
      projects,
      events,
      notes,
      isFirstMessage,
      internalReferences,
    )
    const baseContents = buildGeminiContents(compactHistory, trimmedMessage)

    const stage1StartedAt = Date.now()
    const geminiResult = await callGemini({
      apiKey,
      primaryModel,
      fallbackModel,
      systemInstruction,
      contents: baseContents,
      maxOutputTokens,
      maxTotalMs: stage1BudgetMs,
    })
    if (!geminiResult.ok) {
      const stage1Ms = Date.now() - stage1StartedAt
      console.warn(
        `[chat] lookup used=false stage1Ms=${stage1Ms} totalMs=${Date.now() - requestStartedAt} sources=0 status=stage1_failed kind=${geminiResult.kind}${geminiResult.httpStatus ? ` httpStatus=${geminiResult.httpStatus}` : ""}`,
      )
      return geminiFailureResponse(geminiResult)
    }

    const { content, finishReason, promptBlockReason } = geminiResult

    if (promptBlockReason || (finishReason && BLOCKED_FINISH_REASONS.has(finishReason))) {
      const stage1Ms = Date.now() - stage1StartedAt
      console.error(
        `Gemini response was blocked (model=${geminiResult.model}, finishReason=${finishReason ?? "none"}, blockReason=${promptBlockReason ?? "none"}).`,
      )
      console.warn(
        `[chat] lookup used=false stage1Ms=${stage1Ms} totalMs=${Date.now() - requestStartedAt} sources=0 status=stage1_blocked`,
      )
      return Response.json(
        { error: "Permintaan diblokir oleh filter keamanan AI. Coba ubah kalimatmu lalu kirim lagi." },
        { status: 502, headers: noStore },
      )
    }

    if (!content) {
      const stage1Ms = Date.now() - stage1StartedAt
      console.error(
        `Gemini returned an empty response (model=${geminiResult.model}, finishReason=${finishReason ?? "unknown"}, promptTokens=${geminiResult.usage.promptTokens}, outputTokens=${geminiResult.usage.outputTokens}, thoughtTokens=${geminiResult.usage.thoughtTokens}).`,
      )
      console.warn(
        `[chat] lookup used=false stage1Ms=${stage1Ms} totalMs=${Date.now() - requestStartedAt} sources=0 status=stage1_empty`,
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
      !parsed.lookup &&
      parsed.actions.length === 0 &&
      (looksLikeActionPromise(parsed.reply) || parsed.jsonTruncated)
    if (shouldCorrect) {
      const remainingBudget = routeBudgetMs - (Date.now() - requestStartedAt)
      if (remainingBudget > 8_000) {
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

    const stage1Ms = Date.now() - stage1StartedAt
    const baseReply = parsed.reply.trim()
    const hasActionIntent = parsed.actions.length > 0 || looksLikeActionPromise(baseReply)

    let lookupQuery = normalizeLookupQuery(parsed.lookup)
    const lookupSuppressedForInternal =
      Boolean(lookupQuery) &&
      (hasActionIntent ||
        isPersonalDataRequest(trimmedMessage) ||
        internalReferences.length > 0 ||
        isPrivatePersonQuery(trimmedMessage))
    if (lookupQuery && lookupSuppressedForInternal) {
      lookupQuery = null
    }

    if (lookupQuery) {
      const stage2StartedAt = Date.now()
      const stage2Timeout = Math.max(
        2_000,
        Math.min(stage2TimeoutMs, routeBudgetMs - (Date.now() - requestStartedAt)),
      )
      const stage2 = await callGeminiText({
        apiKey,
        model: primaryModel,
        systemInstruction: SEARCH_ANSWER_INSTRUCTION,
        contents: [{ role: "user", parts: [{ text: lookupQuery }] }],
        maxOutputTokens: searchMaxOutputTokens,
        timeoutMs: stage2Timeout,
        useGoogleSearch: true,
      })
      const stage2Ms = Date.now() - stage2StartedAt
      const stage2Blocked =
        stage2.ok &&
        Boolean(
          stage2.promptBlockReason ||
            (stage2.finishReason && BLOCKED_FINISH_REASONS.has(stage2.finishReason)),
        )

      if (stage2.ok && !stage2Blocked && stage2.content.trim()) {
        const groundedReply = stage2.content.trim()
        const sources = stage2.grounding.sources
        const offerNote = buildOfferNote({
          reply: groundedReply,
          sources,
          topic: lookupQuery,
          fallbackQuestion: trimmedMessage,
        })
        console.info(
          `[chat] lookup used=true stage1Ms=${stage1Ms} stage2Ms=${stage2Ms} totalMs=${Date.now() - requestStartedAt} sources=${sources.length} stage2Status=ok fallback=false offerNote=yes`,
        )
        return Response.json(
          assistantResponsePayload(userId, groundedReply, {
            reply: groundedReply,
            actions: [],
            sources,
            offerNote,
            searchEntryPoint: stage2.grounding.searchEntryPoint,
          }),
          { headers: noStore },
        )
      }

      const stage2ErrorStatus = !stage2.ok
        ? stage2.kind === "http"
          ? `http_${stage2.httpStatus ?? "error"}`
          : stage2.kind
        : stage2Blocked
          ? "blocked"
          : "empty"
      console.warn(
        `[chat] lookup stage2 failed status=${stage2ErrorStatus} stage2Ms=${stage2Ms} model=${stage2.model}`,
      )

      const knowledgeModel = fallbackModel && fallbackModel !== primaryModel ? fallbackModel : primaryModel
      const remainingBudget = routeBudgetMs - (Date.now() - requestStartedAt)
      const fallbackTimeoutMs = Math.max(2_000, Math.min(stage2FallbackMaxMs, remainingBudget))
      const fallbackStartedAt = Date.now()
      const knowledge = await callGeminiText({
        apiKey,
        model: knowledgeModel,
        systemInstruction: NO_SEARCH_ANSWER_INSTRUCTION,
        contents: [{ role: "user", parts: [{ text: lookupQuery }] }],
        maxOutputTokens: searchMaxOutputTokens,
        timeoutMs: fallbackTimeoutMs,
        useGoogleSearch: false,
      })
      const fallbackMs = Date.now() - fallbackStartedAt
      const knowledgeBlocked =
        knowledge.ok &&
        Boolean(
          knowledge.promptBlockReason ||
            (knowledge.finishReason && BLOCKED_FINISH_REASONS.has(knowledge.finishReason)),
        )

      if (!knowledge.ok || knowledgeBlocked || !knowledge.content.trim()) {
        const fallbackStatus = !knowledge.ok
          ? knowledge.kind === "http"
            ? `http_${knowledge.httpStatus ?? "error"}`
            : knowledge.kind
          : knowledgeBlocked
            ? "blocked"
            : "empty"
        console.error(
          `[chat] lookup used=true stage1Ms=${stage1Ms} stage2Ms=${stage2Ms} fallbackMs=${fallbackMs} totalMs=${Date.now() - requestStartedAt} sources=0 stage2Status=${stage2ErrorStatus} fallbackStatus=${fallbackStatus} fallback=true`,
        )
        return knowledge.ok
          ? Response.json(
              { error: "Asisten AI sedang bermasalah. Coba lagi nanti." },
              { status: 502, headers: noStore },
            )
          : geminiTextFailureResponse(knowledge)
      }

      const fallbackReply = withNoWebSearchMarker(knowledge.content)
      const offerNote = buildOfferNote({
        reply: fallbackReply,
        sources: [],
        topic: lookupQuery,
        fallbackQuestion: trimmedMessage,
      })
      console.info(
        `[chat] lookup used=true stage1Ms=${stage1Ms} stage2Ms=${stage2Ms} fallbackMs=${fallbackMs} totalMs=${Date.now() - requestStartedAt} sources=0 stage2Status=${stage2ErrorStatus} fallbackStatus=ok fallback=true offerNote=yes`,
      )
      return Response.json(
        assistantResponsePayload(userId, fallbackReply, {
          reply: fallbackReply,
          actions: [],
          sources: [],
          offerNote,
          searchEntryPoint: null,
        }),
        { headers: noStore },
      )
    }

    let reply = baseReply
    const entityLookupIntent =
      internalReferences.length > 0 ||
      unmatchedPrivatePersonQuery ||
      ((isPersonalDataRequest(trimmedMessage) || isPrivatePersonQuery(trimmedMessage)) &&
        hasInternalEntityTopic(trimmedMessage))
    const shouldReplaceInternalReply =
      entityLookupIntent &&
      (!reply.trim() ||
        isInternalPrivacyRefusal(reply) ||
        (internalReferences.length > 0 && isSearchPromiseReply(reply)) ||
        (lookupSuppressedForInternal && isSearchPromiseReply(reply)))
    if (shouldReplaceInternalReply) {
      reply =
        internalReferences.length > 0
          ? buildInternalFallbackReply(internalReferences)
          : buildInternalNotFoundReply(extractInternalSearchTopic(trimmedMessage))
      console.info(
        `[chat] replaced privacy refusal mode=${internalReferences.length > 0 ? "internal_fallback" : "internal_not_found"}`,
      )
    }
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
    console.info(
      `[chat] lookup used=false mode=${parsed.actions.length > 0 ? "actions" : "direct"} stage1Ms=${stage1Ms} totalMs=${Date.now() - requestStartedAt} sources=0`,
    )

    return Response.json(
      assistantResponsePayload(userId, reply, {
        reply,
        actions: parsed.actions,
        sources: [],
        offerNote: null,
        searchEntryPoint: null,
      }),
      { headers: noStore },
    )
  } catch (error) {
    if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
      console.error(`Request timed out after ${Date.now() - requestStartedAt}ms.`)
      return Response.json(
        { error: slowResponseMessage },
        { status: 504, headers: { "Cache-Control": "private, no-store" } },
      )
    }
    logSafeServerError(`[chat] failed after ${Date.now() - requestStartedAt}ms`, error)
    return Response.json(
      { error: "Asisten AI sedang bermasalah. Coba lagi nanti." },
      { status: 502, headers: { "Cache-Control": "private, no-store" } },
    )
  }
}
