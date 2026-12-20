import { normalizeSources, type ChatSource } from "./chat-lookup"

export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite"
export const DEFAULT_GEMINI_FALLBACK_MODEL = "gemini-3.1-flash-lite"

const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models"
const ATTEMPT_TIMEOUT_MS = 20_000
// Worst case: 20s primary + 0.6s delay + 20s retry + 20s fallback = 60.6s.
const TOTAL_BUDGET_MS = 66_000
const RETRY_DELAY_MS = 600
const DEFAULT_MAX_OUTPUT_TOKENS = 1024
const MAX_OUTPUT_TOKENS_CAP = 2048
const RETRYABLE_STATUS = new Set([429, 500, 503])

export type GeminiContent = {
  role: "user" | "model"
  parts: { text: string }[]
}

export type GeminiUsage = {
  promptTokens: number
  outputTokens: number
  thoughtTokens: number
  totalTokens: number
}

export type GeminiSuccess = {
  ok: true
  content: string
  finishReason: string | null
  promptBlockReason: string | null
  usage: GeminiUsage
  model: string
  attempts: number
  retries: number
  usedFallback: boolean
  totalDurationMs: number
}

export type GeminiFailure = {
  ok: false
  kind: "timeout" | "http" | "network" | "parse"
  httpStatus?: number
  apiStatus?: string
  apiReason?: string
  detail?: string
  model: string
  attempts: number
  retries: number
  usedFallback: boolean
  totalDurationMs: number
}

export type GeminiResult = GeminiSuccess | GeminiFailure

type AttemptOutcome = {
  kind: "success" | "timeout" | "http" | "network" | "parse"
  durationMs: number
  status?: number
  apiStatus?: string
  apiReason?: string
  detail?: string
  errorName?: string
  content?: string
  finishReason?: string | null
  promptBlockReason?: string | null
  usage?: GeminiUsage
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function sleep(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms))
}

function sanitizeForLog(value: string, maxLength = 180) {
  return value
    .replace(/\bAIza[0-9A-Za-z_-]{8,}\b/g, "[redacted]")
    .replace(/\bAQ\.[A-Za-z0-9_-]{8,}\b/g, "[redacted]")
    .replace(/\bsk_(?:test|live)_[A-Za-z0-9_-]{8,}\b/g, "[redacted]")
    .replace(/((?:api[_-]?key|authorization|x-goog-api-key)\s*[:=]\s*)[^\s,;]+/gi, "$1[redacted]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength)
}

export function resolveGeminiModelName(value: string | undefined, fallback: string) {
  const model = (value || fallback).trim().replace(/^models\//, "")
  return model || fallback
}

/**
 * Lowest supported thinking level for the selected model, verified against the
 * official Gemini model and thinking documentation on ai.google.dev.
 * Unknown/older models omit thinkingConfig to avoid invalid-argument errors.
 */
export function thinkingLevelForModel(model: string): "MINIMAL" | "LOW" | undefined {
  const id = model.toLowerCase()
  if (!id.startsWith("gemini")) return undefined

  if (
    id.startsWith("gemini-helium") ||
    id.startsWith("gemini-3.6-flash") ||
    id.startsWith("gemini-3.5-flash-lite") ||
    id.startsWith("gemini-3.1-flash-lite") ||
    id.startsWith("gemini-3-flash-preview") ||
    id.startsWith("gemini-nano-banana-3") ||
    id.startsWith("gemini-nano-banana-2.1")
  ) {
    return "MINIMAL"
  }

  if (
    id.startsWith("gemini-3.8-flash") ||
    id.startsWith("gemini-flash-latest") ||
    id.startsWith("gemini-4-carbon") ||
    id.startsWith("gemini-4-neon") ||
    id.startsWith("gemini-4-hydrogen") ||
    id.startsWith("gemini-3.1-pro") ||
    id.startsWith("gemini-3")
  ) {
    return "LOW"
  }

  return undefined
}

function readUsage(parsed: unknown): GeminiUsage {
  const usageSource = isRecord(parsed) && isRecord(parsed.usageMetadata) ? parsed.usageMetadata : {}
  const promptTokens = typeof usageSource.promptTokenCount === "number" ? usageSource.promptTokenCount : 0
  const outputTokens = typeof usageSource.candidatesTokenCount === "number" ? usageSource.candidatesTokenCount : 0
  const thoughtTokens =
    typeof usageSource.thoughtsTokenCount === "number"
      ? usageSource.thoughtsTokenCount
      : typeof usageSource.thoughtTokenCount === "number"
        ? usageSource.thoughtTokenCount
        : 0
  const totalTokens =
    typeof usageSource.totalTokenCount === "number"
      ? usageSource.totalTokenCount
      : promptTokens + outputTokens + thoughtTokens
  return { promptTokens, outputTokens, thoughtTokens, totalTokens }
}

async function runGeminiAttempt(params: {
  apiKey: string
  model: string
  phase: "primary" | "fallback"
  attemptNumber: number
  retriesBefore: number
  timeoutMs: number
  systemInstruction: string
  contents: GeminiContent[]
  maxOutputTokens: number
}): Promise<AttemptOutcome> {
  const {
    apiKey,
    model,
    phase,
    attemptNumber,
    retriesBefore,
    timeoutMs,
    systemInstruction,
    contents,
    maxOutputTokens,
  } = params

  const startedAt = Date.now()
  const controller = new AbortController()
  let timedOut = false
  const timeoutId = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeoutMs)

  const generationConfig: Record<string, unknown> = {
    responseMimeType: "application/json",
    temperature: 0.3,
    maxOutputTokens,
  }
  const thinkingLevel = thinkingLevelForModel(model)
  if (thinkingLevel) {
    generationConfig.thinkingConfig = { thinkingLevel }
  }

  try {
    const response = await fetch(`${GEMINI_API_BASE}/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemInstruction }] },
        contents,
        generationConfig,
      }),
      signal: controller.signal,
      cache: "no-store",
    })
    const rawBody = await response.text()
    const durationMs = Date.now() - startedAt

    if (!response.ok) {
      let apiStatus = ""
      let apiReason = ""
      let detail = ""
      try {
        const parsed: unknown = rawBody ? JSON.parse(rawBody) : null
        if (isRecord(parsed) && isRecord(parsed.error)) {
          if (typeof parsed.error.status === "string") apiStatus = parsed.error.status
          if (typeof parsed.error.message === "string") detail = parsed.error.message.slice(0, 300)
          if (Array.isArray(parsed.error.details)) {
            const withReason = parsed.error.details.find(
              (item): item is { reason: string } => isRecord(item) && typeof item.reason === "string",
            )
            apiReason = withReason?.reason ?? ""
          }
        }
      } catch {
        // Ignore malformed error payloads; status code is still useful.
      }
      console.warn(
        `[chat] gemini attempt phase=${phase} model=${model} attempt=${attemptNumber} timeoutMs=${timeoutMs} status=${response.status} apiStatus=${apiStatus || "-"} apiReason=${apiReason || "-"} durationMs=${durationMs} retry=${retriesBefore} detail=${sanitizeForLog(detail || response.statusText || "-")}`,
      )
      return { kind: "http", status: response.status, apiStatus, apiReason, detail, durationMs }
    }

    let parsed: unknown
    try {
      parsed = rawBody ? JSON.parse(rawBody) : null
    } catch {
      console.error(
        `[chat] gemini attempt phase=${phase} model=${model} attempt=${attemptNumber} timeoutMs=${timeoutMs} status=${response.status} durationMs=${durationMs} error=invalid_json retry=${retriesBefore}`,
      )
      return { kind: "parse", status: response.status, durationMs, detail: "Respons Gemini bukan JSON valid." }
    }

    const firstCandidate =
      isRecord(parsed) && Array.isArray(parsed.candidates) && isRecord(parsed.candidates[0])
        ? parsed.candidates[0]
        : null
    const finishReason =
      firstCandidate && typeof firstCandidate.finishReason === "string" ? firstCandidate.finishReason : null
    const promptBlockReason =
      isRecord(parsed) &&
      isRecord(parsed.promptFeedback) &&
      typeof parsed.promptFeedback.blockReason === "string" &&
      parsed.promptFeedback.blockReason !== "BLOCK_REASON_UNSPECIFIED"
        ? parsed.promptFeedback.blockReason
        : null
    let content = ""
    if (firstCandidate && isRecord(firstCandidate.content) && Array.isArray(firstCandidate.content.parts)) {
      content = firstCandidate.content.parts
        .filter(
          (part): part is { text: string } =>
            isRecord(part) && typeof part.text === "string" && part.thought !== true,
        )
        .map((part) => part.text)
        .join("")
        .trim()
    }
    const usage = readUsage(parsed)
    console.info(
      `[chat] gemini attempt phase=${phase} model=${model} attempt=${attemptNumber} timeoutMs=${timeoutMs} status=${response.status} durationMs=${durationMs} finishReason=${finishReason ?? "-"} blockReason=${promptBlockReason ?? "-"} promptTokens=${usage.promptTokens} outputTokens=${usage.outputTokens} thoughtTokens=${usage.thoughtTokens} totalTokens=${usage.totalTokens} retry=${retriesBefore}`,
    )
    return {
      kind: "success",
      status: response.status,
      content,
      finishReason,
      promptBlockReason,
      usage,
      durationMs,
    }
  } catch (error) {
    const durationMs = Date.now() - startedAt
    const errorName = error instanceof Error ? error.name : "UnknownError"
    if (timedOut || controller.signal.aborted || errorName === "AbortError" || errorName === "TimeoutError") {
      console.warn(
        `[chat] gemini attempt phase=${phase} model=${model} attempt=${attemptNumber} timeoutMs=${timeoutMs} status=timeout error=${errorName} durationMs=${durationMs} retry=${retriesBefore}`,
      )
      return { kind: "timeout", durationMs, errorName }
    }
    console.warn(
      `[chat] gemini attempt phase=${phase} model=${model} attempt=${attemptNumber} timeoutMs=${timeoutMs} status=error error=${errorName} durationMs=${durationMs} retry=${retriesBefore} detail=${sanitizeForLog(error instanceof Error ? error.message : "unknown")}`,
    )
    return { kind: "network", durationMs, errorName }
  } finally {
    clearTimeout(timeoutId)
  }
}

function logGeminiResult(result: GeminiResult) {
  if (result.ok) {
    console.info(
      `[chat] gemini completed model=${result.model} attempts=${result.attempts} retries=${result.retries} fallback=${result.usedFallback} totalDurationMs=${result.totalDurationMs} finishReason=${result.finishReason ?? "-"} promptTokens=${result.usage.promptTokens} outputTokens=${result.usage.outputTokens} thoughtTokens=${result.usage.thoughtTokens} totalTokens=${result.usage.totalTokens}`,
    )
  } else {
    console.error(
      `[chat] gemini failed kind=${result.kind}${result.httpStatus ? ` status=${result.httpStatus}` : ""} model=${result.model} attempts=${result.attempts} retries=${result.retries} fallback=${result.usedFallback} totalDurationMs=${result.totalDurationMs}`,
    )
  }
}

export async function callGemini(options: {
  apiKey: string
  primaryModel: string
  fallbackModel?: string
  systemInstruction: string
  contents: GeminiContent[]
  maxOutputTokens?: number
  /** Optional shorter budget so a correction retry still fits the route limit. */
  maxTotalMs?: number
}): Promise<GeminiResult> {
  const startedAt = Date.now()
  const budgetMs = Math.max(
    5_000,
    Math.min(options.maxTotalMs ?? TOTAL_BUDGET_MS, TOTAL_BUDGET_MS),
  )
  const deadline = startedAt + budgetMs
  const maxOutputTokens = Math.max(
    128,
    Math.min(options.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS, MAX_OUTPUT_TOKENS_CAP),
  )
  const primaryModel = resolveGeminiModelName(options.primaryModel, DEFAULT_GEMINI_MODEL)
  const fallbackModel = options.fallbackModel
    ? resolveGeminiModelName(options.fallbackModel, DEFAULT_GEMINI_FALLBACK_MODEL)
    : ""
  let attempts = 0
  let retries = 0

  let lastPrimary: AttemptOutcome | null = null
  for (let attemptIndex = 0; attemptIndex < 2; attemptIndex += 1) {
    const remaining = deadline - Date.now()
    if (remaining < 1000) break
    if (attemptIndex === 1) retries += 1

    const outcome = await runGeminiAttempt({
      apiKey: options.apiKey,
      model: primaryModel,
      phase: "primary",
      attemptNumber: attemptIndex + 1,
      retriesBefore: attemptIndex,
      timeoutMs: Math.min(ATTEMPT_TIMEOUT_MS, remaining),
      systemInstruction: options.systemInstruction,
      contents: options.contents,
      maxOutputTokens,
    })
    attempts += 1
    lastPrimary = outcome

    if (outcome.kind === "success") {
      const result: GeminiSuccess = {
        ok: true,
        content: outcome.content ?? "",
        finishReason: outcome.finishReason ?? null,
        promptBlockReason: outcome.promptBlockReason ?? null,
        usage: outcome.usage ?? { promptTokens: 0, outputTokens: 0, thoughtTokens: 0, totalTokens: 0 },
        model: primaryModel,
        attempts,
        retries,
        usedFallback: false,
        totalDurationMs: Date.now() - startedAt,
      }
      logGeminiResult(result)
      return result
    }

    const retryable =
      outcome.kind === "timeout" ||
      (outcome.kind === "http" && typeof outcome.status === "number" && RETRYABLE_STATUS.has(outcome.status))
    if (attemptIndex === 0 && retryable) {
      const remainingAfter = deadline - Date.now()
      if (remainingAfter > 1200) {
        await sleep(Math.min(RETRY_DELAY_MS, remainingAfter - 1000))
        continue
      }
    }
    break
  }

  let finalOutcome: AttemptOutcome | null = lastPrimary
  let finalModel = primaryModel
  let usedFallback = false
  const shouldFallback =
    Boolean(fallbackModel) &&
    fallbackModel !== primaryModel &&
    lastPrimary !== null &&
    (lastPrimary.kind === "timeout" ||
      (lastPrimary.kind === "http" && lastPrimary.status === 503))

  if (shouldFallback && lastPrimary) {
    const remaining = deadline - Date.now()
    if (remaining > 1000) {
      console.warn(
        `[chat] gemini fallback model=${fallbackModel} previousModel=${primaryModel} failure=${lastPrimary.kind}${lastPrimary.status ? ` status=${lastPrimary.status}` : ""}`,
      )
      const outcome = await runGeminiAttempt({
        apiKey: options.apiKey,
        model: fallbackModel,
        phase: "fallback",
        attemptNumber: 1,
        retriesBefore: 0,
        timeoutMs: Math.min(ATTEMPT_TIMEOUT_MS, remaining),
        systemInstruction: options.systemInstruction,
        contents: options.contents,
        maxOutputTokens,
      })
      attempts += 1
      usedFallback = true
      if (outcome.kind === "success") {
        const result: GeminiSuccess = {
          ok: true,
          content: outcome.content ?? "",
          finishReason: outcome.finishReason ?? null,
          promptBlockReason: outcome.promptBlockReason ?? null,
          usage: outcome.usage ?? { promptTokens: 0, outputTokens: 0, thoughtTokens: 0, totalTokens: 0 },
          model: fallbackModel,
          attempts,
          retries,
          usedFallback,
          totalDurationMs: Date.now() - startedAt,
        }
        logGeminiResult(result)
        return result
      }
      finalOutcome = outcome
      finalModel = fallbackModel
    }
  }

  const failureKind: GeminiFailure["kind"] =
    finalOutcome && finalOutcome.kind !== "success" ? finalOutcome.kind : "network"
  const failure: GeminiFailure = {
    ok: false,
    kind: failureKind,
    httpStatus: finalOutcome?.status,
    apiStatus: finalOutcome?.apiStatus,
    apiReason: finalOutcome?.apiReason,
    detail: finalOutcome?.detail,
    model: finalModel,
    attempts,
    retries,
    usedFallback,
    totalDurationMs: Date.now() - startedAt,
  }
  logGeminiResult(failure)
  return failure
}

export type GeminiTextGrounding = {
  sources: ChatSource[]
  searchEntryPoint: string | null
}

export type GeminiTextSuccess = {
  ok: true
  content: string
  finishReason: string | null
  promptBlockReason: string | null
  usage: GeminiUsage
  model: string
  durationMs: number
  grounding: GeminiTextGrounding
}

export type GeminiTextFailure = {
  ok: false
  kind: "timeout" | "http" | "network" | "parse"
  httpStatus?: number
  apiStatus?: string
  apiReason?: string
  detail?: string
  model: string
  durationMs: number
}

export type GeminiTextResult = GeminiTextSuccess | GeminiTextFailure

const MAX_SEARCH_ENTRY_HTML_LENGTH = 60_000

function readTextGrounding(firstCandidate: Record<string, unknown> | null): GeminiTextGrounding {
  if (!firstCandidate || !isRecord(firstCandidate.groundingMetadata)) {
    return { sources: [], searchEntryPoint: null }
  }
  const metadata = firstCandidate.groundingMetadata
  const rawSources: unknown[] = []
  if (Array.isArray(metadata.groundingChunks)) {
    for (const chunk of metadata.groundingChunks) {
      if (!isRecord(chunk) || !isRecord(chunk.web)) continue
      rawSources.push({ title: chunk.web.title, url: chunk.web.uri })
    }
  }
  const rendered =
    isRecord(metadata.searchEntryPoint) && typeof metadata.searchEntryPoint.renderedContent === "string"
      ? metadata.searchEntryPoint.renderedContent.trim()
      : ""
  return {
    sources: normalizeSources(rawSources),
    searchEntryPoint: rendered ? rendered.slice(0, MAX_SEARCH_ENTRY_HTML_LENGTH) : null,
  }
}

/**
 * Single plain-text Gemini call (no JSON mode) used for Stage 2 with the
 * Grounding with Google Search tool or for the one-call knowledge fallback.
 * No retries here so the route can switch to the fallback within its budget.
 */
export async function callGeminiText(options: {
  apiKey: string
  model: string
  systemInstruction: string
  contents: GeminiContent[]
  maxOutputTokens?: number
  timeoutMs: number
  useGoogleSearch?: boolean
}): Promise<GeminiTextResult> {
  const model = resolveGeminiModelName(options.model, DEFAULT_GEMINI_MODEL)
  const timeoutMs = Math.max(1_000, options.timeoutMs)
  const maxOutputTokens = Math.max(
    128,
    Math.min(options.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS, MAX_OUTPUT_TOKENS_CAP),
  )
  const toolName = options.useGoogleSearch ? "google_search" : "none"
  const startedAt = Date.now()
  const controller = new AbortController()
  let timedOut = false
  const timeoutId = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeoutMs)

  const generationConfig: Record<string, unknown> = {
    temperature: 0.3,
    maxOutputTokens,
  }
  const thinkingLevel = thinkingLevelForModel(model)
  if (thinkingLevel) {
    generationConfig.thinkingConfig = { thinkingLevel }
  }
  const requestBody: Record<string, unknown> = {
    systemInstruction: { parts: [{ text: options.systemInstruction }] },
    contents: options.contents,
    generationConfig,
  }
  if (options.useGoogleSearch) {
    requestBody.tools = [{ google_search: {} }]
  }

  try {
    const response = await fetch(`${GEMINI_API_BASE}/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": options.apiKey,
      },
      body: JSON.stringify(requestBody),
      signal: controller.signal,
      cache: "no-store",
    })
    const rawBody = await response.text()
    const durationMs = Date.now() - startedAt

    if (!response.ok) {
      let apiStatus = ""
      let apiReason = ""
      let detail = ""
      try {
        const parsed: unknown = rawBody ? JSON.parse(rawBody) : null
        if (isRecord(parsed) && isRecord(parsed.error)) {
          if (typeof parsed.error.status === "string") apiStatus = parsed.error.status
          if (typeof parsed.error.message === "string") detail = parsed.error.message.slice(0, 300)
          if (Array.isArray(parsed.error.details)) {
            const withReason = parsed.error.details.find(
              (item): item is { reason: string } => isRecord(item) && typeof item.reason === "string",
            )
            apiReason = withReason?.reason ?? ""
          }
        }
      } catch {
        // Ignore malformed error payloads; status code is still useful.
      }
      console.warn(
        `[chat] gemini text model=${model} tool=${toolName} timeoutMs=${timeoutMs} status=${response.status} apiStatus=${apiStatus || "-"} apiReason=${apiReason || "-"} durationMs=${durationMs} detail=${sanitizeForLog(detail || response.statusText || "-")}`,
      )
      return { ok: false, kind: "http", httpStatus: response.status, apiStatus, apiReason, detail, model, durationMs }
    }

    let parsed: unknown
    try {
      parsed = rawBody ? JSON.parse(rawBody) : null
    } catch {
      console.warn(`[chat] gemini text model=${model} tool=${toolName} status=${response.status} durationMs=${durationMs} error=invalid_json`)
      return { ok: false, kind: "parse", httpStatus: response.status, detail: "Respons Gemini bukan JSON valid.", model, durationMs }
    }

    const firstCandidate =
      isRecord(parsed) && Array.isArray(parsed.candidates) && isRecord(parsed.candidates[0])
        ? parsed.candidates[0]
        : null
    const finishReason =
      firstCandidate && typeof firstCandidate.finishReason === "string" ? firstCandidate.finishReason : null
    const promptBlockReason =
      isRecord(parsed) &&
      isRecord(parsed.promptFeedback) &&
      typeof parsed.promptFeedback.blockReason === "string" &&
      parsed.promptFeedback.blockReason !== "BLOCK_REASON_UNSPECIFIED"
        ? parsed.promptFeedback.blockReason
        : null
    let content = ""
    if (firstCandidate && isRecord(firstCandidate.content) && Array.isArray(firstCandidate.content.parts)) {
      content = firstCandidate.content.parts
        .filter(
          (part): part is { text: string } =>
            isRecord(part) && typeof part.text === "string" && part.thought !== true,
        )
        .map((part) => part.text)
        .join("")
        .trim()
    }
    const usage = readUsage(parsed)
    const grounding = readTextGrounding(firstCandidate)
    console.info(
      `[chat] gemini text model=${model} tool=${toolName} timeoutMs=${timeoutMs} status=${response.status} durationMs=${durationMs} finishReason=${finishReason ?? "-"} blockReason=${promptBlockReason ?? "-"} promptTokens=${usage.promptTokens} outputTokens=${usage.outputTokens} thoughtTokens=${usage.thoughtTokens} totalTokens=${usage.totalTokens} sources=${grounding.sources.length}`,
    )
    return {
      ok: true,
      content,
      finishReason,
      promptBlockReason,
      usage,
      model,
      durationMs,
      grounding,
    }
  } catch (error) {
    const durationMs = Date.now() - startedAt
    const errorName = error instanceof Error ? error.name : "UnknownError"
    if (timedOut || controller.signal.aborted || errorName === "AbortError" || errorName === "TimeoutError") {
      console.warn(
        `[chat] gemini text model=${model} tool=${toolName} timeoutMs=${timeoutMs} status=timeout error=${errorName} durationMs=${durationMs}`,
      )
      return { ok: false, kind: "timeout", model, durationMs }
    }
    console.warn(
      `[chat] gemini text model=${model} tool=${toolName} timeoutMs=${timeoutMs} status=error error=${errorName} durationMs=${durationMs} detail=${sanitizeForLog(error instanceof Error ? error.message : "unknown")}`,
    )
    return { ok: false, kind: "network", model, durationMs }
  } finally {
    clearTimeout(timeoutId)
  }
}
