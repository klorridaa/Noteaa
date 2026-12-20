import "server-only"
import { auth } from "@clerk/nextjs/server"
import { getAdminFirestore } from "@/lib/firebase-admin"
import { isValidDateKey } from "@/lib/date"

const allowedFields: Record<string, ReadonlySet<string>> = {
  tasks: new Set(["title", "project", "priority", "dueDate", "completed", "tags", "createdAt"]),
  projects: new Set(["name", "dueDate", "createdAt"]),
  events: new Set(["title", "date", "time", "createdAt"]),
  notes: new Set(["title", "content", "updatedAt"]),
  chatMessages: new Set(["role", "text", "createdAt", "feedback", "sources", "noteSaved", "actionsApplied", "actionTicketNonce"]),
  settings: new Set(["pushNotifications", "dailyLogReminder", "teamUpdates", "theme"]),
}

const requiredFields: Record<string, readonly string[]> = {
  tasks: ["title", "project", "priority", "dueDate", "completed", "tags", "createdAt"],
  projects: ["name", "dueDate", "createdAt"],
  events: ["title", "date", "time", "createdAt"],
  notes: ["title", "content", "updatedAt"],
  chatMessages: ["role", "text", "createdAt"],
  settings: ["pushNotifications", "dailyLogReminder", "teamUpdates", "theme"],
}

export function isAllowedCollection(name: string) {
  return Object.hasOwn(allowedFields, name)
}

export async function getAuthenticatedUserId() {
  const { userId } = await auth()
  return userId
}

function isSafeTimestamp(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
}

function isDateOrEmpty(value: unknown) {
  return value === "" || isValidDateKey(value)
}

function isTimeOrEmpty(value: unknown) {
  return value === "" || (typeof value === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value))
}

function isStringField(data: Record<string, unknown>, key: string, maxLength: number, allowEmpty = true) {
  if (!(key in data)) return true
  const value = data[key]
  return typeof value === "string" && value.length <= maxLength && (allowEmpty || Boolean(value.trim()))
}

function isValidChatSources(value: unknown): boolean {
  if (!Array.isArray(value) || value.length > 5) return false
  return value.every((source) => {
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
      return (url.protocol === "http:" || url.protocol === "https:") && !url.username && !url.password
    } catch {
      return false
    }
  })
}

/** Strict, partial-aware validation for data accepted by user-data API routes. */
export function validateDocumentData(value: unknown, requireComplete = false): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false

  const data = value as Record<string, unknown>
  const collectionName = data.__collection
  if (typeof collectionName !== "string" || !isAllowedCollection(collectionName)) return false

  delete data.__collection
  const fields = allowedFields[collectionName]
  if (
    Object.keys(data).length === 0 ||
    !Object.keys(data).every((key) => fields.has(key)) ||
    new TextEncoder().encode(JSON.stringify(data)).byteLength > 100_000
  ) {
    return false
  }
  if (requireComplete && !requiredFields[collectionName].every((key) => key in data)) return false

  switch (collectionName) {
    case "tasks":
      return (
        isStringField(data, "title", 200, false) &&
        isStringField(data, "project", 200) &&
        (!("priority" in data) || data.priority === "High" || data.priority === "Medium" || data.priority === "Low") &&
        (! ("dueDate" in data) || isDateOrEmpty(data.dueDate)) &&
        (! ("completed" in data) || typeof data.completed === "boolean") &&
        (! ("tags" in data) ||
          (Array.isArray(data.tags) &&
            data.tags.length <= 10 &&
            data.tags.every((tag) => typeof tag === "string" && tag.trim().length > 0 && tag.length <= 40))) &&
        (! ("createdAt" in data) || isSafeTimestamp(data.createdAt))
      )
    case "projects":
      return (
        isStringField(data, "name", 200, false) &&
        (! ("dueDate" in data) || isDateOrEmpty(data.dueDate)) &&
        (! ("createdAt" in data) || isSafeTimestamp(data.createdAt))
      )
    case "events":
      return (
        isStringField(data, "title", 200, false) &&
        (! ("date" in data) || isValidDateKey(data.date)) &&
        (! ("time" in data) || isTimeOrEmpty(data.time)) &&
        (! ("createdAt" in data) || isSafeTimestamp(data.createdAt))
      )
    case "notes":
      return (
        isStringField(data, "title", 200, false) &&
        isStringField(data, "content", 10_000) &&
        (! ("updatedAt" in data) || isSafeTimestamp(data.updatedAt))
      )
    case "chatMessages":
      return (
        (! ("role" in data) || data.role === "user" || data.role === "assistant") &&
        isStringField(data, "text", 10_000, false) &&
        (! ("createdAt" in data) || isSafeTimestamp(data.createdAt)) &&
        (! ("feedback" in data) || data.feedback === null || data.feedback === "up" || data.feedback === "down") &&
        (! ("noteSaved" in data) || typeof data.noteSaved === "boolean") &&
        (! ("actionsApplied" in data) || typeof data.actionsApplied === "boolean") &&
        (! ("actionTicketNonce" in data) || (typeof data.actionTicketNonce === "string" && /^[a-f0-9]{32}$/.test(data.actionTicketNonce))) &&
        (! ("sources" in data) || isValidChatSources(data.sources))
      )
    case "settings":
      return (
        (! ("pushNotifications" in data) || typeof data.pushNotifications === "boolean") &&
        (! ("dailyLogReminder" in data) || typeof data.dailyLogReminder === "boolean") &&
        (! ("teamUpdates" in data) || typeof data.teamUpdates === "boolean") &&
        (! ("theme" in data) || data.theme === "light" || data.theme === "dark")
      )
    default:
      return false
  }
}

export function getUserCollection(userId: string, collectionName: string) {
  return getAdminFirestore().collection("users").doc(userId).collection(collectionName)
}
