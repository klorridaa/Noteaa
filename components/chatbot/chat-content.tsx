"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import {
  AlertCircle,
  ArrowDown,
  Bot,
  Check,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  StickyNote,
  Trash2,
  X,
} from "lucide-react"
import { toast } from "sonner"
import { ChatMessageBubble } from "@/components/chatbot/chat-message-bubble"
import { ErrorState, ListSkeleton } from "@/components/shared/states"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { useUserCollection } from "@/hooks/use-user-collection"
import type { ChatAction } from "@/lib/chat-actions"
import {
  makeUniqueNoteTitle,
  normalizeSources,
  type ChatOfferNote,
  type ChatSource,
} from "@/lib/chat-lookup"
import { formatDateId, formatTimeId, isValidDateKey, todayKey } from "@/lib/date"
import { priorityLabel } from "@/lib/labels"
import type { ChatRecord } from "@/lib/user-data"
import { cn } from "@/lib/utils"

type Proposal = {
  actions: ChatAction[]
  applying: boolean
}

type UiMessage = {
  id: string
  role: "user" | "assistant"
  text: string
  createdAt: number
  feedback?: "up" | "down" | null
  sources?: ChatSource[]
  noteSaved?: boolean
  actionsApplied?: boolean
  local?: boolean
}

type EditMode = { messageId: string; previousInput: string }
type MessageFeedback = "up" | "down" | null

type NoteOfferStatus = "idle" | "saving" | "saved" | "dismissed" | "error"

type NoteOffer = {
  offerNote: ChatOfferNote
  sources: ChatSource[]
  searchEntryPoint: string | null
  status: NoteOfferStatus
  error?: string
}

const MAX_MESSAGE_LENGTH = 4_000
const SLOW_RESPONSE_MESSAGE = "Asisten sedang lambat, coba lagi"
const ASSISTANT_TIMEOUT_MS = 70_000

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function parseOfferNote(value: unknown): ChatOfferNote | null {
  if (!isRecord(value)) return null
  if (typeof value.title !== "string" || typeof value.content !== "string") return null
  const title = value.title.trim()
  const content = value.content.trim()
  if (!title || !content || title.length > 200 || content.length > 10_000) return null
  return { title, content }
}

async function readApiError(response: Response, fallback: string) {
  try {
    const payload: unknown = await response.json()
    if (isRecord(payload) && typeof payload.error === "string" && payload.error.trim()) {
      return payload.error
    }
  } catch {
    // Ignore non-JSON error bodies and use the friendly fallback.
  }
  return response.status === 401 ? "Sesi login berakhir. Silakan masuk kembali." : fallback
}

const suggestionChips = [
  "Apa saja tugas saya hari ini?",
  "Buat tugas Review desain besok dengan prioritas tinggi",
  "Jadwalkan rapat tim Kamis depan pukul 10.00",
  "Buat catatan tentang ide konten minggu ini",
]

function humanDate(value: string | undefined) {
  if (!value) return "tanpa tenggat"
  return isValidDateKey(value) ? formatDateId(value, "short") : value
}

function describeAction(action: ChatAction): {
  kind: "create" | "update" | "delete"
  title: string
  detail: string
} {
  switch (action.type) {
    case "create_task": {
      const parts = [`Tugas "${action.title}"`]
      if (action.project) parts.push(`project ${action.project}`)
      parts.push(`prioritas ${priorityLabel(action.priority)}`)
      if (action.dueDate) parts.push(`tenggat ${humanDate(action.dueDate)}`)
      if (action.tags.length) parts.push(`tag ${action.tags.join(", ")}`)
      return { kind: "create", title: "Tambah tugas", detail: parts.join(" · ") }
    }
    case "update_task": {
      const changes: string[] = []
      const updates = action.updates
      if (updates.title !== undefined) changes.push(`judul menjadi "${updates.title}"`)
      if (updates.project !== undefined) {
        changes.push(updates.project ? `project menjadi ${updates.project}` : "project dikosongkan")
      }
      if (updates.priority !== undefined) changes.push(`prioritas menjadi ${priorityLabel(updates.priority)}`)
      if (updates.dueDate !== undefined) {
        changes.push(updates.dueDate ? `tenggat menjadi ${humanDate(updates.dueDate)}` : "tenggat dikosongkan")
      }
      if (updates.tags !== undefined) changes.push("tag diperbarui")
      if (updates.completed !== undefined) {
        changes.push(updates.completed ? "ditandai selesai" : "dibuka kembali menjadi aktif")
      }
      return {
        kind: "update",
        title: "Perbarui tugas",
        detail: `"${action.taskTitle || "Tugas"}"${changes.length ? ` · ${changes.join(" · ")}` : ""}`,
      }
    }
    case "delete_task":
      return { kind: "delete", title: "Hapus tugas", detail: `"${action.taskTitle || "Tugas"}"` }
    case "create_project":
      return {
        kind: "create",
        title: "Tambah project",
        detail: `Project "${action.name}"${action.dueDate ? ` · target ${humanDate(action.dueDate)}` : ""}`,
      }
    case "update_project": {
      const changes: string[] = []
      if (action.updates.name !== undefined) changes.push(`nama menjadi "${action.updates.name}"`)
      if (action.updates.dueDate !== undefined) {
        changes.push(
          action.updates.dueDate ? `target menjadi ${humanDate(action.updates.dueDate)}` : "target dikosongkan",
        )
      }
      return {
        kind: "update",
        title: "Perbarui project",
        detail: `"${action.projectName || "Project"}"${changes.length ? ` · ${changes.join(" · ")}` : ""}`,
      }
    }
    case "delete_project":
      return { kind: "delete", title: "Hapus project", detail: `"${action.projectName || "Project"}"` }
    case "create_event":
      return {
        kind: "create",
        title: "Tambah acara",
        detail: `Acara "${action.title}" · ${formatDateId(action.date, "long")}${
          action.time ? ` pukul ${formatTimeId(action.time)}` : " · sepanjang hari"
        }`,
      }
    case "update_event": {
      const changes: string[] = []
      if (action.updates.title !== undefined) changes.push(`nama menjadi "${action.updates.title}"`)
      if (action.updates.date !== undefined) changes.push(`tanggal menjadi ${formatDateId(action.updates.date, "long")}`)
      if (action.updates.time !== undefined) {
        changes.push(action.updates.time ? `waktu menjadi pukul ${formatTimeId(action.updates.time)}` : "waktu dikosongkan")
      }
      return {
        kind: "update",
        title: "Perbarui acara",
        detail: `"${action.eventTitle || "Acara"}"${changes.length ? ` · ${changes.join(" · ")}` : ""}`,
      }
    }
    case "delete_event":
      return { kind: "delete", title: "Hapus acara", detail: `"${action.eventTitle || "Acara"}"` }
    case "create_note":
      return { kind: "create", title: "Tambah catatan", detail: `Catatan "${action.title}"` }
    case "update_note": {
      const changes: string[] = []
      if (action.updates.title !== undefined) changes.push(`judul menjadi "${action.updates.title}"`)
      if (action.updates.content !== undefined) changes.push("isi diperbarui")
      return {
        kind: "update",
        title: "Perbarui catatan",
        detail: `"${action.noteTitle || "Catatan"}"${changes.length ? ` · ${changes.join(" · ")}` : ""}`,
      }
    }
    case "delete_note":
      return { kind: "delete", title: "Hapus catatan", detail: `"${action.noteTitle || "Catatan"}"` }
  }
}

type ProposalItem = {
  action: ChatAction
  view: ReturnType<typeof describeAction>
}

type ProposalGroup = {
  key: "project" | "task" | "other"
  label: string
  items: ProposalItem[]
}

function actionDueDate(action: ChatAction): string {
  if (action.type === "create_task") return action.dueDate
  if (action.type === "update_task") return action.updates.dueDate ?? ""
  return ""
}

function groupProposalItems(items: ProposalItem[]): ProposalGroup[] {
  const projectItems = items
    .filter((item) => item.action.type.endsWith("_project"))
    .sort(
      (a, b) =>
        (a.action.type === "create_project" ? 0 : 1) - (b.action.type === "create_project" ? 0 : 1),
    )
  const taskItems = items
    .filter((item) => item.action.type.endsWith("_task"))
    .sort((a, b) => {
      const dueA = actionDueDate(a.action)
      const dueB = actionDueDate(b.action)
      if (dueA && dueB) return dueA.localeCompare(dueB)
      if (dueA) return -1
      if (dueB) return 1
      return a.view.detail.localeCompare(b.view.detail, "id-ID")
    })
  const otherItems = items.filter(
    (item) => !item.action.type.endsWith("_project") && !item.action.type.endsWith("_task"),
  )

  const groups: ProposalGroup[] = []
  if (projectItems.length > 0) groups.push({ key: "project", label: "Project", items: projectItems })
  if (taskItems.length > 0) groups.push({ key: "task", label: "Tugas", items: taskItems })
  if (otherItems.length > 0) groups.push({ key: "other", label: "Lainnya", items: otherItems })
  return groups
}

function orderActionsForApply(actions: ChatAction[]): ChatAction[] {
  const rank = (action: ChatAction) => {
    if (action.type === "create_project") return 0
    if (action.type === "update_project" || action.type === "delete_project") return 1
    if (action.type.endsWith("_task")) return 2
    return 3
  }
  return [...actions].sort((a, b) => rank(a) - rank(b))
}

function ActionIcon({ kind }: { kind: "create" | "update" | "delete" }) {
  if (kind === "create") return <Plus className="size-4" />
  if (kind === "update") return <Pencil className="size-3.5" />
  return <Trash2 className="size-3.5" />
}

export function ChatContent() {
  const {
    items: storedMessages,
    loading: historyLoading,
    error: historyError,
    refresh: refreshHistory,
    addItem: addMessage,
    updateItem: updateMessage,
  } = useUserCollection<ChatRecord>("chatMessages")

  const [input, setInput] = useState("")
  const [sending, setSending] = useState(false)
  const [proposals, setProposals] = useState<Record<string, Proposal>>({})
  const [offers, setOffers] = useState<Record<string, NoteOffer>>({})
  const [editMode, setEditMode] = useState<EditMode | null>(null)
  const [hiddenMessageIds, setHiddenMessageIds] = useState<Set<string>>(() => new Set())
  const [appliedMessageIds, setAppliedMessageIds] = useState<Set<string>>(() => new Set())
  const [feedbackSaving, setFeedbackSaving] = useState<Record<string, boolean>>({})
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null)
  const [sendError, setSendError] = useState<string | null>(null)
  const [failedMessage, setFailedMessage] = useState<string | null>(null)
  const [localMessages, setLocalMessages] = useState<UiMessage[]>([])
  const [showJumpButton, setShowJumpButton] = useState(false)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const shouldStickToBottomRef = useRef(true)
  const hasCompletedInitialScrollRef = useRef(false)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const applyingRef = useRef<Set<string>>(new Set())
  const noteSavingRef = useRef<Set<string>>(new Set())
  const feedbackSavingRef = useRef<Set<string>>(new Set())

  const messages: UiMessage[] = useMemo(() => {
    const persisted: UiMessage[] = storedMessages
      .filter(
        (message): message is ChatRecord & { role: "user" | "assistant"; text: string } =>
          (message.role === "user" || message.role === "assistant") && typeof message.text === "string",
      )
      .filter((message) => !hiddenMessageIds.has(message.id))
      .map((message) => ({
        id: message.id,
        role: message.role,
        text: message.text,
        createdAt: typeof message.createdAt === "number" ? message.createdAt : 0,
        feedback: message.feedback === "up" || message.feedback === "down" ? message.feedback : null,
        sources: normalizeSources(message.sources),
        noteSaved: message.noteSaved === true,
        actionsApplied: message.actionsApplied === true,
      }))
    return [...persisted, ...localMessages.filter((message) => !hiddenMessageIds.has(message.id))].sort((a, b) => a.createdAt - b.createdAt)
  }, [hiddenMessageIds, localMessages, storedMessages])

  useEffect(() => {
    const appliedIds = storedMessages
      .filter((message) => message.role === "assistant" && message.actionsApplied === true)
      .map((message) => message.id)
    if (appliedIds.length) {
      setAppliedMessageIds((previous) => new Set([...previous, ...appliedIds]))
    }
  }, [storedMessages])

  const scrollToBottom = useCallback((behavior: ScrollBehavior = "smooth") => {
    const element = scrollRef.current
    if (!element) return
    const prefersReduced =
      typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
    if (behavior === "smooth" && !prefersReduced) {
      element.scrollTo({ top: element.scrollHeight, behavior: "smooth" })
    } else {
      element.scrollTop = element.scrollHeight
    }
  }, [])

  const scrollProposalIntoView = useCallback(
    (messageId: string, behavior: ScrollBehavior = "smooth") => {
      const container = scrollRef.current
      if (!container) return
      const cards = Array.from(container.querySelectorAll<HTMLElement>("[data-proposal-id]"))
      const card = cards.find((element) => element.dataset.proposalId === messageId)
      if (!card) return
      const containerRect = container.getBoundingClientRect()
      const cardRect = card.getBoundingClientRect()
      const prefersReduced =
        typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
      const scrollBehavior = prefersReduced ? "auto" : behavior
      let delta = 0
      if (cardRect.top < containerRect.top + 8) {
        delta = cardRect.top - containerRect.top - 8
      } else if (cardRect.bottom > containerRect.bottom - 8) {
        delta = cardRect.bottom - containerRect.bottom + 8
      }
      if (delta !== 0) {
        container.scrollTo({ top: container.scrollTop + delta, behavior: scrollBehavior })
      }
    },
    [],
  )

  const handleScroll = useCallback(() => {
    const element = scrollRef.current
    if (!element) return
    const distanceFromBottom = element.scrollHeight - element.scrollTop - element.clientHeight
    const nearBottom = distanceFromBottom <= 96
    shouldStickToBottomRef.current = nearBottom
    setShowJumpButton((previous) => (previous === !nearBottom ? previous : !nearBottom))
  }, [])

  // Jump straight to the latest messages once the history has loaded.
  useEffect(() => {
    if (historyLoading) {
      hasCompletedInitialScrollRef.current = false
      return
    }
    if (hasCompletedInitialScrollRef.current) return
    hasCompletedInitialScrollRef.current = true
    shouldStickToBottomRef.current = true
    setShowJumpButton(false)
    scrollToBottom("auto")
    const frame = window.requestAnimationFrame(() => scrollToBottom("auto"))
    return () => window.cancelAnimationFrame(frame)
  }, [historyLoading, scrollToBottom])

  // Keep following new content only while the user is already at the bottom.
  useEffect(() => {
    if (historyLoading || !hasCompletedInitialScrollRef.current) return
    if (!shouldStickToBottomRef.current) return
    const frame = window.requestAnimationFrame(() => scrollToBottom("smooth"))
    return () => window.cancelAnimationFrame(frame)
  }, [messages.length, sending, sendError, historyLoading, scrollToBottom])

  // Bring a newly rendered proposal card fully into view, including its buttons.
  useEffect(() => {
    if (historyLoading || !hasCompletedInitialScrollRef.current) return
    const ids = Object.keys(proposals)
    const latestId = ids[ids.length - 1]
    if (!latestId || proposals[latestId]?.applying) return
    shouldStickToBottomRef.current = true
    const run = () => scrollProposalIntoView(latestId)
    const frame = window.requestAnimationFrame(run)
    const timer = window.setTimeout(run, 180)
    return () => {
      window.cancelAnimationFrame(frame)
      window.clearTimeout(timer)
    }
  }, [historyLoading, proposals, scrollProposalIntoView])

  const requestAssistant = useCallback(
    async (text: string) => {
      setSending(true)
      setSendError(null)
      setFailedMessage(null)
      const controller = new AbortController()
      const timeoutId = setTimeout(() => controller.abort(), ASSISTANT_TIMEOUT_MS)
      try {
        const response = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message: text }),
          signal: controller.signal,
        })
        let payload: unknown = null
        try {
          payload = await response.json()
        } catch {
          payload = null
        }
        if (!response.ok) {
          const serverError =
            typeof payload === "object" &&
            payload !== null &&
            "error" in payload &&
            typeof payload.error === "string"
              ? payload.error
              : null
          const errorMessage =
            response.status === 504 ? SLOW_RESPONSE_MESSAGE : serverError || SLOW_RESPONSE_MESSAGE
          setSendError(errorMessage)
          setFailedMessage(text)
          setInput((current) => (current ? current : text))
          toast.error(errorMessage)
          return
        }
        const reply =
          typeof payload === "object" &&
          payload !== null &&
          "reply" in payload &&
          typeof payload.reply === "string"
            ? payload.reply
            : ""
        const actions =
          typeof payload === "object" &&
          payload !== null &&
          "actions" in payload &&
          Array.isArray(payload.actions)
            ? (payload.actions as ChatAction[])
            : []
        const sources = normalizeSources(isRecord(payload) ? payload.sources : null)
        const offerNote = isRecord(payload) ? parseOfferNote(payload.offerNote) : null
        const searchEntryPoint =
          isRecord(payload) &&
          typeof payload.searchEntryPoint === "string" &&
          payload.searchEntryPoint.trim() &&
          payload.searchEntryPoint.length <= 60_000
            ? payload.searchEntryPoint
            : null
        if (!reply.trim()) {
          setSendError(SLOW_RESPONSE_MESSAGE)
          setFailedMessage(text)
          setInput((current) => (current ? current : text))
          toast.error(SLOW_RESPONSE_MESSAGE)
          return
        }
        const created = (await addMessage({
          role: "assistant",
          text: reply,
          createdAt: Date.now(),
          ...(sources.length ? { sources } : {}),
        })) as { id?: string } | undefined
        const messageId = created?.id
        if (messageId && actions.length > 0) {
          setProposals((previous) => ({ ...previous, [messageId]: { actions, applying: false } }))
        }
        if (messageId && offerNote) {
          setOffers((previous) => ({
            ...previous,
            [messageId]: { offerNote, sources, searchEntryPoint, status: "idle" },
          }))
        }
        setInput((current) => (current.trim() === text ? "" : current))
      } catch {
        setSendError(SLOW_RESPONSE_MESSAGE)
        setFailedMessage(text)
        setInput((current) => (current ? current : text))
        toast.error(SLOW_RESPONSE_MESSAGE)
      } finally {
        clearTimeout(timeoutId)
        setSending(false)
      }
    },
    [addMessage],
  )

  const handleSend = useCallback(
    async (rawText?: string) => {
      const text = (rawText ?? input).trim()
      if (!text || sending) return
      if (text.length > MAX_MESSAGE_LENGTH) {
        toast.error("Pesan terlalu panjang. Maksimal 4.000 karakter.")
        return
      }
      const currentEdit = editMode
      if (currentEdit) {
        const startIndex = messages.findIndex((message) => message.id === currentEdit.messageId)
        if (startIndex < 0 || messages[startIndex].role !== "user") {
          toast.error("Pesan yang diedit tidak ditemukan. Muat ulang chat lalu coba lagi.")
          setEditMode(null)
          return
        }
        const suffix = messages.slice(startIndex)
        const persistedIds = suffix.filter((message) => !message.local).map((message) => message.id)
        if (persistedIds.length > 200) {
          toast.error("Terlalu banyak pesan setelah pesan ini untuk diedit sekaligus. Coba edit pesan yang lebih baru.")
          return
        }
        setInput("")
        setSendError(null)
        setSending(true)
        try {
          const response = await fetch("/api/chat/messages/truncate", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ messageIds: persistedIds }),
          })
          if (!response.ok) throw new Error(await readApiError(response, "Pesan lama gagal dihapus. Silakan coba lagi."))
          setHiddenMessageIds((previous) => new Set([...previous, ...suffix.map((message) => message.id)]))
          setProposals((previous) => Object.fromEntries(Object.entries(previous).filter(([id]) => !suffix.some((message) => message.id === id))))
          setOffers((previous) => Object.fromEntries(Object.entries(previous).filter(([id]) => !suffix.some((message) => message.id === id))))
          setEditMode(null)
        } catch (error) {
          setSending(false)
          setInput(text)
          const message = error instanceof Error ? error.message : "Pesan lama gagal dihapus. Silakan coba lagi."
          toast.error(message)
          setSendError(message)
          return
        }
      } else {
        setInput("")
        setSendError(null)
        setSending(true)
      }
      shouldStickToBottomRef.current = true
      setShowJumpButton(false)
      scrollToBottom("smooth")
      try {
        await addMessage({ role: "user", text, createdAt: Date.now() })
      } catch (error) {
        setSending(false)
        setInput(text)
        const message = error instanceof Error ? error.message : "Pesan gagal dikirim. Silakan coba lagi."
        toast.error(message)
        setSendError(message)
        return
      }
      await requestAssistant(text)
    },
    [addMessage, editMode, input, messages, requestAssistant, scrollToBottom, sending],
  )

  const handleApply = useCallback(async (messageId: string, actions: ChatAction[]) => {
    const proposal = proposals[messageId]
    if (!proposal || proposal.applying || applyingRef.current.has(messageId)) return
    applyingRef.current.add(messageId)
    const orderedActions = orderActionsForApply(actions)
    setProposals((previous) => ({
      ...previous,
      [messageId]: { ...previous[messageId], applying: true },
    }))
    try {
      const response = await fetch("/api/chat/actions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actions: orderedActions, markMessageActionsAppliedId: messageId }),
      })
      let payload: unknown = null
      try {
        payload = await response.json()
      } catch {
        payload = null
      }
      if (!response.ok) {
        const errorMessage =
          typeof payload === "object" &&
          payload !== null &&
          "error" in payload &&
          typeof payload.error === "string"
            ? payload.error
            : "Perubahan gagal diterapkan. Silakan coba lagi."
        throw new Error(errorMessage)
      }
      const serverMessage =
        typeof payload === "object" &&
        payload !== null &&
        "message" in payload &&
        typeof payload.message === "string"
          ? payload.message
          : `${orderedActions.length} perubahan berhasil diterapkan.`
      setProposals((previous) => {
        const next = { ...previous }
        delete next[messageId]
        return next
      })
      setAppliedMessageIds((previous) => new Set(previous).add(messageId))
      toast.success(serverMessage)
      const summaryText = `Selesai — ${serverMessage}`
      try {
        await addMessage({ role: "assistant", text: summaryText, createdAt: Date.now() })
      } catch {
        const localEntry: UiMessage = {
          id: `local-${Date.now()}`,
          role: "assistant",
          text: summaryText,
          createdAt: Date.now(),
          local: true,
        }
        setLocalMessages((previous) => [...previous, localEntry])
        toast.error("Perubahan sudah diterapkan, tetapi ringkasan gagal disimpan ke riwayat.")
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Perubahan gagal diterapkan. Silakan coba lagi."
      toast.error(message)
      setProposals((previous) => ({
        ...previous,
        [messageId]: { ...previous[messageId], applying: false },
      }))
    } finally {
      applyingRef.current.delete(messageId)
    }
  }, [addMessage, proposals])

  function handleCancel(messageId: string) {
    applyingRef.current.delete(messageId)
    setProposals((previous) => {
      const next = { ...previous }
      delete next[messageId]
      return next
    })
    toast("Usulan dibatalkan. Belum ada data yang diubah.")
  }

  const handleSaveNote = useCallback(
    async (messageId: string) => {
      const offer = offers[messageId]
      const message = messages.find((item) => item.id === messageId)
      if ((!offer && !message) || message?.role !== "assistant" || message.noteSaved || noteSavingRef.current.has(messageId)) return
      if (offer?.status === "saving" || offer?.status === "saved" || offer?.status === "dismissed") return
      noteSavingRef.current.add(messageId)
      setOffers((previous) => ({
        ...previous,
        [messageId]: {
          ...(previous[messageId] ?? { offerNote: { title: "Jawaban Asisten AI", content: message.text }, sources: message.sources ?? [], searchEntryPoint: null }),
          status: "saving",
          error: undefined,
        },
      }))
      try {
        const offerResponse = await fetch("/api/chat/note-offer", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ messageId }),
        })
        let offerPayload: unknown = null
        try { offerPayload = await offerResponse.json() } catch { offerPayload = null }
        if (!offerResponse.ok || !isRecord(offerPayload) || !parseOfferNote(offerPayload.offerNote)) {
          throw new Error(await readApiError(offerResponse, "Jawaban gagal disiapkan untuk Catatan. Coba lagi."))
        }
        const note = parseOfferNote(offerPayload.offerNote)
        if (!note) throw new Error("Jawaban gagal disiapkan untuk Catatan. Coba lagi.")

        const notesResponse = await fetch("/api/user-data/notes", { cache: "no-store" })
        let notesPayload: unknown = null
        try { notesPayload = await notesResponse.json() } catch { notesPayload = null }
        if (!notesResponse.ok) {
          const notesError =
            isRecord(notesPayload) && typeof notesPayload.error === "string" && notesPayload.error.trim()
              ? notesPayload.error
              : notesResponse.status === 401
                ? "Sesi login berakhir. Silakan masuk kembali."
                : "Daftar catatan belum bisa diperiksa. Coba lagi."
          throw new Error(notesError)
        }
        const existingTitles = (Array.isArray(notesPayload) ? notesPayload : [])
          .map((item) => (isRecord(item) && typeof item.title === "string" ? item.title : ""))
          .filter(Boolean)
        const title = makeUniqueNoteTitle(note.title, existingTitles, todayKey())

        const saveResponse = await fetch("/api/chat/actions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            actions: [{ type: "create_note", title, content: note.content }],
            markMessageSavedId: messageId,
          }),
        })
        if (!saveResponse.ok) {
          throw new Error(await readApiError(saveResponse, "Jawaban gagal disimpan ke Catatan. Coba lagi."))
        }
        setOffers((previous) => ({
          ...previous,
          [messageId]: { ...(previous[messageId] ?? { offerNote: note, sources: message.sources ?? [], searchEntryPoint: null }), offerNote: note, status: "saved", error: undefined },
        }))
        toast.success(<span>Jawaban tersimpan di Catatan. <Link className="underline" href="/notes">Buka catatan</Link></span>)
      } catch (error) {
        const messageText = error instanceof Error && error.message
          ? error.message
          : "Jawaban gagal disimpan ke Catatan. Coba lagi."
        setOffers((previous) => ({
          ...previous,
          [messageId]: {
            ...(previous[messageId] ?? { offerNote: { title: "Jawaban Asisten AI", content: message.text }, sources: message.sources ?? [], searchEntryPoint: null }),
            status: "error",
            error: messageText,
          },
        }))
        toast.error(messageText)
      } finally {
        noteSavingRef.current.delete(messageId)
      }
    },
    [messages, offers],
  )

  const handleDismissNote = useCallback((messageId: string) => {
    setOffers((previous) =>
      previous[messageId]
        ? { ...previous, [messageId]: { ...previous[messageId], status: "dismissed", error: undefined } }
        : previous,
    )
  }, [])

  const handleFeedback = useCallback(async (messageId: string, feedback: MessageFeedback) => {
    if (feedbackSavingRef.current.has(messageId)) return
    feedbackSavingRef.current.add(messageId)
    setFeedbackSaving((previous) => ({ ...previous, [messageId]: true }))
    try {
      await updateMessage(messageId, { feedback })
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Umpan balik gagal disimpan. Coba lagi.")
    } finally {
      feedbackSavingRef.current.delete(messageId)
      setFeedbackSaving((previous) => ({ ...previous, [messageId]: false }))
    }
  }, [updateMessage])

  const handleSpeak = useCallback((messageId: string, text: string) => {
    if (!("speechSynthesis" in window)) return
    if (speakingMessageId === messageId) {
      window.speechSynthesis.cancel()
      setSpeakingMessageId(null)
      return
    }
    window.speechSynthesis.cancel()
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.lang = "id-ID"
    utterance.onend = () => setSpeakingMessageId((current) => current === messageId ? null : current)
    utterance.onerror = () => setSpeakingMessageId((current) => current === messageId ? null : current)
    setSpeakingMessageId(messageId)
    window.speechSynthesis.speak(utterance)
  }, [speakingMessageId])

  useEffect(() => () => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel()
  }, [])

  const handleEditMessage = useCallback((messageId: string, text: string) => {
    const previousInput = editMode?.previousInput ?? input
    setEditMode({ messageId, previousInput })
    setInput(text)
    setSendError(null)
    setFailedMessage(null)
    window.requestAnimationFrame(() => textareaRef.current?.focus())
  }, [editMode, input])

  const cancelEdit = useCallback(() => {
    if (!editMode) return
    setInput(editMode.previousInput)
    setEditMode(null)
  }, [editMode])

  const latestAssistantId = useMemo(() => {
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      if (messages[index].role === "assistant") return messages[index].id
    }
    return null
  }, [messages])
  const lastMessage = messages[messages.length - 1]
  const activeOfferId =
    !sending && lastMessage?.role === "assistant" && lastMessage.id === latestAssistantId
      ? latestAssistantId
      : null
  const editIndex = editMode ? messages.findIndex((message) => message.id === editMode.messageId) : -1
  const hasAppliedAfterEdit =
    editIndex >= 0 && messages.slice(editIndex + 1).some((message) => appliedMessageIds.has(message.id))

  const showWelcome = !historyLoading && !historyError && messages.length === 0 && !sending

  return (
    <div className="mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col bg-background lg:overflow-hidden lg:rounded-3xl lg:border lg:border-border lg:bg-card/40 lg:shadow-card">
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div
          ref={scrollRef}
          onScroll={handleScroll}
          role="log"
          aria-label="Riwayat percakapan"
          className="scrollbar-thin min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 pb-5 pt-4 sm:px-6"
        >
        {historyError ? <ErrorState message={historyError} onRetry={refreshHistory} className="mb-4" /> : null}

        {historyLoading ? (
          <div className="space-y-4">
            <ListSkeleton rows={3} />
          </div>
        ) : showWelcome ? (
          <div className="animate-fade-in flex flex-col items-center px-2 py-6 text-center sm:py-10">
            <div className="flex size-16 items-center justify-center rounded-2xl bg-primary/12 text-primary">
              <Bot className="size-8" />
            </div>
            <h2 className="mt-4 text-xl font-bold text-foreground">Halo! Ada yang bisa dibantu?</h2>
            <p className="mt-1.5 max-w-md text-sm leading-relaxed text-muted-foreground">
              Aku bisa membantu mengelola tugas, project, acara, dan catatanmu. Setiap perubahan akan kupresentasikan
              dulu sebagai usulan untuk kamu konfirmasi.
            </p>
            <div className="mt-5 grid w-full gap-2 sm:grid-cols-2">
              {suggestionChips.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  disabled={sending}
                  onClick={() => void handleSend(chip)}
                  className="flex min-h-12 items-center gap-2 rounded-2xl border border-border bg-card px-3.5 py-2.5 text-left text-sm font-medium text-foreground shadow-card transition-colors hover:border-primary/35 hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
                >
                  <Sparkles className="size-4 shrink-0 text-primary" />
                  <span>{chip}</span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {messages.map((message, messageIndex) => {
              const proposal = proposals[message.id]
              if (message.role === "user") {
                return (
                  <div key={message.id} className={cn("animate-fade-in transition-opacity motion-reduce:transition-none", editMode?.messageId === message.id && "opacity-45")}>
                    <ChatMessageBubble
                      id={message.id}
                      role="user"
                      text={message.text}
                      createdAt={message.createdAt}
                      canEdit={!message.local}
                      editDisabled={sending}
                      onEdit={handleEditMessage}
                    />
                  </div>
                )
              }

              const items: ProposalItem[] = proposal
                ? proposal.actions.map((action) => ({ action, view: describeAction(action) }))
                : []
              const groups = groupProposalItems(items)
              const noteOffer = offers[message.id]
              const isActiveOffer = activeOfferId === message.id

              return (
                <div key={message.id} className="animate-fade-in min-w-0 space-y-2">
                  <ChatMessageBubble
                    id={message.id}
                    role="assistant"
                    text={message.text}
                    createdAt={message.createdAt}
                    sources={message.sources}
                    feedback={message.feedback}
                    noteSaved={message.noteSaved || noteOffer?.status === "saved"}
                    canSave={!message.local && !proposal && Boolean(messages[messageIndex - 1]?.role === "user")}
                    savingNote={noteOffer?.status === "saving"}
                    feedbackSaving={feedbackSaving[message.id] === true}
                    speaking={speakingMessageId === message.id}
                    onSave={handleSaveNote}
                    onFeedback={handleFeedback}
                    onSpeak={handleSpeak}
                  />

                    {noteOffer?.searchEntryPoint ? (
                      <iframe
                        title="Saran pencarian Google"
                        srcDoc={noteOffer.searchEntryPoint}
                        sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"
                        referrerPolicy="no-referrer"
                        scrolling="no"
                        className="h-20 w-full max-w-xl rounded-xl border-0 bg-transparent"
                      />
                    ) : null}

                    {noteOffer && isActiveOffer ? (
                      noteOffer.status === "saved" ? (
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-2.5 py-1 font-semibold text-primary">
                            <Check className="size-3.5" />
                            Tersimpan di Catatan
                          </span>
                          <Link
                            href="/notes"
                            className="font-medium text-primary underline underline-offset-2 hover:text-primary/80"
                          >
                            Buka catatan
                          </Link>
                        </div>
                      ) : noteOffer.status === "dismissed" ? (
                        <p className="text-2xs text-muted-foreground">Tidak disimpan</p>
                      ) : (
                        <div className="rounded-2xl border border-border bg-card/70 p-2.5 shadow-card sm:max-w-lg">
                          <p className="text-xs text-muted-foreground">Simpan jawaban ini ke Catatan?</p>
                          {noteOffer.status === "error" && noteOffer.error ? (
                            <p role="alert" className="mt-1.5 text-xs text-destructive">
                              {noteOffer.error}
                            </p>
                          ) : null}
                          <div className="mt-2 flex flex-wrap gap-2">
                            <Button
                              type="button"
                              size="sm"
                              className="rounded-xl"
                              disabled={noteOffer.status === "saving"}
                              onClick={() => void handleSaveNote(message.id)}
                            >
                              {noteOffer.status === "saving" ? (
                                <Loader2 className="size-4 animate-spin" />
                              ) : (
                                <StickyNote className="size-4" />
                              )}
                              {noteOffer.status === "saving" ? "Menyimpan..." : "Simpan ke Catatan"}
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="rounded-xl"
                              disabled={noteOffer.status === "saving"}
                              onClick={() => handleDismissNote(message.id)}
                            >
                              Tidak usah
                            </Button>
                          </div>
                        </div>
                      )
                    ) : null}

                    {proposal && items.length > 0 ? (
                      <div
                        data-proposal-id={message.id}
                        className="animate-pop scroll-mb-4 rounded-2xl border border-primary/30 bg-primary/5 p-3 shadow-card sm:max-w-lg"
                      >
                        <div className="flex items-start gap-2">
                          <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary">
                            <Sparkles className="size-4" />
                          </span>
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-foreground">Usulan perubahan</p>
                            <p className="text-xs text-muted-foreground">
                              Belum ada data yang diubah. Tinjau ringkasan ini lalu pilih Terapkan atau Batal.
                            </p>
                          </div>
                        </div>

                        <div className="scrollbar-thin mt-3 max-h-60 space-y-3 overflow-y-auto overscroll-contain pr-1">
                          {groups.map((group) => (
                            <section key={group.key} aria-label={`Usulan ${group.label}`}>
                              <p className="mb-1.5 flex items-center gap-1.5 text-2xs font-bold uppercase tracking-wide text-muted-foreground">
                                {group.label}
                                <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
                                  {group.items.length}
                                </span>
                              </p>
                              <ul className="space-y-2">
                                {group.items.map((item, index) => (
                                  <li
                                    key={`${message.id}-${group.key}-${index}`}
                                    className="flex items-start gap-2.5 rounded-xl border border-border bg-card p-2.5"
                                  >
                                    <span
                                      className={cn(
                                        "mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg",
                                        item.view.kind === "delete"
                                          ? "bg-destructive/12 text-destructive"
                                          : item.view.kind === "update"
                                            ? "bg-info/12 text-info"
                                            : "bg-primary/12 text-primary",
                                      )}
                                    >
                                      <ActionIcon kind={item.view.kind} />
                                    </span>
                                    <div className="min-w-0 flex-1">
                                      <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                                        {item.view.title}
                                      </p>
                                      <p className="mt-0.5 break-words text-sm text-foreground">{item.view.detail}</p>
                                    </div>
                                  </li>
                                ))}
                              </ul>
                            </section>
                          ))}
                        </div>

                        <div className="mt-3 flex flex-col-reverse gap-2 border-t border-border/60 pt-3 sm:flex-row sm:justify-end">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="rounded-xl"
                            disabled={proposal.applying}
                            onClick={() => handleCancel(message.id)}
                          >
                            <X className="size-4" />
                            Batal
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            className="rounded-xl"
                            disabled={proposal.applying}
                            onClick={() => void handleApply(message.id, proposal.actions)}
                          >
                            {proposal.applying ? (
                              <Loader2 className="size-4 animate-spin" />
                            ) : (
                              <Check className="size-4" />
                            )}
                            {proposal.applying ? "Menerapkan..." : `Terapkan (${items.length})`}
                          </Button>
                        </div>
                      </div>
                    ) : null}
                </div>
              )
            })}
          </div>
        )}

        {sending ? (
          <div className="animate-fade-in flex items-start gap-2" role="status" aria-label="Asisten AI sedang mengetik">
            <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/12 text-primary">
              <Bot className="size-4" />
            </span>
            <div className="flex items-center gap-1.5 rounded-2xl rounded-tl-md border border-border bg-card px-4 py-3.5 shadow-card">
              <span className="typing-dot size-2 rounded-full bg-muted-foreground" />
              <span className="typing-dot size-2 rounded-full bg-muted-foreground" />
              <span className="typing-dot size-2 rounded-full bg-muted-foreground" />
              <span className="ml-1 text-xs text-muted-foreground">Asisten AI sedang mengetik...</span>
            </div>
          </div>
        ) : null}

        {sendError ? (
          <div className="animate-fade-in flex items-start gap-2" role="alert">
            <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-destructive/12 text-destructive">
              <AlertCircle className="size-4" />
            </span>
            <div className="min-w-0 flex-1 rounded-2xl rounded-tl-md border border-destructive/30 bg-destructive/5 p-3">
              <p className="text-sm font-medium text-destructive">{sendError}</p>
              {failedMessage ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="mt-2 rounded-xl"
                  disabled={sending}
                  onClick={() => void requestAssistant(failedMessage)}
                >
                  <RefreshCw className="size-4" />
                  Coba lagi
                </Button>
              ) : null}
            </div>
          </div>
        ) : null}

        </div>

        {showJumpButton ? (
          <button
            type="button"
            onClick={() => {
              shouldStickToBottomRef.current = true
              setShowJumpButton(false)
              scrollToBottom("smooth")
            }}
            aria-label="Gulir ke pesan terbaru"
            className="animate-fade-in absolute bottom-3 left-1/2 z-10 flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground shadow-pop transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ArrowDown className="size-3.5" />
            Pesan terbaru
          </button>
        ) : null}
      </div>

      <div className="shrink-0 border-t border-border/70 bg-background/95 px-4 pb-3 pt-3 backdrop-blur supports-[backdrop-filter]:bg-background/85 sm:px-6 lg:px-4">
        {editMode ? (
          <div className="mb-2 flex items-start gap-2 rounded-xl border border-primary/25 bg-primary/5 px-3 py-2">
            <Pencil className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-foreground">Mengedit pesan</p>
              {hasAppliedAfterEdit ? (
                <p className="mt-0.5 text-2xs leading-relaxed text-muted-foreground">
                  Perubahan data yang sudah diterapkan tidak ikut dibatalkan.
                </p>
              ) : null}
            </div>
            <button type="button" aria-label="Batal mengedit" title="Batal mengedit" onClick={cancelEdit} className="flex size-9 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
              <X className="size-4" />
            </button>
          </div>
        ) : null}
        <form
          onSubmit={(event) => {
            event.preventDefault()
            void handleSend()
          }}
          className="flex items-end gap-2"
        >
          <label htmlFor="chat-input" className="sr-only">
            Pesan untuk Asisten AI
          </label>
          <Textarea
            id="chat-input"
            ref={textareaRef}
            value={input}
            onChange={(event) => setInput(event.target.value.slice(0, MAX_MESSAGE_LENGTH))}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault()
                void handleSend()
              }
            }}
            placeholder="Tulis pesan untuk Asisten AI..."
            rows={1}
            maxLength={MAX_MESSAGE_LENGTH}
            className="max-h-32 min-h-11 flex-1 resize-none rounded-2xl py-2.5 focus-visible:border-primary/40 focus-visible:ring-2 focus-visible:ring-primary/25"
            disabled={historyLoading}
          />
          <Button
            type="submit"
            size="icon"
            aria-label="Kirim pesan"
            disabled={!input.trim() || sending || historyLoading}
            className="shrink-0 rounded-full"
          >
            {sending ? <Loader2 className="size-5 animate-spin" /> : <Send className="size-5" />}
          </Button>
        </form>
        <p
          className="mt-1.5 truncate px-1 text-2xs leading-relaxed text-muted-foreground"
          title="Asisten AI bisa keliru. Periksa usulan sebelum menerapkan, dan jangan pernah mengirim credential atau API key."
        >
          AI bisa keliru. Periksa usulan sebelum menerapkan.
        </p>
      </div>
    </div>
  )
}
