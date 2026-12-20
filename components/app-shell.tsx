"use client"

import { useEffect, useState, type ReactNode } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { UserButton, useUser } from "@clerk/nextjs"
import {
  BarChart3,
  Bot,
  CalendarDays,
  CheckSquare,
  ChevronRight,
  CircleHelp,
  FolderKanban,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  StickyNote,
  type LucideIcon,
} from "lucide-react"
import { CommandPalette } from "@/components/command-palette"
import { DailyReminderBell } from "@/components/daily-reminder-bell"
import { QuickAddFab } from "@/components/quick-add"
import { Toaster } from "@/components/ui/sonner"
import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { cn } from "@/lib/utils"

type NavItem = { href: string; label: string; icon: LucideIcon; shortLabel?: string }

const mainNav: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/tasks", label: "Tugas", icon: CheckSquare },
  { href: "/calendar", label: "Kalender", icon: CalendarDays },
  { href: "/notes", label: "Catatan", icon: StickyNote },
  { href: "/chatbot", label: "Asisten AI", icon: Bot },
]

const secondaryNav: NavItem[] = [
  { href: "/project", label: "Project", icon: FolderKanban },
  { href: "/analytics", label: "Analytics", icon: BarChart3 },
  { href: "/settings", label: "Pengaturan", icon: Settings },
  { href: "/help", label: "Bantuan", icon: CircleHelp },
]

const bottomNav: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/tasks", label: "Tugas", icon: CheckSquare },
  { href: "/calendar", label: "Kalender", icon: CalendarDays },
  { href: "/notes", label: "Catatan", icon: StickyNote },
  { href: "/chatbot", label: "Asisten AI", icon: Bot },
]

const addActions: Record<string, { href: string; label: string }> = {
  "/": { href: "/tasks?new=1", label: "Tambah tugas" },
  "/dashboard": { href: "/tasks?new=1", label: "Tambah tugas" },
  "/tasks": { href: "/tasks?new=1", label: "Tambah tugas" },
  "/calendar": { href: "/calendar?new=1", label: "Tambah acara" },
  "/notes": { href: "/notes?new=1", label: "Tambah catatan" },
  "/project": { href: "/project?new=1", label: "Tambah project" },
  "/analytics": { href: "/tasks?new=1", label: "Tambah tugas" },
}

const pageMeta: Record<string, { title: string; description: string }> = {
  "/dashboard": { title: "Dashboard", description: "Ringkasan tugas, acara, dan progresmu hari ini." },
  "/": { title: "Dashboard", description: "Ringkasan tugas, acara, dan progresmu hari ini." },
  "/tasks": { title: "Tugas", description: "Kelola tugas, prioritas, dan tenggat waktumu." },
  "/calendar": { title: "Kalender", description: "Atur jadwal dan acara dalam satu tampilan bulan." },
  "/notes": { title: "Catatan", description: "Simpan ide dan catatan penting dengan rapi." },
  "/chatbot": { title: "Asisten AI", description: "Tanya, buat, atau ubah data Noteaa lewat percakapan." },
  "/project": { title: "Project", description: "Pantau progres setiap project dari tugas terkait." },
  "/analytics": { title: "Analytics", description: "Lihat pola aktivitas dan produktivitasmu." },
  "/settings": { title: "Pengaturan", description: "Atur akun dan notifikasi Noteaa." },
  "/help": { title: "Bantuan", description: "Temukan jawaban atas pertanyaan umum tentang Noteaa." },
  "/logout": { title: "Keluar", description: "Keluar dari akun Noteaa." },
}

function isActivePath(pathname: string, href: string) {
  if (href === "/dashboard") return pathname === "/" || pathname === "/dashboard"
  return pathname === href || pathname.startsWith(`${href}/`)
}

function UserSummary({ compact = false }: { compact?: boolean }) {
  const { user, isLoaded } = useUser()
  const displayName = user?.fullName || user?.username || "Pengguna"
  const email = user?.primaryEmailAddress?.emailAddress || ""

  if (compact) {
    return (
      <div className="flex justify-center">
        <UserButton />
      </div>
    )
  }

  return (
    <div className="flex min-w-0 items-center gap-2.5 rounded-2xl bg-sidebar-accent/70 p-2.5">
      <UserButton />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-sidebar-foreground">
          {isLoaded ? displayName : "Memuat akun..."}
        </p>
        <p className="truncate text-xs text-muted-foreground">{isLoaded ? email : ""}</p>
      </div>
    </div>
  )
}

function Sidebar({
  collapsed,
  onToggle,
}: {
  collapsed: boolean
  onToggle: () => void
}) {
  const pathname = usePathname()

  return (
    <aside
      aria-label="Navigasi samping"
      className={cn(
        "fixed inset-y-0 left-0 z-40 hidden flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-[width] duration-200 lg:flex",
        collapsed ? "w-[76px]" : "w-[268px]",
      )}
    >
      <div className={cn("flex h-16 items-center gap-2 px-4", collapsed && "justify-center px-2")}>
        <Link
          href="/dashboard"
          aria-label="Noteaa — ke Dashboard"
          className="flex min-w-0 items-center gap-2.5 rounded-xl focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
            <StickyNote className="size-5" />
          </span>
          {!collapsed ? <span className="text-lg font-extrabold tracking-tight">Noteaa</span> : null}
        </Link>
        {!collapsed ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onToggle}
            aria-label="Ciutkan sidebar"
            className="ml-auto rounded-xl"
          >
            <PanelLeftClose className="size-5" />
          </Button>
        ) : null}
      </div>

      {collapsed ? (
        <div className="px-3 pb-1">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onToggle}
            aria-label="Perluas sidebar"
            className="w-full rounded-xl"
          >
            <PanelLeftOpen className="size-5" />
          </Button>
        </div>
      ) : null}

      <nav className="scrollbar-thin flex-1 overflow-y-auto px-3 pb-4 pt-2">
        {!collapsed ? (
          <p className="px-3 pb-2 text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
            Menu
          </p>
        ) : null}
        <div className="space-y-1">
          {mainNav.map((item) => {
            const active = isActivePath(pathname, item.href)
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                title={collapsed ? item.label : undefined}
                className={cn(
                  "flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                  collapsed && "justify-center px-0",
                  active
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
                )}
              >
                <item.icon className="size-5 shrink-0" />
                {!collapsed ? <span className="truncate">{item.label}</span> : null}
              </Link>
            )
          })}
        </div>

        {!collapsed ? (
          <p className="px-3 pb-2 pt-5 text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
            Lainnya
          </p>
        ) : (
          <div className="mx-auto my-3 h-px w-8 bg-sidebar-border" />
        )}
        <div className="space-y-1">
          {secondaryNav.map((item) => {
            const active = isActivePath(pathname, item.href)
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                title={collapsed ? item.label : undefined}
                className={cn(
                  "flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                  collapsed && "justify-center px-0",
                  active
                    ? "bg-sidebar-accent text-sidebar-accent-foreground font-semibold"
                    : "text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
                )}
              >
                <item.icon className="size-5 shrink-0" />
                {!collapsed ? <span className="truncate">{item.label}</span> : null}
              </Link>
            )
          })}
          <Link
            href="/logout"
            aria-current={pathname === "/logout" ? "page" : undefined}
            title={collapsed ? "Keluar" : undefined}
            className={cn(
              "flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium text-destructive transition-colors hover:bg-destructive/10 focus-visible:ring-2 focus-visible:ring-ring",
              collapsed && "justify-center px-0",
            )}
          >
            <LogOut className="size-5 shrink-0" />
            {!collapsed ? <span className="truncate">Keluar</span> : null}
          </Link>
        </div>
      </nav>

      <div className="border-t border-sidebar-border p-3">
        <UserSummary compact={collapsed} />
      </div>
    </aside>
  )
}

function MoreSheet({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { user, isLoaded } = useUser()
  const displayName = user?.fullName || user?.username || "Pengguna"
  const email = user?.primaryEmailAddress?.emailAddress || ""
  const initials = displayName
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase()

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        className="max-h-[88dvh] gap-0 overflow-y-auto rounded-t-3xl border-border bg-card p-0 pb-safe"
      >
        <SheetHeader className="px-5 pb-3 pt-5 text-left">
          <SheetTitle className="text-lg font-bold">Menu lainnya</SheetTitle>
          <SheetDescription>Kelola project, analitik, pengaturan, dan akunmu.</SheetDescription>
        </SheetHeader>

        <div className="mx-5 mb-4 flex items-center gap-3 rounded-2xl border border-border bg-background p-3">
          <UserButton />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-foreground">
              {isLoaded ? displayName : "Memuat akun..."}
            </p>
            <p className="truncate text-xs text-muted-foreground">{isLoaded ? email : ""}</p>
          </div>
          {!isLoaded ? (
            <span className="flex size-10 items-center justify-center rounded-full bg-muted text-xs font-semibold text-muted-foreground">
              {initials || "..."}
            </span>
          ) : null}
        </div>

        <nav aria-label="Menu lainnya" className="px-3 pb-4">
          <div className="space-y-1">
            {secondaryNav.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => onOpenChange(false)}
                className="flex min-h-14 items-center gap-3 rounded-2xl px-3 text-sm font-medium text-foreground transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <item.icon className="size-5" />
                </span>
                <span className="flex-1">{item.label}</span>
                <ChevronRight className="size-4 text-muted-foreground" />
              </Link>
            ))}
            <Link
              href="/logout"
              onClick={() => onOpenChange(false)}
              className="flex min-h-14 items-center gap-3 rounded-2xl px-3 text-sm font-medium text-destructive transition-colors hover:bg-destructive/10 focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
                <LogOut className="size-5" />
              </span>
              <span className="flex-1">Keluar</span>
              <ChevronRight className="size-4 text-destructive/70" />
            </Link>
          </div>
        </nav>
      </SheetContent>
    </Sheet>
  )
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname()
  const meta = pageMeta[pathname] ?? { title: "Noteaa", description: "Catatan, tugas, dan asisten AI." }
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)

  useEffect(() => {
    try {
      setSidebarCollapsed(window.localStorage.getItem("noteaa:sidebar-collapsed") === "1")
    } catch {
      // Ignore unavailable storage.
    }
  }, [])

  function toggleSidebar() {
    setSidebarCollapsed((previous) => {
      const next = !previous
      try {
        window.localStorage.setItem("noteaa:sidebar-collapsed", next ? "1" : "0")
      } catch {
        // Ignore unavailable storage.
      }
      return next
    })
  }

  const moreActive =
    moreOpen || ["/project", "/analytics", "/settings", "/help", "/logout"].some((href) => isActivePath(pathname, href))
  const isChat = pathname === "/chatbot"
  const addAction = addActions[pathname]

  return (
    <div className={cn("bg-background", isChat ? "h-dvh overflow-hidden" : "min-h-dvh")}>
      <a
        href="#konten"
        className="sr-only z-[60] rounded-xl bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
      >
        Lewati ke konten
      </a>

      <Sidebar collapsed={sidebarCollapsed} onToggle={toggleSidebar} />

      <div
        className={cn(
          "flex flex-col transition-[padding-left] duration-200",
          isChat ? "h-dvh" : "min-h-dvh",
          sidebarCollapsed ? "lg:pl-[76px]" : "lg:pl-[268px]",
        )}
      >
        <header className="sticky top-0 z-30 shrink-0 border-b border-border/70 bg-background/85 backdrop-blur-md supports-[backdrop-filter]:bg-background/75">
          <div className="mx-auto flex w-full max-w-6xl items-center gap-2 px-4 py-2.5 sm:gap-3 sm:px-6 lg:px-8">
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-lg font-bold leading-tight text-foreground sm:text-xl">
                {meta.title}
              </h1>
              <p className="line-clamp-2 text-[11px] leading-snug text-muted-foreground sm:text-sm">{meta.description}</p>
            </div>

            <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Buka pencarian"
                onClick={() => setSearchOpen(true)}
                className="rounded-xl sm:hidden"
              >
                <Search className="size-5" />
              </Button>
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                className="hidden h-11 items-center gap-2 rounded-xl border border-border bg-card px-3 text-sm text-muted-foreground shadow-xs transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring sm:flex sm:w-44 md:w-64"
              >
                <Search className="size-4 shrink-0" />
                <span className="flex-1 truncate text-left">Cari...</span>
                <kbd className="hidden rounded-md border border-border bg-muted px-1.5 py-0.5 text-2xs font-semibold text-muted-foreground md:inline">
                  Ctrl K
                </kbd>
              </button>

              <DailyReminderBell />

              <div className="flex h-11 w-10 items-center justify-center lg:hidden">
                <UserButton />
              </div>
            </div>
          </div>
        </header>

        <main
          id="konten"
          className={cn(
            "mx-auto w-full max-w-6xl flex-1",
            isChat
              ? "flex min-h-0 flex-col px-0 pb-[calc(4rem+env(safe-area-inset-bottom))] pt-0 lg:px-8 lg:pb-4 lg:pt-4"
              : "px-4 min-h-[calc(100dvh-4rem)] pb-[calc(8.5rem+env(safe-area-inset-bottom))] pt-4 sm:px-6 sm:pt-6 lg:px-8 lg:pb-24 lg:pt-8",
          )}
        >
          {children}
        </main>
      </div>

      <nav
        aria-label="Navigasi utama"
        className="bottom-nav-safe fixed inset-x-0 bottom-0 z-40 border-t border-border/80 bg-card/95 backdrop-blur-md lg:hidden"
      >
        <div className="mx-auto grid h-16 max-w-xl grid-cols-6 px-1">
          {bottomNav.map((item) => {
            const active = isActivePath(pathname, item.href)
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative flex h-16 min-w-0 flex-col items-center justify-center gap-1 px-1 text-[9px] font-medium leading-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring min-[380px]:text-[10px]",
                  active ? "font-semibold text-primary" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {active ? (
                  <span className="absolute top-0 h-0.5 w-8 rounded-full bg-primary" aria-hidden="true" />
                ) : null}
                <span
                  className={cn(
                    "flex h-7 w-10 items-center justify-center rounded-full transition-colors",
                    active ? "bg-primary text-primary-foreground shadow-sm" : "bg-transparent",
                  )}
                >
                  <item.icon className="size-5" />
                </span>
                <span className="w-full whitespace-nowrap text-center">
                  {item.label}
                </span>
              </Link>
            )
          })}
          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            aria-expanded={moreOpen}
            aria-haspopup="dialog"
            className={cn(
              "relative flex h-16 min-w-0 flex-col items-center justify-center gap-1 px-1 text-[9px] font-medium leading-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring min-[380px]:text-[10px]",
              moreActive ? "font-semibold text-primary" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {moreActive ? (
              <span className="absolute top-0 h-0.5 w-8 rounded-full bg-primary" aria-hidden="true" />
            ) : null}
            <span
              className={cn(
                "flex h-7 w-10 items-center justify-center rounded-full transition-colors",
                moreActive ? "bg-primary text-primary-foreground shadow-sm" : "bg-transparent",
              )}
            >
              <Menu className="size-5" />
            </span>
            <span className="w-full whitespace-nowrap text-center">Lainnya</span>
          </button>
        </div>
      </nav>

      {addAction && !isChat ? <QuickAddFab href={addAction.href} label={addAction.label} /> : null}

      <MoreSheet open={moreOpen} onOpenChange={setMoreOpen} />
      <CommandPalette open={searchOpen} onOpenChange={setSearchOpen} />
      <Toaster position="top-center" />
    </div>
  )
}
