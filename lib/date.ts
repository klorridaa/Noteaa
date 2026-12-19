export const JAKARTA_TIME_ZONE = "Asia/Jakarta"

const WEEKDAYS_ID = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"] as const
const MONTHS_ID = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
] as const

function pad(value: number) {
  return String(value).padStart(2, "0")
}

function isClient() {
  return typeof window !== "undefined"
}

export type DateKeyParts = { year: number; month: number; day: number }

export function parseDateKey(value: string): DateKeyParts | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  const check = new Date(Date.UTC(year, month - 1, day))
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null
  }
  return { year, month, day }
}

export function isValidDateKey(value: unknown): value is string {
  return typeof value === "string" && parseDateKey(value) !== null
}

/**
 * Returns a YYYY-MM-DD key in Asia/Jakarta while running on the server and in
 * the device's local time zone in the browser.
 */
export function getDateKey(date: Date = new Date(), timeZone?: string): string {
  const zone = timeZone ?? (isClient() ? undefined : JAKARTA_TIME_ZONE)
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(date)
    const year = parts.find((part) => part.type === "year")?.value
    const month = parts.find((part) => part.type === "month")?.value
    const day = parts.find((part) => part.type === "day")?.value
    if (year && month && day) return `${year}-${month}-${day}`
  } catch {
    // Fall through to local date parts when the browser rejects a time zone.
  }
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export function todayKey(date: Date = new Date()): string {
  return getDateKey(date)
}

export function timestampToDateKey(timestamp: number | null | undefined): string | null {
  if (typeof timestamp !== "number" || !Number.isFinite(timestamp)) return null
  return getDateKey(new Date(timestamp))
}

export function dateKeyToUtcDate(key: string): Date | null {
  const parts = parseDateKey(key)
  if (!parts) return null
  return new Date(Date.UTC(parts.year, parts.month - 1, parts.day, 12))
}

export function addDaysToKey(key: string, days: number): string {
  const date = dateKeyToUtcDate(key)
  if (!date) return key
  const shifted = new Date(date.getTime() + days * 86_400_000)
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}`
}

export function diffInDays(fromKey: string, toKey: string): number | null {
  const from = dateKeyToUtcDate(fromKey)
  const to = dateKeyToUtcDate(toKey)
  if (!from || !to) return null
  return Math.round((to.getTime() - from.getTime()) / 86_400_000)
}

export function getWeekdayNameId(key: string): string {
  const date = dateKeyToUtcDate(key)
  if (!date) return ""
  const names = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"]
  return names[date.getUTCDay()] ?? WEEKDAYS_ID[date.getUTCDay()]
}

export function getWeekdayShortId(key: string): string {
  const date = dateKeyToUtcDate(key)
  if (!date) return ""
  const short = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"]
  return short[date.getUTCDay()] ?? ""
}

export function getMonthNameId(monthIndex: number): string {
  return MONTHS_ID[((monthIndex % 12) + 12) % 12]
}

function toLocalDate(key: string): Date | null {
  const parts = parseDateKey(key)
  if (!parts) return null
  return new Date(parts.year, parts.month - 1, parts.day, 12)
}

export function formatDateId(key: string, style: "short" | "medium" | "long" | "weekday" = "short"): string {
  const date = toLocalDate(key)
  if (!date) return key
  switch (style) {
    case "medium":
      return new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short" }).format(date)
    case "long":
      return new Intl.DateTimeFormat("id-ID", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
      }).format(date)
    case "weekday":
      return new Intl.DateTimeFormat("id-ID", { weekday: "long" }).format(date)
    case "short":
    default:
      return new Intl.DateTimeFormat("id-ID", {
        day: "numeric",
        month: "short",
        year: "numeric",
      }).format(date)
  }
}

export function formatMonthLabelId(monthKey: string): string {
  const parts = /^(\d{4})-(\d{2})$/.exec(monthKey)
  if (!parts) return monthKey
  const year = Number(parts[1])
  const month = Number(parts[2])
  return `${getMonthNameId(month - 1)} ${year}`
}

export function formatRelativeDateId(key: string, today: string): string {
  const diff = diffInDays(today, key)
  if (diff === null) return key
  if (diff === 0) return "Hari ini"
  if (diff === 1) return "Besok"
  if (diff === 2) return "Lusa"
  if (diff === -1) return "Kemarin"
  return formatDateId(key, "short")
}

export function formatTimeId(time: string): string {
  const trimmed = time.trim()
  if (!trimmed) return "Tanpa waktu"
  return trimmed.replace(":", ".")
}

export function getMonthKeyFromDateKey(key: string): string {
  const parts = parseDateKey(key)
  if (!parts) return key.slice(0, 7)
  return `${parts.year}-${pad(parts.month)}`
}

export function shiftMonthKey(monthKey: string, amount: number): string {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey)
  if (!match) return monthKey
  const date = new Date(Number(match[1]), Number(match[2]) - 1 + amount, 1)
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}`
}

export function getMonthLabelFromKey(monthKey: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey)
  if (!match) return monthKey
  const date = new Date(Number(match[1]), Number(match[2]) - 1, 1)
  return new Intl.DateTimeFormat("id-ID", { month: "long", year: "numeric" }).format(date)
}

export type CalendarCell = {
  key: string
  day: number
  inCurrentMonth: boolean
}

/** Monday-first calendar grid that fills every cell, including adjacent months. */
export function getMonthGrid(monthKey: string): CalendarCell[] {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey)
  if (!match) return []
  const year = Number(match[1])
  const month = Number(match[2]) - 1
  const first = new Date(year, month, 1, 12)
  const daysInMonth = new Date(year, month + 1, 0).getDate()
  const offset = (first.getDay() + 6) % 7
  const totalCells = Math.ceil((offset + daysInMonth) / 7) * 7
  const cells: CalendarCell[] = []
  const start = new Date(year, month, 1 - offset, 12)
  for (let index = 0; index < totalCells; index += 1) {
    const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + index, 12)
    cells.push({
      key: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
      day: date.getDate(),
      inCurrentMonth: date.getMonth() === month,
    })
  }
  return cells
}

export type PromptDateRow = { key: string; weekday: string; note?: string }

/** Today in Asia/Jakarta plus the following 14 days, for the server-side AI prompt. */
export function getPromptDateContext(now: Date = new Date()): {
  today: string
  todayName: string
  rows: PromptDateRow[]
} {
  const today = getDateKey(now, JAKARTA_TIME_ZONE)
  const rows: PromptDateRow[] = Array.from({ length: 15 }, (_, index) => {
    const key = addDaysToKey(today, index)
    return {
      key,
      weekday: getWeekdayNameId(key),
      note: index === 0 ? "hari ini" : index === 1 ? "besok" : index === 2 ? "lusa" : undefined,
    }
  })
  return { today, todayName: getWeekdayNameId(today), rows }
}

export function msUntilNextLocalMidnight(now: Date = new Date()): number {
  const next = new Date(now)
  next.setHours(24, 0, 0, 0)
  return Math.max(1_000, next.getTime() - now.getTime() + 500)
}
