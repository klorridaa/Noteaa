"use client"

import { memo, useCallback, useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react"
import { Check, Copy, Ellipsis, ExternalLink, FileText, Heart, Loader2, MessageSquareQuote, Pencil, ThumbsDown, ThumbsUp, Volume2, X } from "lucide-react"
import { toast } from "sonner"
import { MarkdownAnswer } from "@/components/chatbot/markdown-answer"
import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { getSafeHttpUrl, sourceLabel, type ChatSource } from "@/lib/chat-lookup"
import { formatDateId } from "@/lib/date"
import { cn } from "@/lib/utils"

type Feedback = "up" | "down" | null

type Props = {
  id: string
  role: "user" | "assistant"
  text: string
  createdAt: number
  sources?: ChatSource[]
  feedback?: Feedback
  noteSaved?: boolean
  canEdit?: boolean
  editDisabled?: boolean
  canSave?: boolean
  savingNote?: boolean
  speaking?: boolean
  feedbackSaving?: boolean
  onEdit?: (id: string, text: string) => void
  onSave?: (id: string) => void
  onFeedback?: (id: string, feedback: Feedback) => void
  onSpeak?: (id: string, text: string) => void
}

function formatMessageTime(timestamp: number) {
  const date = new Date(timestamp)
  if (!Number.isFinite(date.getTime())) return ""
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date())
  const dateKey = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit" }).format(date)
  const time = new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(date)
  return today === dateKey ? time : `${formatDateId(dateKey, "short")}, ${time}`
}

async function copyText(text: string) {
  try {
    if (navigator.clipboard?.writeText && window.isSecureContext) {
      await navigator.clipboard.writeText(text)
    } else {
      const textarea = document.createElement("textarea")
      textarea.value = text
      textarea.setAttribute("readonly", "")
      textarea.style.position = "fixed"
      textarea.style.opacity = "0"
      textarea.style.pointerEvents = "none"
      document.body.appendChild(textarea)
      textarea.select()
      const copied = document.execCommand("copy")
      textarea.remove()
      if (!copied) throw new Error("clipboard unavailable")
    }
    toast.success("Pesan disalin")
    return true
  } catch {
    toast.error("Pesan gagal disalin. Periksa izin clipboard lalu coba lagi.")
    return false
  }
}

function MessageMenuItem({
  label,
  icon,
  onSelect,
  onClose,
  disabled = false,
}: {
  label: string
  icon: ReactNode
  onSelect: () => void
  onClose: () => void
  disabled?: boolean
}) {
  return (
    <button
      role="menuitem"
      type="button"
      disabled={disabled}
      onClick={() => {
        onSelect()
        onClose()
      }}
      className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm text-foreground outline-none transition-colors hover:bg-accent focus-visible:bg-accent disabled:cursor-not-allowed disabled:opacity-55 motion-reduce:transition-none"
    >
      <span className="text-muted-foreground">{icon}</span>
      {label}
    </button>
  )
}

function ChatMessageBubbleComponent({
  id,
  role,
  text,
  createdAt,
  sources = [],
  feedback = null,
  noteSaved = false,
  canEdit = false,
  editDisabled = false,
  canSave = false,
  savingNote = false,
  speaking = false,
  feedbackSaving = false,
  onEdit,
  onSave,
  onFeedback,
  onSpeak,
}: Props) {
  const bubbleRef = useRef<HTMLDivElement | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pointerStartRef = useRef<{ x: number; y: number; pointerId: number } | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const [menu, setMenu] = useState<{ left: number; top: number } | null>(null)
  const [selectedTextOpen, setSelectedTextOpen] = useState(false)
  const [sourcesOpen, setSourcesOpen] = useState(false)
  const [selection, setSelection] = useState("")
  const [canSpeak, setCanSpeak] = useState(false)
  const safeSources = sources.filter((source) => Boolean(getSafeHttpUrl(source.url))).slice(0, 5)
  const isAssistant = role === "assistant"
  const timeLabel = formatMessageTime(createdAt)

  useEffect(() => {
    setCanSpeak("speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined")
  }, [])

  const closeMenu = useCallback(() => {
    setMenu(null)
    window.requestAnimationFrame(() => bubbleRef.current?.focus({ preventScroll: true }))
  }, [])

  const openMenu = useCallback(() => {
    const rect = bubbleRef.current?.getBoundingClientRect()
    if (!rect) return
    const itemCount = 2 + (canEdit ? 1 : 0) + (canSave ? 1 : 0)
    const estimatedHeight = 62 + itemCount * 48
    const menuWidth = Math.min(280, window.innerWidth - 24)
    const margin = 12
    const viewport = window.visualViewport
    const topEdge = Math.max(12, viewport?.offsetTop ?? 0)
    const viewportHeight = viewport?.height ?? window.innerHeight
    const bottomReserved = 84
    const bottomEdge = Math.max(topEdge + 120, viewportHeight - bottomReserved)
    let top = rect.top - estimatedHeight - 8
    if (top < topEdge) top = Math.min(rect.bottom + 8, bottomEdge - estimatedHeight)
    top = Math.max(topEdge, Math.min(top, bottomEdge - estimatedHeight))
    const left = Math.max(margin, Math.min(rect.left, window.innerWidth - menuWidth - margin))
    setMenu({ left, top })
  }, [canEdit, canSave])

  const clearPressTimer = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = null
    pointerStartRef.current = null
  }, [])

  useEffect(() => clearPressTimer, [clearPressTimer])

  useEffect(() => {
    if (!menu) return
    menuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus()
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault()
        closeMenu()
      }
    }
    const onScroll = () => closeMenu()
    window.addEventListener("keydown", onKeyDown)
    document.addEventListener("scroll", onScroll, true)
    return () => {
      window.removeEventListener("keydown", onKeyDown)
      document.removeEventListener("scroll", onScroll, true)
    }
  }, [menu, closeMenu])

  useEffect(() => {
    if (!speaking) return
    return () => {
      if ("speechSynthesis" in window) window.speechSynthesis.cancel()
    }
  }, [speaking])

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || event.pointerType === "mouse") return
    clearPressTimer()
    pointerStartRef.current = { x: event.clientX, y: event.clientY, pointerId: event.pointerId }
    timerRef.current = setTimeout(() => {
      timerRef.current = null
      pointerStartRef.current = null
      openMenu()
      if (typeof navigator !== "undefined" && "vibrate" in navigator) navigator.vibrate?.(16)
    }, 450)
  }

  const onContextMenu = (event: React.MouseEvent<HTMLDivElement>) => {
    event.preventDefault()
    // On desktop, right-click opens menu immediately (no 450ms delay)
    openMenu()
    if (typeof navigator !== "undefined" && "vibrate" in navigator) navigator.vibrate?.(16)
  }

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const start = pointerStartRef.current
    if (!start || start.pointerId !== event.pointerId) return
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 8) clearPressTimer()
  }

  const openSelection = () => {
    setSelection("")
    setSelectedTextOpen(true)
    closeMenu()
  }

  const copySelected = async () => {
    const selected = window.getSelection()?.toString().trim() || selection.trim()
    if (!selected) {
      toast.error("Pilih teks yang ingin disalin terlebih dahulu.")
      return
    }
    await copyText(selected)
  }

  return (
    <>
      <div className={cn("group relative min-w-0", isAssistant ? "flex items-start gap-2" : "flex justify-end")}>
        {isAssistant ? (
          <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/12 text-primary" aria-hidden="true">
            <MessageSquareQuote className="size-4" />
          </span>
        ) : null}
        <div className={cn("min-w-0", isAssistant ? "flex-1" : "max-w-[85%] sm:max-w-[78%]", menu ? "relative z-[61]" : "")}>
          <div className="relative">
            <div
              ref={bubbleRef}
              tabIndex={0}
              aria-label={`${isAssistant ? "Balasan asisten" : "Pesan Anda"}: ${text.slice(0, 120)}`}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={clearPressTimer}
              onPointerCancel={clearPressTimer}
              onContextMenu={onContextMenu}
              onKeyDown={(event) => {
                if ((event.shiftKey && event.key === "F10") || event.key === "ContextMenu") {
                  event.preventDefault()
                  openMenu()
                }
              }}
              className={cn(
                "touch-pan-y select-none [-webkit-touch-callout:none] break-words rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed shadow-card outline-none focus-visible:ring-2 focus-visible:ring-ring",
                isAssistant
                  ? "inline-block max-w-full rounded-tl-md border border-border bg-card text-card-foreground"
                  : "rounded-br-md bg-primary text-primary-foreground",
                menu && "ring-2 ring-primary/60 opacity-85",
              )}
            >
              {isAssistant ? <MarkdownAnswer text={text} /> : <p className="whitespace-pre-wrap">{text}</p>}
            </div>
            <button
              type="button"
              aria-label="Buka menu pesan"
              title="Menu pesan"
              onClick={openMenu}
              className={cn(
                "absolute -top-2 z-10 hidden size-8 items-center justify-center rounded-full border border-border bg-card text-muted-foreground shadow-sm transition hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring md:flex md:opacity-0 md:pointer-events-none md:group-hover:opacity-100 md:group-hover:pointer-events-auto md:focus-visible:opacity-100 md:focus-visible:pointer-events-auto", 
                isAssistant ? "right-1" : "left-1",
              )}
            >
              <Ellipsis className="size-4" />
            </button>
          </div>
          <p className={cn("mt-1 text-2xs text-muted-foreground", isAssistant ? "pl-1" : "pr-1 text-right")}>
            {new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(createdAt))}
          </p>

          {isAssistant ? (
            <div className="mt-1.5 flex min-h-9 flex-wrap items-center gap-1" aria-label="Aksi balasan">
              <ActionButton label="Salin" icon={<Copy className="size-4" />} onClick={() => void copyText(text)} />
              {canSpeak ? (
                <ActionButton
                  label={speaking ? "Hentikan bacaan" : "Bacakan"}
                  icon={speaking ? <X className="size-4" /> : <Volume2 className="size-4" />}
                  active={speaking}
                  onClick={() => onSpeak?.(id, text)}
                />
              ) : null}
              <ActionButton
                label="Suka"
                icon={<ThumbsUp className="size-4" />}
                active={feedback === "up"}
                disabled={feedbackSaving}
                onClick={() => onFeedback?.(id, feedback === "up" ? null : "up")}
              />
              <ActionButton
                label="Tidak suka"
                icon={<ThumbsDown className="size-4" />}
                active={feedback === "down"}
                disabled={feedbackSaving}
                onClick={() => onFeedback?.(id, feedback === "down" ? null : "down")}
              />
              {safeSources.length ? (
                <button
                  type="button"
                  aria-label={`${safeSources.length} sumber`}
                  onClick={() => setSourcesOpen(true)}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <ExternalLink className="size-3.5" /> {safeSources.length} sumber
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      {menu ? (
        <>
          <button
            type="button"
            aria-label="Tutup menu pesan"
            className="fixed inset-0 z-[60] cursor-default bg-black/25 backdrop-blur-[2px] md:bg-transparent md:backdrop-blur-0"
            onClick={closeMenu}
            onWheel={closeMenu}
            onTouchMove={closeMenu}
          />
          <div
            ref={menuRef}
            role="menu"
            aria-label="Menu pesan"
            style={{ left: menu.left, top: menu.top, width: "min(280px, calc(100vw - 24px))" }}
            onKeyDown={(event) => {
              if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return
              event.preventDefault()
              const items = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? [])
              const current = items.indexOf(document.activeElement as HTMLButtonElement)
              const delta = event.key === "ArrowDown" ? 1 : -1
              items[(current + delta + items.length) % items.length]?.focus()
            }}
            className="fixed z-[62] max-h-[min(70vh,420px)] overflow-y-auto rounded-2xl border border-border bg-popover p-2 text-popover-foreground shadow-xl animate-in fade-in-0 zoom-in-95 duration-150 motion-reduce:animate-none motion-reduce:transition-none"
          >
            <div className="px-3 py-2 text-xs font-medium text-muted-foreground">{timeLabel}</div>
            <div className="mx-2 mb-1 border-t border-border/70" />
            <MessageMenuItem label="Salin pesan" icon={<Copy className="size-4" />} onSelect={() => void copyText(text)} onClose={closeMenu} />
            <MessageMenuItem label="Pilih teks" icon={<FileText className="size-4" />} onSelect={openSelection} onClose={closeMenu} />
            {canEdit ? <MessageMenuItem label="Edit" icon={<Pencil className="size-4" />} onSelect={() => onEdit?.(id, text)} onClose={closeMenu} disabled={editDisabled} /> : null}
            {canSave && !noteSaved ? (
              <MessageMenuItem label={savingNote ? "Menyimpan..." : "Simpan ke Catatan"} icon={savingNote ? <Loader2 className="size-4 animate-spin" /> : <Heart className="size-4" />} onSelect={() => onSave?.(id)} onClose={closeMenu} disabled={savingNote} />
            ) : null}
            {canSave && noteSaved ? <MessageMenuItem label="Sudah disimpan" icon={<Check className="size-4" />} onSelect={() => {}} onClose={closeMenu} disabled /> : null}
          </div>
        </>
      ) : null}

      <Sheet open={selectedTextOpen} onOpenChange={setSelectedTextOpen}>
        <SheetContent side="bottom" className="max-h-[80dvh] rounded-t-3xl pb-[max(1rem,env(safe-area-inset-bottom))]">
          <SheetHeader>
            <SheetTitle>Pilih teks</SheetTitle>
            <SheetDescription>Pilih sebagian atau seluruh teks pesan untuk disalin.</SheetDescription>
          </SheetHeader>
          <div
            role="textbox"
            aria-label="Teks pesan yang dapat dipilih"
            aria-multiline="true"
            tabIndex={0}
            onMouseUp={() => setSelection(window.getSelection()?.toString() ?? "")}
            onTouchEnd={() => setSelection(window.getSelection()?.toString() ?? "")}
            onKeyUp={() => setSelection(window.getSelection()?.toString() ?? "")}
            className="mx-4 max-h-[45dvh] overflow-y-auto rounded-xl border border-border bg-card p-3 text-sm leading-relaxed text-foreground select-text"
          >
            {text}
          </div>
          <SheetFooter className="grid grid-cols-2">
            <Button variant="outline" className="min-h-11" onClick={() => setSelectedTextOpen(false)}>Tutup</Button>
            <Button className="min-h-11" onClick={() => void copySelected()}>Salin yang dipilih</Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>

      <Sheet open={sourcesOpen} onOpenChange={setSourcesOpen}>
        <SheetContent side="bottom" className="max-h-[80dvh] rounded-t-3xl pb-[max(1rem,env(safe-area-inset-bottom))]">
          <SheetHeader>
            <SheetTitle>Sumber jawaban</SheetTitle>
            <SheetDescription>{safeSources.length} sumber dari pencarian web.</SheetDescription>
          </SheetHeader>
          <div className="mx-4 max-h-[50dvh] space-y-2 overflow-y-auto">
            {safeSources.map((source) => {
              const href = getSafeHttpUrl(source.url)
              if (!href) return null
              const domain = (() => { try { return new URL(href).hostname.replace(/^www\./i, "") } catch { return "Sumber" } })()
              return (
                <a key={href} href={href} target="_blank" rel="noopener noreferrer" className="flex min-h-14 items-center gap-3 rounded-xl border border-border bg-card p-3 text-sm hover:bg-accent">
                  <span aria-hidden="true" className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/12 text-xs font-bold uppercase text-primary">{domain.slice(0, 1)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium text-foreground">{source.title || sourceLabel(source)}</span>
                    <span className="block truncate text-xs text-muted-foreground">{domain}</span>
                  </span>
                  <ExternalLink className="size-4 shrink-0 text-muted-foreground" />
                </a>
              )
            })}
          </div>
          <SheetFooter>
            <Button variant="outline" className="min-h-11" onClick={() => setSourcesOpen(false)}>Tutup</Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>
    </>
  )
}

function ActionButton({ label, icon, active = false, disabled = false, onClick }: { label: string; icon: ReactNode; active?: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className={cn("flex size-9 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50", active && "bg-primary/10 text-primary")}
    >
      {icon}
    </button>
  )
}

export const ChatMessageBubble = memo(ChatMessageBubbleComponent)
