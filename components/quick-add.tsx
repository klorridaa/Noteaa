"use client"

import { useRouter } from "next/navigation"
import { CalendarDays, CheckSquare, ChevronRight, Plus, StickyNote } from "lucide-react"
import { ResponsiveDialog } from "@/components/shared/responsive-dialog"
import { Button } from "@/components/ui/button"

const quickActions = [
  {
    href: "/tasks?new=1",
    label: "Tambah tugas",
    description: "Catat pekerjaan, prioritas, dan tenggat waktu.",
    icon: CheckSquare,
    tone: "bg-primary/12 text-primary",
  },
  {
    href: "/notes?new=1",
    label: "Tambah catatan",
    description: "Simpan ide, ringkasan rapat, atau pengingat.",
    icon: StickyNote,
    tone: "bg-warning/20 text-warning-foreground",
  },
  {
    href: "/calendar?new=1",
    label: "Tambah acara",
    description: "Jadwalkan acara di kalender kamu.",
    icon: CalendarDays,
    tone: "bg-info/15 text-info",
  },
]

export function QuickAddDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const router = useRouter()

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Tambah cepat"
      description="Pilih apa yang ingin kamu buat."
    >
      <div className="space-y-2.5">
        {quickActions.map((action) => (
          <button
            key={action.href}
            type="button"
            onClick={() => {
              onOpenChange(false)
              router.push(action.href)
            }}
            className="flex min-h-16 w-full items-center gap-3 rounded-2xl border border-border bg-background p-3 text-left transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className={`flex size-11 shrink-0 items-center justify-center rounded-xl ${action.tone}`}>
              <action.icon className="size-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold text-foreground">{action.label}</span>
              <span className="block text-xs text-muted-foreground">{action.description}</span>
            </span>
            <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
          </button>
        ))}
      </div>
    </ResponsiveDialog>
  )
}

export function QuickAddFab({
  onClick,
  className,
}: {
  onClick: () => void
  className?: string
}) {
  return (
    <Button
      type="button"
      size="icon"
      onClick={onClick}
      aria-label="Tambah cepat tugas, catatan, atau acara"
      className={`fixed bottom-mobile-nav right-4 z-30 size-14 rounded-full shadow-pop ${className ?? ""}`}
    >
      <Plus className="size-6" />
    </Button>
  )
}
