import { getAuthenticatedUserId, getUserCollection } from "@/lib/user-data-api"
import { isRecord, isSameOriginMutation, logSafeServerError, readJsonBody } from "@/lib/api-utils"
import { verifyAssistantMessageTicket } from "@/lib/chat-security"
import { normalizeSources } from "@/lib/chat-lookup"

export const runtime = "nodejs"

export async function POST(request: Request) {
  const userId = await getAuthenticatedUserId()
  if (!userId) return Response.json({ error: "Silakan login kembali." }, { status: 401 })
  if (!isSameOriginMutation(request)) return Response.json({ error: "Permintaan tidak valid." }, { status: 403 })

  const parsed = await readJsonBody(request, 24 * 1024)
  if (!parsed.ok) {
    return Response.json({ error: parsed.reason === "too_large" ? "Balasan terlalu besar." : "Balasan tidak valid." }, { status: parsed.reason === "too_large" ? 413 : 400 })
  }
  if (!isRecord(parsed.value)) return Response.json({ error: "Balasan tidak valid." }, { status: 400 })

  const { ticket, text } = parsed.value
  const sources = normalizeSources(parsed.value.sources)
  if (typeof text !== "string" || !text.trim() || text.length > 10_000) {
    return Response.json({ error: "Balasan tidak valid." }, { status: 400 })
  }
  const verified = verifyAssistantMessageTicket(ticket, userId, text, sources)
  if (!verified) return Response.json({ error: "Tiket balasan tidak valid atau sudah kedaluwarsa." }, { status: 403 })

  try {
    const reference = getUserCollection(userId, "chatMessages").doc(verified.nonce)
    const message = {
      role: "assistant",
      text: text.trim(),
      createdAt: verified.createdAt,
      ...(sources.length ? { sources } : {}),
      ...(verified.actionTicketNonce ? { actionTicketNonce: verified.actionTicketNonce } : {}),
    }
    await reference.create(message)
    return Response.json(
      { id: reference.id, createdAt: verified.createdAt },
      { status: 201, headers: { "Cache-Control": "private, no-store" } },
    )
  } catch (error) {
    logSafeServerError("Failed to save signed assistant response.", error)
    return Response.json({ error: "Balasan belum bisa disimpan. Coba kirim ulang pesanmu." }, { status: 503 })
  }
}
