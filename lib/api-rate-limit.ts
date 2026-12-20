import "server-only"
import { getAdminFirestore } from "@/lib/firebase-admin"
import { addDaysToKey, getDateKey, JAKARTA_TIME_ZONE } from "@/lib/date"

export const DAILY_CHAT_LIMIT = 80
export const DAILY_ACTION_LIMIT = 150

type CounterData = { counts?: Record<string, unknown> }

function nextJakartaMidnight(now: Date) {
  const tomorrow = addDaysToKey(getDateKey(now, JAKARTA_TIME_ZONE), 1)
  return new Date(`${tomorrow}T00:00:00+07:00`).getTime()
}

/** Firestore-backed, transactionally incremented daily counter shared across serverless instances. */
export async function consumeDailyUserLimit(
  userId: string,
  bucket: "chat" | "actions",
  limit: number,
  now = new Date(),
): Promise<{ allowed: boolean; remaining: number; retryAfterSeconds: number }> {
  const dayKey = getDateKey(now, JAKARTA_TIME_ZONE)
  const cutoff = addDaysToKey(dayKey, -7)
  const reference = getAdminFirestore()
    .collection("users")
    .doc(userId)
    .collection("_apiRateLimits")
    .doc(bucket)

  const used = await getAdminFirestore().runTransaction(async (transaction) => {
    const snapshot = await transaction.get(reference)
    const data = (snapshot.data() ?? {}) as CounterData
    const oldCounts = data.counts && typeof data.counts === "object" ? data.counts : {}
    const counts: Record<string, number> = {}
    for (const [key, value] of Object.entries(oldCounts)) {
      if (key >= cutoff && key <= dayKey && Number.isSafeInteger(value) && Number(value) >= 0) {
        counts[key] = Number(value)
      }
    }
    const currentCount = counts[dayKey] ?? 0
    if (currentCount >= limit) return { allowed: false, count: currentCount }
    const count = currentCount + 1
    counts[dayKey] = count
    transaction.set(reference, { counts, updatedAt: now.getTime() })
    return { allowed: true, count }
  })

  const retryAfterSeconds = Math.max(1, Math.ceil((nextJakartaMidnight(now) - now.getTime()) / 1000))
  return {
    allowed: used.allowed,
    remaining: Math.max(0, limit - used.count),
    retryAfterSeconds,
  }
}

export function rateLimitResponse(retryAfterSeconds: number, message: string) {
  return Response.json(
    { error: message },
    {
      status: 429,
      headers: {
        "Cache-Control": "private, no-store",
        "Retry-After": String(retryAfterSeconds),
      },
    },
  )
}
