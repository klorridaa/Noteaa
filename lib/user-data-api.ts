import "server-only"
import { auth } from "@clerk/nextjs/server"
import { getAdminFirestore } from "@/lib/firebase-admin"

const allowedFields: Record<string, ReadonlySet<string>> = {
  tasks: new Set(["title", "project", "priority", "dueDate", "completed", "tags", "createdAt"]),
  projects: new Set(["name", "dueDate", "createdAt"]),
  events: new Set(["title", "date", "time", "createdAt"]),
  notes: new Set(["title", "content", "updatedAt"]),
  chatMessages: new Set(["role", "text", "createdAt", "feedback", "sources", "noteSaved", "actionsApplied"]),
  settings: new Set(["pushNotifications", "dailyLogReminder", "teamUpdates", "theme"]),
}

export function isAllowedCollection(name: string) {
  return Object.hasOwn(allowedFields, name)
}

export async function getAuthenticatedUserId() {
  const { userId } = await auth()
  return userId
}

export function validateDocumentData(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false

  const data = value as Record<string, unknown>
  const collectionName = data.__collection
  if (typeof collectionName !== "string" || !isAllowedCollection(collectionName)) return false

  delete data.__collection
  const fields = allowedFields[collectionName]
  if (
    Object.keys(data).length === 0 ||
    !Object.keys(data).every((key) => fields.has(key)) ||
    new TextEncoder().encode(JSON.stringify(data)).length > 100_000
  ) {
    return false
  }

  if (collectionName === "chatMessages") {
    if (
      ("role" in data && data.role !== "user" && data.role !== "assistant") ||
      ("text" in data && (typeof data.text !== "string" || !data.text.trim() || data.text.length > 10_000)) ||
      ("createdAt" in data &&
        (typeof data.createdAt !== "number" || !Number.isSafeInteger(data.createdAt) || data.createdAt < 0))
    ) {
      return false
    }
    if ("feedback" in data && data.feedback !== null && data.feedback !== "up" && data.feedback !== "down") {
      return false
    }
    if ("noteSaved" in data && typeof data.noteSaved !== "boolean") return false
    if ("actionsApplied" in data && typeof data.actionsApplied !== "boolean") return false
    if ("sources" in data) {
      if (!Array.isArray(data.sources) || data.sources.length > 5) return false
      for (const source of data.sources) {
        if (typeof source !== "object" || source === null || Array.isArray(source)) return false
        const item = source as Record<string, unknown>
        if (
          typeof item.title !== "string" ||
          !item.title.trim() ||
          item.title.length > 120 ||
          typeof item.url !== "string" ||
          !item.url.trim() ||
          item.url.length > 900
        ) {
          return false
        }
        try {
          const url = new URL(item.url)
          if (url.protocol !== "http:" && url.protocol !== "https:") return false
        } catch {
          return false
        }
      }
    }
  }

  return true
}

export function getUserCollection(userId: string, collectionName: string) {
  return getAdminFirestore().collection("users").doc(userId).collection(collectionName)
}
