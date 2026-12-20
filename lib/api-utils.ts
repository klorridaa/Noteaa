import "server-only"

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

export type ParsedJsonBody =
  | { ok: true; value: unknown }
  | { ok: false; reason: "too_large" | "invalid_json" }

export async function readJsonBody(request: Request, maxBytes: number): Promise<ParsedJsonBody> {
  const contentLength = request.headers.get("content-length")
  if (contentLength) {
    const parsedLength = Number(contentLength)
    if (Number.isFinite(parsedLength) && parsedLength > maxBytes) {
      return { ok: false, reason: "too_large" }
    }
  }
  if (!request.body) return { ok: false, reason: "invalid_json" }

  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let totalBytes = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      totalBytes += value.byteLength
      if (totalBytes > maxBytes) {
        await reader.cancel()
        return { ok: false, reason: "too_large" }
      }
      chunks.push(value)
    }
  } catch {
    return { ok: false, reason: "invalid_json" }
  }

  const bytes = new Uint8Array(totalBytes)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  try {
    return { ok: true, value: JSON.parse(new TextDecoder().decode(bytes)) as unknown }
  } catch {
    return { ok: false, reason: "invalid_json" }
  }
}

export function isSameOriginMutation(request: Request): boolean {
  const origin = request.headers.get("origin")
  if (origin) return origin === new URL(request.url).origin
  return request.headers.get("sec-fetch-site") === "same-origin"
}

export function isSafeDocumentId(value: unknown): value is string {
  if (typeof value !== "string" || !value || value === "." || value === ".." || value.includes("/")) return false
  if (/[\u0000-\u001f\u007f]/.test(value)) return false
  return new TextEncoder().encode(value).byteLength <= 1500
}

/** Log an error category only; SDK exception messages can contain resource paths or request details. */
export function logSafeServerError(context: string, error: unknown) {
  const errorName = error instanceof Error ? error.name : "UnknownError"
  console.error(`${context} error=${errorName}`)
}
