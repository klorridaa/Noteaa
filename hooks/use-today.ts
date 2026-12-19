"use client"

import { useEffect, useState } from "react"
import { msUntilNextLocalMidnight, todayKey } from "@/lib/date"

/**
 * Today's date key in the device time zone. Starts as null so server-prerendered
 * markup never bakes in a build-time date, then updates at local midnight.
 */
export function useTodayKey(): string | null {
  const [today, setToday] = useState<string | null>(null)

  useEffect(() => {
    let timer: number | undefined

    const update = () => {
      const now = new Date()
      setToday(todayKey(now))
      timer = window.setTimeout(update, msUntilNextLocalMidnight(now))
    }

    update()
    return () => {
      if (timer !== undefined) window.clearTimeout(timer)
    }
  }, [])

  return today
}
