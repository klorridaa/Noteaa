"use client"

import Link from "next/link"
import { Plus } from "lucide-react"
import { cn } from "@/lib/utils"

/**
 * Single contextual add entry point for a page. The destination opens the
 * matching page's own create dialog, so there is no generic quick-add menu.
 */
export function QuickAddFab({
  href,
  label,
  className,
}: {
  href: string
  label: string
  className?: string
}) {
  return (
    <Link
      href={href}
      aria-label={label}
      title={label}
      className={cn(
        "bottom-mobile-fab fixed right-4 z-30 flex size-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-pop transition-transform hover:scale-105 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background active:scale-95 lg:right-6",
        className,
      )}
    >
      <Plus className="size-6" />
    </Link>
  )
}
