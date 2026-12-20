import { getAuthenticatedUserId, getUserCollection } from "@/lib/user-data-api"
import { buildOfferNote, normalizeSources } from "@/lib/chat-lookup"

export const runtime = "nodejs"

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function isSameOrigin(request: Request) {
  const origin = request.headers.get("origin")
  return !origin || origin === new URL(request.url).origin
}

export async function POST(request: Request) {
  const userId = await getAuthenticatedUserId()
  if (!userId) return Response.json({ error: "Silakan login kembali." }, { status: 401 })
  if (!isSameOrigin(request)) return Response.json({ error: "Permintaan tidak valid." }, { status: 403 })

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return Response.json({ error: "Jawaban tidak valid." }, { status: 400 })
  }
  const messageId = isRecord(body) && typeof body.messageId === "string" ? body.messageId : ""
  if (!messageId || messageId.length > 1500 || messageId.includes("/")) {
    return Response.json({ error: "Jawaban tidak valid." }, { status: 400 })
  }

  try {
    const snapshot = await getUserCollection(userId, "chatMessages").orderBy("createdAt", "asc").get()
    const documents = snapshot.docs
    const index = documents.findIndex((document) => document.id === messageId)
    if (index < 0) return Response.json({ error: "Pesan tidak ditemukan." }, { status: 404 })
    const current = documents[index].data()
    if (current.role !== "assistant" || typeof current.text !== "string" || !current.text.trim()) {
      return Response.json({ error: "Pesan ini tidak dapat disimpan sebagai catatan." }, { status: 400 })
    }
    let topic = "Jawaban Asisten AI"
    for (let cursor = index - 1; cursor >= 0; cursor -= 1) {
      const previous = documents[cursor].data()
      if (previous.role === "user" && typeof previous.text === "string" && previous.text.trim()) {
        topic = previous.text
        break
      }
    }
    const sources = normalizeSources(current.sources)
    const offerNote = buildOfferNote({ reply: current.text, sources, topic, fallbackQuestion: topic })
    return Response.json({ offerNote }, { headers: { "Cache-Control": "private, no-store" } })
  } catch (error) {
    console.error("Failed to prepare a chat answer note.", error)
    return Response.json({ error: "Jawaban belum bisa disiapkan untuk Catatan. Silakan coba lagi." }, { status: 503 })
  }
}
