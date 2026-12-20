import {
  getAuthenticatedUserId,
  getUserCollection,
  isAllowedCollection,
  validateDocumentData,
} from "@/lib/user-data-api"
import { isSameOriginMutation, logSafeServerError, readJsonBody } from "@/lib/api-utils"
import { createUserProject, projectMutationError } from "@/lib/project-mutations"

export const runtime = "nodejs"

const MAX_COLLECTION_ITEMS = 500
const MAX_MUTATION_BODY_BYTES = 110 * 1024

type RouteContext = { params: Promise<{ collection: string }> }

async function getCollectionName(context: RouteContext) {
  const { collection } = await context.params
  return isAllowedCollection(collection) ? collection : null
}

export async function GET(_request: Request, context: RouteContext) {
  const userId = await getAuthenticatedUserId()
  if (!userId) return Response.json({ error: "Silakan login kembali." }, { status: 401 })

  const collectionName = await getCollectionName(context)
  if (!collectionName) return Response.json({ error: "Data tidak ditemukan." }, { status: 404 })

  try {
    const snapshot = await getUserCollection(userId, collectionName).limit(MAX_COLLECTION_ITEMS).get()
    const items = snapshot.docs.map((document) => ({ id: document.id, ...document.data() }))
    const headers = new Headers({ "Cache-Control": "private, no-store" })
    if (snapshot.size === MAX_COLLECTION_ITEMS) headers.set("X-Collection-Limit-Reached", "true")
    return Response.json(items, { headers })
  } catch (error) {
    logSafeServerError("Failed to load user collection from Firestore.", error)
    return Response.json({ error: "Data belum bisa dimuat. Silakan coba lagi nanti." }, { status: 503 })
  }
}

export async function POST(request: Request, context: RouteContext) {
  const userId = await getAuthenticatedUserId()
  if (!userId) return Response.json({ error: "Silakan login kembali." }, { status: 401 })
  if (!isSameOriginMutation(request)) return Response.json({ error: "Permintaan tidak valid." }, { status: 403 })

  const collectionName = await getCollectionName(context)
  if (!collectionName) return Response.json({ error: "Data tidak ditemukan." }, { status: 404 })

  const parsed = await readJsonBody(request, MAX_MUTATION_BODY_BYTES)
  if (!parsed.ok) {
    return Response.json(
      { error: parsed.reason === "too_large" ? "Data yang dikirim terlalu besar." : "Data yang dikirim tidak valid." },
      { status: parsed.reason === "too_large" ? 413 : 400 },
    )
  }

  const data =
    typeof parsed.value === "object" && parsed.value !== null && !Array.isArray(parsed.value)
      ? { ...parsed.value, __collection: collectionName }
      : parsed.value
  if (!validateDocumentData(data, true)) {
    return Response.json({ error: "Data yang dikirim tidak valid." }, { status: 400 })
  }
  if (
    collectionName === "chatMessages" &&
    (data.role !== "user" || Object.keys(data).some((key) => !["role", "text", "createdAt"].includes(key)))
  ) {
    return Response.json({ error: "Pesan asisten hanya dapat disimpan dari respons server." }, { status: 403 })
  }

  try {
    const document = await getUserCollection(userId, collectionName).add(data)
    return Response.json({ id: document.id }, { status: 201, headers: { "Cache-Control": "private, no-store" } })
  } catch (error) {
    logSafeServerError("Failed to save user document to Firestore.", error)
    return Response.json({ error: "Data gagal disimpan. Silakan coba lagi nanti." }, { status: 503 })
  }
}
