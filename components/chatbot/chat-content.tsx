"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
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
  Trash2,
  X,
} from "lucide-react"
import { toast } from "sonner"
import { ErrorState, ListSkeleton } from "@/components/shared/states"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { useUserCollection } from "@/hooks/use-user-collection"
import type { ChatAction } from "@/lib/chat-actions"
import { formatDateId, formatTimeId, isValidDateKey } from "@/lib/date"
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
  local?: boolean
}

const MAX_MESSAGE_LENGTH = 4_000
const SLOW_RESPONSE_MESSAGE = "Asisten sedang lambat, coba lagi"
const ASSISTANT_TIMEOUT_MS = 75_000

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

function formatClock(timestamp: number) {
  if (!Number.isFinite(timestamp)) return ""
  try {
    return new Date(timestamp).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })
  } catch {
    return ""
  }
}

export function ChatContent() {
  const {
    items: storedMessages,
    loading: historyLoading,
    error: historyError,
    refresh: refreshHistory,
    addItem: addMessage,
  } = useUserCollection<ChatRecord>("chatMessages")

  const [input, setInput] = useState("")
  const [sending, setSending] = useState(false)
  const [proposals, setProposals] = useState<Record<string, Proposal>>({})
  const [sendError, setSendError] = useState<string | null>(null)
  const [failedMessage, setFailedMessage] = useState<string | null>(null)
  const [localMessages, setLocalMessages] = useState<UiMessage[]>([])
  const [showJumpButton, setShowJumpButton] = useState(false)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const shouldStickToBottomRef = useRef(true)
  const hasCompletedInitialScrollRef = useRef(false)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const applyingRef = useRef<Set<string>>(new Set())

  const messages: UiMessage[] = useMemo(() => {
    const persisted: UiMessage[] = storedMessages
      .filter(
        (message): message is ChatRecord & { role: "user" | "assistant"; text: string } =>
          (message.role === "user" || message.role === "assistant") && typeof message.text === "string",
      )
      .map((message) => ({
        id: message.id,
        role: message.role,
        text: message.text,
        createdAt: typeof message.createdAt === "number" ? message.createdAt : 0,
      }))
    return [...persisted, ...localMessages].sort((a, b) => a.createdAt - b.createdAt)
  }, [localMessages, storedMessages])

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
        })) as { id?: string } | undefined
        const messageId = created?.id
        if (messageId && actions.length > 0) {
          setProposals((previous) => ({ ...previous, [messageId]: { actions, applying: false } }))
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
      setInput("")
      setSendError(null)
      setSending(true)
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
    [addMessage, input, requestAssistant, scrollToBottom, sending],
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
        body: JSON.stringify({ actions: orderedActions }),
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
            {messages.map((message) => {
              const proposal = proposals[message.id]
              if (message.role === "user") {
                return (
                  <div key={message.id} className="animate-fade-in flex justify-end">
                    <div className="max-w-[85%] sm:max-w-[78%]">
                      <div className="whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-primary px-3.5 py-2.5 text-sm leading-relaxed text-primary-foreground shadow-sm">
                        {message.text}
                      </div>
                      <p className="mt-1 pr-1 text-right text-2xs text-muted-foreground">
                        {formatClock(message.createdAt)}
                      </p>
                    </div>
                  </div>
                )
              }

              const items: ProposalItem[] = proposal
                ? proposal.actions.map((action) => ({ action, view: describeAction(action) }))
                : []
              const groups = groupProposalItems(items)

              return (
                <div key={message.id} className="animate-fade-in flex items-start gap-2">
                  <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/12 text-primary">
                    <Bot className="size-4" />
                  </span>
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="inline-block max-w-full">
                      <div className="whitespace-pre-wrap break-words rounded-2xl rounded-tl-md border border-border bg-card px-3.5 py-2.5 text-sm leading-relaxed text-card-foreground shadow-card">
                        {message.text}
                      </div>
                      <p className="mt-1 pl-1 text-2xs text-muted-foreground">{formatClock(message.createdAt)}</p>
                    </div>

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
