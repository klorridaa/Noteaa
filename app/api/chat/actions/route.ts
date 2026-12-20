import { getAdminFirestore } from "@/lib/firebase-admin"
import { getAuthenticatedUserId, getUserCollection } from "@/lib/user-data-api"
import { isSafeDocumentId, isSameOriginMutation, logSafeServerError, readJsonBody } from "@/lib/api-utils"
import { consumeDailyUserLimit, DAILY_ACTION_LIMIT, rateLimitResponse } from "@/lib/api-rate-limit"
import { isValidDateKey } from "@/lib/date"
import { verifyActionProposalTicket } from "@/lib/chat-security"
import type { ChatAction } from "@/lib/chat-actions"
import { normalizeProjectName } from "@/lib/labels"

export const runtime = "nodejs"

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function isPriority(value: unknown): value is "High" | "Medium" | "Low" {
  return value === "High" || value === "Medium" || value === "Low"
}

function isValidId(value: unknown): value is string {
  return isSafeDocumentId(value)
}

function isDateOrEmpty(value: unknown): value is string {
  return value === "" || isValidDateKey(value)
}

function isTimeOrEmpty(value: unknown): value is string {
  return value === "" || (typeof value === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value))
}

function isValidTags(value: unknown): value is string[] {
  return Array.isArray(value) && value.length <= 10 && value.every((tag) => typeof tag === "string" && tag.trim().length > 0 && tag.length <= 40)
}

const ACTION_KEYS: Record<string, readonly string[]> = {
  create_task: ["type", "title", "project", "priority", "dueDate", "tags"],
  update_task: ["type", "taskId", "taskTitle", "updates"],
  delete_task: ["type", "taskId", "taskTitle"],
  create_project: ["type", "name", "dueDate"],
  update_project: ["type", "projectId", "projectName", "updates"],
  delete_project: ["type", "projectId", "projectName"],
  create_event: ["type", "title", "date", "time"],
  update_event: ["type", "eventId", "eventTitle", "updates"],
  delete_event: ["type", "eventId", "eventTitle"],
  create_note: ["type", "title", "content"],
  update_note: ["type", "noteId", "noteTitle", "updates"],
  delete_note: ["type", "noteId", "noteTitle"],
}

const UPDATE_KEYS: Record<string, readonly string[]> = {
  update_task: ["title", "project", "priority", "dueDate", "tags", "completed"],
  update_project: ["name", "dueDate"],
  update_event: ["title", "date", "time"],
  update_note: ["title", "content"],
}

function validateActions(value: unknown): ChatAction[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > 20) return null

  const actions: ChatAction[] = []
  for (const item of value) {
    if (!isRecord(item)) return null
    const allowedKeys = typeof item.type === "string" ? ACTION_KEYS[item.type] : undefined
    if (!allowedKeys || !Object.keys(item).every((key) => allowedKeys.includes(key))) return null
    const updateKeys = typeof item.type === "string" ? UPDATE_KEYS[item.type] : undefined
    if (
      updateKeys &&
      isRecord(item.updates) &&
      !Object.keys(item.updates).every((key) => updateKeys.includes(key))
    ) {
      return null
    }

    if (
      item.type === "create_task" &&
      typeof item.title === "string" &&
      item.title.trim().length > 0 &&
      item.title.length <= 200 &&
      typeof item.project === "string" &&
      item.project.length <= 200 &&
      isPriority(item.priority) &&
      isDateOrEmpty(item.dueDate) &&
      isValidTags(item.tags)
    ) {
      actions.push({
        type: "create_task",
        title: item.title.trim(),
        project: item.project.trim(),
        priority: item.priority,
        dueDate: item.dueDate,
        tags: item.tags,
      })
      continue
    }

    if (item.type === "update_task" && isValidId(item.taskId) && isRecord(item.updates)) {
      const updates = item.updates
      const cleanUpdates: Extract<ChatAction, { type: "update_task" }>["updates"] = {}
      if (typeof updates.title === "string" && updates.title.trim() && updates.title.length <= 200) {
        cleanUpdates.title = updates.title.trim()
      }
      if (typeof updates.project === "string" && updates.project.length <= 200) {
        cleanUpdates.project = updates.project.trim()
      }
      if (isPriority(updates.priority)) cleanUpdates.priority = updates.priority
      if (isDateOrEmpty(updates.dueDate)) cleanUpdates.dueDate = updates.dueDate
      if (isValidTags(updates.tags)) cleanUpdates.tags = updates.tags
      if (typeof updates.completed === "boolean") cleanUpdates.completed = updates.completed
      if (!Object.keys(cleanUpdates).length) return null
      actions.push({ type: "update_task", taskId: item.taskId, taskTitle: "", updates: cleanUpdates })
      continue
    }

    if (item.type === "delete_task" && isValidId(item.taskId)) {
      actions.push({ type: "delete_task", taskId: item.taskId, taskTitle: "" })
      continue
    }

    if (
      item.type === "create_project" &&
      typeof item.name === "string" &&
      item.name.trim() &&
      item.name.length <= 200 &&
      isDateOrEmpty(item.dueDate)
    ) {
      actions.push({ type: "create_project", name: item.name.trim(), dueDate: item.dueDate })
      continue
    }

    if (item.type === "update_project" && isValidId(item.projectId) && isRecord(item.updates)) {
      const updates: Extract<ChatAction, { type: "update_project" }>["updates"] = {}
      if (typeof item.updates.name === "string" && item.updates.name.trim() && item.updates.name.length <= 200) {
        updates.name = item.updates.name.trim()
      }
      if (isDateOrEmpty(item.updates.dueDate)) updates.dueDate = item.updates.dueDate
      if (!Object.keys(updates).length) return null
      actions.push({ type: "update_project", projectId: item.projectId, projectName: "", updates })
      continue
    }

    if (item.type === "delete_project" && isValidId(item.projectId)) {
      actions.push({ type: "delete_project", projectId: item.projectId, projectName: "" })
      continue
    }

    if (
      item.type === "create_event" &&
      typeof item.title === "string" &&
      item.title.trim() &&
      item.title.length <= 200 &&
      isValidDateKey(item.date) &&
      isTimeOrEmpty(item.time)
    ) {
      actions.push({ type: "create_event", title: item.title.trim(), date: item.date, time: item.time })
      continue
    }

    if (item.type === "update_event" && isValidId(item.eventId) && isRecord(item.updates)) {
      const updates: Extract<ChatAction, { type: "update_event" }>["updates"] = {}
      if (typeof item.updates.title === "string" && item.updates.title.trim() && item.updates.title.length <= 200) {
        updates.title = item.updates.title.trim()
      }
      if (isValidDateKey(item.updates.date)) updates.date = item.updates.date
      if (isTimeOrEmpty(item.updates.time)) updates.time = item.updates.time
      if (!Object.keys(updates).length) return null
      actions.push({ type: "update_event", eventId: item.eventId, eventTitle: "", updates })
      continue
    }

    if (item.type === "delete_event" && isValidId(item.eventId)) {
      actions.push({ type: "delete_event", eventId: item.eventId, eventTitle: "" })
      continue
    }

    if (
      item.type === "create_note" &&
      typeof item.title === "string" &&
      item.title.trim() &&
      item.title.length <= 200 &&
      typeof item.content === "string" &&
      item.content.length <= 10_000
    ) {
      actions.push({ type: "create_note", title: item.title.trim(), content: item.content.trim() })
      continue
    }

    if (item.type === "update_note" && isValidId(item.noteId) && isRecord(item.updates)) {
      const updates: Extract<ChatAction, { type: "update_note" }>["updates"] = {}
      if (typeof item.updates.title === "string" && item.updates.title.trim() && item.updates.title.length <= 200) {
        updates.title = item.updates.title.trim()
      }
      if (typeof item.updates.content === "string" && item.updates.content.length <= 10_000) {
        updates.content = item.updates.content
      }
      if (!Object.keys(updates).length) return null
      actions.push({ type: "update_note", noteId: item.noteId, noteTitle: "", updates })
      continue
    }

    if (item.type === "delete_note" && isValidId(item.noteId)) {
      actions.push({ type: "delete_note", noteId: item.noteId, noteTitle: "" })
      continue
    }

    return null
  }

  return actions
}

function orderActionsForApply(actions: ChatAction[]): ChatAction[] {
  const createdProjects = actions.filter(
    (action): action is Extract<ChatAction, { type: "create_project" }> => action.type === "create_project",
  )
  if (createdProjects.length === 1) {
    const projectName = createdProjects[0].name
    const normalized = projectName.trim().toLocaleLowerCase("id-ID")
    for (const action of actions) {
      if (action.type !== "create_task") continue
      if (!action.project || action.project.trim().toLocaleLowerCase("id-ID") === normalized) {
        action.project = projectName
      }
    }
  }

  const rank = (action: ChatAction) => {
    if (action.type === "create_project") return 0
    if (action.type === "update_project" || action.type === "delete_project") return 1
    if (action.type.endsWith("_task")) return 2
    return 3
  }
  return [...actions].sort((a, b) => rank(a) - rank(b))
}

export async function POST(request: Request) {
  const userId = await getAuthenticatedUserId()
  if (!userId) return Response.json({ error: "Silakan login kembali." }, { status: 401 })
  if (!isSameOriginMutation(request)) return Response.json({ error: "Permintaan tidak valid." }, { status: 403 })

  const parsedBody = await readJsonBody(request, 256 * 1024)
  if (!parsedBody.ok) {
    return Response.json(
      { error: parsedBody.reason === "too_large" ? "Tindakan yang dikirim terlalu besar." : "Tindakan tidak valid." },
      { status: parsedBody.reason === "too_large" ? 413 : 400 },
    )
  }

  const bodyRecord = isRecord(parsedBody.value) ? parsedBody.value : null
  const allowedBodyFields = new Set(["actions", "markMessageSavedId", "markMessageActionsAppliedId", "actionTicket"])
  if (bodyRecord && !Object.keys(bodyRecord).every((key) => allowedBodyFields.has(key))) {
    return Response.json({ error: "Tindakan tidak valid." }, { status: 400 })
  }
  const actions = bodyRecord ? validateActions(bodyRecord.actions) : null
  if (!actions) return Response.json({ error: "Tindakan tidak valid." }, { status: 400 })
  const markMessageSavedId = bodyRecord?.markMessageSavedId
  if (
    markMessageSavedId !== undefined &&
    (!isSafeDocumentId(markMessageSavedId) ||
      actions.length !== 1 ||
      actions[0].type !== "create_note")
  ) {
    return Response.json({ error: "Tindakan tidak valid." }, { status: 400 })
  }
  const markMessageActionsAppliedId = bodyRecord?.markMessageActionsAppliedId
  if (
    markMessageActionsAppliedId !== undefined &&
    !isSafeDocumentId(markMessageActionsAppliedId)
  ) {
    return Response.json({ error: "Tindakan tidak valid." }, { status: 400 })
  }
  const orderedActions = orderActionsForApply(actions)
  const actionTicket = bodyRecord?.actionTicket
  let actionTicketNonce: string | null = null
  if (typeof markMessageSavedId === "string") {
    if (actionTicket !== undefined || markMessageActionsAppliedId !== undefined) {
      return Response.json({ error: "Tindakan tidak valid." }, { status: 400 })
    }
  } else {
    actionTicketNonce = verifyActionProposalTicket(actionTicket, userId, orderedActions)
    if (!actionTicketNonce || typeof markMessageActionsAppliedId !== "string") {
      return Response.json({ error: "Usulan tidak valid atau sudah kedaluwarsa. Minta usulan baru dari Asisten AI." }, { status: 403 })
    }
  }

  try {
    const rateLimit = await consumeDailyUserLimit(userId, "actions", DAILY_ACTION_LIMIT)
    if (!rateLimit.allowed) {
      return rateLimitResponse(
        rateLimit.retryAfterSeconds,
        "Batas harian perubahan tercapai. Coba lagi setelah tengah malam waktu Jakarta.",
      )
    }

    if (typeof markMessageSavedId === "string") {
      const messageReference = getUserCollection(userId, "chatMessages").doc(markMessageSavedId)
      const noteAction = orderedActions[0]
      if (noteAction.type !== "create_note") {
        return Response.json({ error: "Tindakan tidak valid." }, { status: 400 })
      }
      const saveResult = await getAdminFirestore().runTransaction(async (transaction) => {
        const messageDocument = await transaction.get(messageReference)
        const messageData = messageDocument.data()
        if (!messageDocument.exists || messageData?.role !== "assistant") return "missing"
        if (messageData.noteSaved === true) return "already_saved"
        const noteReference = getUserCollection(userId, "notes").doc()
        transaction.create(noteReference, { ...noteAction, updatedAt: Date.now() })
        transaction.update(messageReference, { noteSaved: true })
        return "saved"
      })
      if (saveResult === "missing") return Response.json({ error: "Pesan asisten tidak ditemukan." }, { status: 404 })
      if (saveResult === "already_saved") {
        return Response.json({ error: "Jawaban ini sudah tersimpan di Catatan." }, { status: 409 })
      }
      return Response.json(
        { message: "Jawaban berhasil disimpan ke Catatan." },
        { headers: { "Cache-Control": "private, no-store" } },
      )
    }

    const collectionForAction = (action: ChatAction) => {
      switch (action.type) {
        case "update_task":
        case "delete_task":
          return { collection: "tasks", id: action.taskId }
        case "update_project":
        case "delete_project":
          return { collection: "projects", id: action.projectId }
        case "update_event":
        case "delete_event":
          return { collection: "events", id: action.eventId }
        case "update_note":
        case "delete_note":
          return { collection: "notes", id: action.noteId }
        default:
          return null
      }
    }
    const existingActions = orderedActions
      .map((action) => ({ action, target: collectionForAction(action) }))
      .filter((entry): entry is { action: ChatAction; target: NonNullable<ReturnType<typeof collectionForAction>> } => entry.target !== null)
    const targetReferences = existingActions.map(({ target }) => getUserCollection(userId, target.collection).doc(target.id))
    const messageReference = typeof markMessageActionsAppliedId === "string"
      ? getUserCollection(userId, "chatMessages").doc(markMessageActionsAppliedId)
      : null
    const summaryReference = messageReference ? getUserCollection(userId, "chatMessages").doc() : null
    const projectActions = orderedActions.filter(
      (action): action is Extract<ChatAction, { type: "create_project" | "update_project" | "delete_project" }> =>
        action.type === "create_project" || action.type === "update_project" || action.type === "delete_project",
    )
    const needsProjectRead = projectActions.length > 0
    const projectCollection = getUserCollection(userId, "projects")
    const taskCollection = getUserCollection(userId, "tasks")

    const transactionResult = await getAdminFirestore().runTransaction(async (transaction) => {
      const projectSnapshot = needsProjectRead ? await transaction.get(projectCollection.limit(501)) : null
      if (projectSnapshot && projectSnapshot.size > 500) return { kind: "too_many_projects" as const }
      const taskSnapshot = projectActions.some((action) => action.type === "update_project" || action.type === "delete_project")
        ? await transaction.get(taskCollection.limit(451))
        : null
      if (taskSnapshot && taskSnapshot.size > 450) return { kind: "too_many_project_tasks" as const }

      const targetSnapshots = []
      for (const reference of targetReferences) targetSnapshots.push(await transaction.get(reference))
      if (targetSnapshots.some((snapshot) => !snapshot.exists)) return { kind: "missing_target" as const }
      const messageSnapshot = messageReference ? await transaction.get(messageReference) : null
      if (messageReference && (!messageSnapshot?.exists || messageSnapshot.data()?.role !== "assistant")) {
        return { kind: "missing_message" as const }
      }
      const messageData = messageSnapshot?.data()
      if (messageReference && messageData?.actionTicketNonce !== actionTicketNonce) {
        return { kind: "ticket_mismatch" as const }
      }
      if (messageReference && messageData?.actionsApplied === true) return { kind: "already_applied" as const }

      const names = new Map<string, string>()
      for (const document of projectSnapshot?.docs ?? []) {
        const name = document.data().name
        if (typeof name !== "string") continue
        const normalized = normalizeProjectName(name)
        if (!normalized) continue
        if (names.has(normalized)) return { kind: "duplicate_existing_projects" as const }
        names.set(normalized, document.id)
      }
      const deletedProjectIds = new Set(
        projectActions.filter((action) => action.type === "delete_project").map((action) => action.projectId),
      )
      const reservedNames = new Set<string>()
      for (const action of projectActions) {
        if (action.type === "delete_project") continue
        const desiredName = action.type === "create_project" ? action.name : action.updates.name
        if (!desiredName) continue
        const key = normalizeProjectName(desiredName)
        const existingId = names.get(key)
        if (existingId && existingId !== (action.type === "update_project" ? action.projectId : "") && !deletedProjectIds.has(existingId)) {
          return { kind: "duplicate_project_name" as const }
        }
        if (reservedNames.has(key)) return { kind: "duplicate_project_name" as const }
        reservedNames.add(key)
      }

      const projectTransitions: Array<{ previous: string; next: string }> = []
      for (const action of projectActions) {
        if (action.type === "create_project") continue
        const projectDocument = projectSnapshot?.docs.find((document) => document.id === action.projectId)
        const oldName = projectDocument?.data().name
        if (typeof oldName !== "string" || !oldName.trim()) continue
        projectTransitions.push({
          previous: normalizeProjectName(oldName),
          next: action.type === "delete_project" ? "" : action.updates.name ?? oldName,
        })
      }
      for (const taskDocument of taskSnapshot?.docs ?? []) {
        const projectName = taskDocument.data().project
        if (typeof projectName !== "string") continue
        const transition = projectTransitions.find((item) => normalizeProjectName(projectName) === item.previous)
        if (transition) transaction.update(taskDocument.ref, { project: transition.next })
      }

      const referenceForAction = new Map(existingActions.map(({ action }, index) => [action, targetReferences[index]]))
      const createdReferences = orderedActions.map((action) => {
        switch (action.type) {
          case "create_task": return taskCollection.doc()
          case "create_project": return projectCollection.doc()
          case "create_event": return getUserCollection(userId, "events").doc()
          case "create_note": return getUserCollection(userId, "notes").doc()
          default: return null
        }
      })

      for (const [index, action] of orderedActions.entries()) {
        const existingReference = referenceForAction.get(action)
        const createdReference = createdReferences[index]
        switch (action.type) {
          case "create_task":
            if (createdReference) transaction.create(createdReference, { ...action, createdAt: Date.now() })
            break
          case "update_task":
            if (existingReference) transaction.update(existingReference, action.updates)
            break
          case "delete_task":
            if (existingReference) transaction.delete(existingReference)
            break
          case "create_project":
            if (createdReference) transaction.create(createdReference, { ...action, createdAt: Date.now() })
            break
          case "update_project":
            if (existingReference) transaction.update(existingReference, action.updates)
            break
          case "delete_project":
            if (existingReference) transaction.delete(existingReference)
            break
          case "create_event":
            if (createdReference) transaction.create(createdReference, { ...action, createdAt: Date.now() })
            break
          case "update_event":
            if (existingReference) transaction.update(existingReference, action.updates)
            break
          case "delete_event":
            if (existingReference) transaction.delete(existingReference)
            break
          case "create_note":
            if (createdReference) transaction.create(createdReference, { ...action, updatedAt: Date.now() })
            break
          case "update_note":
            if (existingReference) transaction.update(existingReference, { ...action.updates, updatedAt: Date.now() })
            break
          case "delete_note":
            if (existingReference) transaction.delete(existingReference)
            break
        }
      }

      let summary: { id: string; text: string; createdAt: number } | null = null
      if (messageReference && summaryReference) {
        transaction.update(messageReference, { actionsApplied: true })
        summary = {
          id: summaryReference.id,
          text: `Selesai — ${orderedActions.length} perubahan berhasil diterapkan.`,
          createdAt: Date.now(),
        }
        transaction.create(summaryReference, { role: "assistant", text: summary.text, createdAt: summary.createdAt })
      }
      return { kind: "applied" as const, summary }
    })

    if (transactionResult.kind === "missing_target") {
      return Response.json({ error: "Sebagian data sudah tidak ditemukan. Muat ulang chat lalu coba lagi." }, { status: 409 })
    }
    if (transactionResult.kind === "missing_message") return Response.json({ error: "Pesan asisten tidak ditemukan." }, { status: 404 })
    if (transactionResult.kind === "ticket_mismatch") return Response.json({ error: "Usulan tidak cocok dengan pesan asisten." }, { status: 403 })
    if (transactionResult.kind === "already_applied") return Response.json({ error: "Usulan ini sudah diterapkan." }, { status: 409 })
    if (transactionResult.kind === "duplicate_existing_projects" || transactionResult.kind === "duplicate_project_name") {
      return Response.json({ error: "Nama project sudah dipakai atau duplikat. Rapikan project terlebih dahulu." }, { status: 409 })
    }
    if (transactionResult.kind === "too_many_projects" || transactionResult.kind === "too_many_project_tasks") {
      return Response.json({ error: "Project memiliki terlalu banyak data untuk diubah sekaligus. Rapikan data project lalu coba lagi." }, { status: 409 })
    }

    return Response.json(
      { message: `${orderedActions.length} perubahan berhasil diterapkan.`, summary: transactionResult.summary },
      { headers: { "Cache-Control": "private, no-store" } },
    )
  } catch (error) {
    logSafeServerError("Failed to apply confirmed AI actions.", error)
    return Response.json({ error: "Perubahan gagal diterapkan. Silakan coba lagi." }, { status: 503 })
  }
}
