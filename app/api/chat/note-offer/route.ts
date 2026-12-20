import { getAuthenticatedUserId, getUserCollection } from "@/lib/user-data-api"
import { isSafeDocumentId, isSameOriginMutation, logSafeServerError, readJsonBody } from "@/lib/api-utils"
import { buildOfferNote, normalizeSources } from "@/lib/chat-lookup"

export const runtime = "nodejs"

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

export async function POST(request: Request) {
  const userId = await getAuthenticatedUserId()
  if (!userId) return Response.json({ error: "Silakan login kembali." }, { status: 401 })
  if (!isSameOriginMutation(request)) return Response.json({ error: "Permintaan tidak valid." }, { status: 403 })

  const parsed = await readJsonBody(request, 4 * 1024)
  if (!parsed.ok) {
    return Response.json({ error: "Jawaban tidak valid." }, { status: parsed.reason === "too_large" ? 413 : 400 })
  }
  const body: unknown = parsed.value
  const messageId = isRecord(body) && isSafeDocumentId(body.messageId) ? body.messageId : ""
  if (!messageId) return Response.json({ error: "Jawaban tidak valid." }, { status: 400 })

  try {
    const collection = getUserCollection(userId, "chatMessages")
    const currentSnapshot = await collection.doc(messageId).get()
    if (!currentSnapshot.exists) return Response.json({ error: "Pesan tidak ditemukan." }, { status: 404 })
    const current = currentSnapshot.data() ?? {}
    if (current.role !== "assistant" || typeof current.text !== "string" || !current.text.trim()) {
      return Response.json({ error: "Pesan ini tidak dapat disimpan sebagai catatan." }, { status: 400 })
    }
    let topic = "Jawaban Asisten AI"
    if (typeof current.createdAt === "number") {
      const previousMessages = await collection
        .where("createdAt", "<=", current.createdAt)
        .orderBy("createdAt", "desc")
        .limit(20)
        .get()
      const previousUser = previousMessages.docs
        .filter((document) => document.id !== messageId)
        .map((document) => document.data())
        .find((message) => message.role === "user" && typeof message.text === "string" && message.text.trim())
      if (previousUser && typeof previousUser.text === "string") topic = previousUser.text
    }
    const sources = normalizeSources(current.sources)
    const offerNote = buildOfferNote({ reply: current.text, sources, topic, fallbackQuestion: topic })
    return Response.json({ offerNote }, { headers: { "Cache-Control": "private, no-store" } })
  } catch (error) {
    logSafeServerError("Failed to prepare a chat answer note.", error)
    return Response.json({ error: "Jawaban belum bisa disiapkan untuk Catatan. Silakan coba lagi." }, { status: 503 })
  }
}
