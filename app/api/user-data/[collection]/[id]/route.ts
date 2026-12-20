import {
  getAuthenticatedUserId,
  getUserCollection,
  isAllowedCollection,
  validateDocumentData,
} from "@/lib/user-data-api"
import { isSafeDocumentId, isSameOriginMutation, logSafeServerError, readJsonBody } from "@/lib/api-utils"

export const runtime = "nodejs"

const MAX_MUTATION_BODY_BYTES = 110 * 1024

type RouteContext = { params: Promise<{ collection: string; id: string }> }

async function getRouteParams(context: RouteContext) {
  const { collection, id } = await context.params
  if (!isAllowedCollection(collection) || !isSafeDocumentId(id)) return null
  return { collection, id }
}

async function readCollectionPayload(request: Request, collection: string, requireComplete: boolean) {
  const parsed = await readJsonBody(request, MAX_MUTATION_BODY_BYTES)
  if (!parsed.ok) {
    return {
      ok: false as const,
      response: Response.json(
        { error: parsed.reason === "too_large" ? "Data yang dikirim terlalu besar." : "Data yang dikirim tidak valid." },
        { status: parsed.reason === "too_large" ? 413 : 400 },
      ),
    }
  }
  const data =
    typeof parsed.value === "object" && parsed.value !== null && !Array.isArray(parsed.value)
      ? { ...parsed.value, __collection: collection }
      : parsed.value
  if (!validateDocumentData(data, requireComplete)) {
    return { ok: false as const, response: Response.json({ error: "Data yang dikirim tidak valid." }, { status: 400 }) }
  }
  return { ok: true as const, data: data as Record<string, unknown> }
}

export async function PATCH(request: Request, context: RouteContext) {
  const userId = await getAuthenticatedUserId()
  if (!userId) return Response.json({ error: "Silakan login kembali." }, { status: 401 })
  if (!isSameOriginMutation(request)) return Response.json({ error: "Permintaan tidak valid." }, { status: 403 })

  const params = await getRouteParams(context)
  if (!params) return Response.json({ error: "Data tidak ditemukan." }, { status: 404 })
  const payload = await readCollectionPayload(request, params.collection, false)
  if (!payload.ok) return payload.response
  if (params.collection === "chatMessages" && Object.keys(payload.data).some((key) => key !== "feedback")) {
    return Response.json({ error: "Pesan chat hanya dapat diperbarui melalui fitur yang tersedia." }, { status: 400 })
  }

  try {
    const reference = getUserCollection(userId, params.collection).doc(params.id)
    const existing = await reference.get()
    if (!existing.exists) return Response.json({ error: "Data tidak ditemukan." }, { status: 404 })
    await reference.update(payload.data)
    return new Response(null, { status: 204, headers: { "Cache-Control": "private, no-store" } })
  } catch (error) {
    logSafeServerError("Failed to update user document in Firestore.", error)
    return Response.json({ error: "Perubahan gagal disimpan. Silakan coba lagi nanti." }, { status: 503 })
  }
}

export async function PUT(request: Request, context: RouteContext) {
  const userId = await getAuthenticatedUserId()
  if (!userId) return Response.json({ error: "Silakan login kembali." }, { status: 401 })
  if (!isSameOriginMutation(request)) return Response.json({ error: "Permintaan tidak valid." }, { status: 403 })

  const params = await getRouteParams(context)
  if (!params) return Response.json({ error: "Data tidak ditemukan." }, { status: 404 })
  const payload = await readCollectionPayload(request, params.collection, true)
  if (!payload.ok) return payload.response
  if (params.collection === "chatMessages") {
    return Response.json({ error: "Pesan chat tidak dapat diganti melalui metode ini." }, { status: 405 })
  }

  try {
    await getUserCollection(userId, params.collection).doc(params.id).set(payload.data)
    return new Response(null, { status: 204, headers: { "Cache-Control": "private, no-store" } })
  } catch (error) {
    logSafeServerError("Failed to save user document in Firestore.", error)
    return Response.json({ error: "Data gagal disimpan. Silakan coba lagi nanti." }, { status: 503 })
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  const userId = await getAuthenticatedUserId()
  if (!userId) return Response.json({ error: "Silakan login kembali." }, { status: 401 })
  if (!isSameOriginMutation(request)) return Response.json({ error: "Permintaan tidak valid." }, { status: 403 })

  const params = await getRouteParams(context)
  if (!params) return Response.json({ error: "Data tidak ditemukan." }, { status: 404 })
  if (params.collection === "chatMessages") {
    return Response.json({ error: "Gunakan fitur edit chat untuk menghapus pesan terkait." }, { status: 405 })
  }

  try {
    const reference = getUserCollection(userId, params.collection).doc(params.id)
    const existing = await reference.get()
    if (!existing.exists) return Response.json({ error: "Data tidak ditemukan." }, { status: 404 })
    await reference.delete()
    return new Response(null, { status: 204, headers: { "Cache-Control": "private, no-store" } })
  } catch (error) {
    logSafeServerError("Failed to delete user document from Firestore.", error)
    return Response.json({ error: "Data gagal dihapus. Silakan coba lagi nanti." }, { status: 503 })
  }
}
