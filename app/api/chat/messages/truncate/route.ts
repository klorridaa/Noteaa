import { getAdminFirestore } from "@/lib/firebase-admin"
import { getAuthenticatedUserId, getUserCollection } from "@/lib/user-data-api"

export const runtime = "nodejs"

const MAX_MESSAGE_IDS = 200

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function isSameOrigin(request: Request) {
  const origin = request.headers.get("origin")
  return !origin || origin === new URL(request.url).origin
}

function parseMessageIds(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_MESSAGE_IDS) return null
  const ids: string[] = []
  const seen = new Set<string>()
  for (const id of value) {
    if (typeof id !== "string" || !id.trim() || id.length > 1500 || id.includes("/") || seen.has(id)) {
      return null
    }
    seen.add(id)
    ids.push(id)
  }
  return ids
}

export async function POST(request: Request) {
  const userId = await getAuthenticatedUserId()
  if (!userId) return Response.json({ error: "Silakan login kembali." }, { status: 401 })
  if (!isSameOrigin(request)) return Response.json({ error: "Permintaan tidak valid." }, { status: 403 })

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return Response.json({ error: "Pesan yang akan dihapus tidak valid." }, { status: 400 })
  }
  const ids = isRecord(body) ? parseMessageIds(body.messageIds) : null
  if (!ids) return Response.json({ error: "Pesan yang akan dihapus tidak valid." }, { status: 400 })

  try {
    const collection = getUserCollection(userId, "chatMessages")
    const references = ids.map((id) => collection.doc(id))
    const documents = await Promise.all(references.map((reference) => reference.get()))
    if (documents.some((document) => !document.exists)) {
      return Response.json({ error: "Sebagian pesan sudah tidak ditemukan. Muat ulang chat lalu coba lagi." }, { status: 404 })
    }

    const batch = getAdminFirestore().batch()
    references.forEach((reference) => batch.delete(reference))
    await batch.commit()
    return Response.json({ deleted: ids.length }, { headers: { "Cache-Control": "private, no-store" } })
  } catch (error) {
    console.error("Failed to remove edited chat messages.", error)
    return Response.json({ error: "Pesan lama gagal dihapus. Silakan coba lagi." }, { status: 503 })
  }
}
