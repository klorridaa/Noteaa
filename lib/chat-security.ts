import "server-only"
import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto"
import type { ChatAction } from "@/lib/chat-actions"
import { normalizeSources, type ChatSource } from "@/lib/chat-lookup"

const MESSAGE_TICKET_TTL_MS = 5 * 60_000
const ACTION_TICKET_TTL_MS = 5 * 60_000

type TicketPayload = {
  purpose: "assistant_message" | "apply_actions"
  userId: string
  nonce: string
  expiresAt: number
  digest: string
  createdAt?: number
  actionTicketNonce?: string
}

function signingSecret() {
  const secret = process.env.CLERK_SECRET_KEY?.trim()
  if (!secret) throw new Error("Server signing key is not configured.")
  return secret
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`
  if (typeof value !== "object" || value === null) return JSON.stringify(value)
  const record = value as Record<string, unknown>
  return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${stableJson(record[key])}`).join(",")}}`
}

function actionPayload(action: ChatAction): Record<string, unknown> {
  switch (action.type) {
    case "create_task":
      return { type: action.type, title: action.title, project: action.project, priority: action.priority, dueDate: action.dueDate, tags: action.tags }
    case "update_task":
      return { type: action.type, taskId: action.taskId, updates: action.updates }
    case "delete_task":
      return { type: action.type, taskId: action.taskId }
    case "create_project":
      return { type: action.type, name: action.name, dueDate: action.dueDate }
    case "update_project":
      return { type: action.type, projectId: action.projectId, updates: action.updates }
    case "delete_project":
      return { type: action.type, projectId: action.projectId }
    case "create_event":
      return { type: action.type, title: action.title, date: action.date, time: action.time }
    case "update_event":
      return { type: action.type, eventId: action.eventId, updates: action.updates }
    case "delete_event":
      return { type: action.type, eventId: action.eventId }
    case "create_note":
      return { type: action.type, title: action.title, content: action.content }
    case "update_note":
      return { type: action.type, noteId: action.noteId, updates: action.updates }
    case "delete_note":
      return { type: action.type, noteId: action.noteId }
  }
}

function digest(value: unknown) {
  return createHash("sha256").update(stableJson(value)).digest("base64url")
}

function sign(payload: TicketPayload) {
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url")
  const signature = createHmac("sha256", signingSecret()).update(encoded).digest("base64url")
  return `${encoded}.${signature}`
}

function verify(token: unknown, purpose: TicketPayload["purpose"], userId: string): TicketPayload | null {
  if (typeof token !== "string" || token.length > 4096) return null
  const [encoded, suppliedSignature, extra] = token.split(".")
  if (!encoded || !suppliedSignature || extra !== undefined) return null
  let expectedSignature: Buffer
  try {
    expectedSignature = createHmac("sha256", signingSecret()).update(encoded).digest()
    const supplied = Buffer.from(suppliedSignature, "base64url")
    if (supplied.length !== expectedSignature.length || !timingSafeEqual(supplied, expectedSignature)) return null
    const parsed: unknown = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"))
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null
    const payload = parsed as TicketPayload
    if (
      payload.purpose !== purpose ||
      payload.userId !== userId ||
      !/^[a-f0-9]{32}$/.test(payload.nonce) ||
      !Number.isSafeInteger(payload.expiresAt) ||
      payload.expiresAt < Date.now() ||
      typeof payload.digest !== "string"
    ) {
      return null
    }
    return payload
  } catch {
    return null
  }
}

export function createAssistantMessageTicket(
  userId: string,
  text: string,
  sources: ChatSource[] = [],
  actionTicketNonce?: string,
) {
  const normalizedSources = normalizeSources(sources)
  const createdAt = Date.now()
  const payload: TicketPayload = {
    purpose: "assistant_message",
    userId,
    nonce: randomUUID().replace(/-/g, ""),
    expiresAt: createdAt + MESSAGE_TICKET_TTL_MS,
    digest: digest({ text, sources: normalizedSources }),
    createdAt,
    ...(actionTicketNonce ? { actionTicketNonce } : {}),
  }
  return { token: sign(payload), createdAt }
}

export function verifyAssistantMessageTicket(
  token: unknown,
  userId: string,
  text: string,
  sources: ChatSource[],
) {
  const payload = verify(token, "assistant_message", userId)
  const normalizedSources = normalizeSources(sources)
  if (!payload || !Number.isSafeInteger(payload.createdAt)) return null
  if (digest({ text, sources: normalizedSources }) !== payload.digest) return null
  return {
    nonce: payload.nonce,
    createdAt: payload.createdAt as number,
    sources: normalizedSources,
    actionTicketNonce: payload.actionTicketNonce,
  }
}

export function createActionProposalTicket(userId: string, actions: ChatAction[]) {
  const payload: TicketPayload = {
    purpose: "apply_actions",
    userId,
    nonce: randomUUID().replace(/-/g, ""),
    expiresAt: Date.now() + ACTION_TICKET_TTL_MS,
    digest: digest(actions.map(actionPayload).sort((a, b) => stableJson(a).localeCompare(stableJson(b)))),
  }
  return { token: sign(payload), nonce: payload.nonce }
}

export function verifyActionProposalTicket(token: unknown, userId: string, actions: ChatAction[]) {
  const payload = verify(token, "apply_actions", userId)
  if (!payload) return null
  const expected = digest(actions.map(actionPayload).sort((a, b) => stableJson(a).localeCompare(stableJson(b))))
  return payload.digest === expected ? payload.nonce : null
}
