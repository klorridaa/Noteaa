"use client"

import { useCallback, useEffect, useState } from "react"
import { useAuth } from "@clerk/nextjs"

export type UserDocument = {
  id: string
  [key: string]: unknown
}

type CollectionState<T> = {
  userId: string | null
  items: T[]
  loading: boolean
  error: string | null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

async function readErrorMessage(response: Response, fallback: string) {
  try {
    const body: unknown = await response.json()
    if (isRecord(body) && typeof body.error === "string" && body.error.trim()) {
      return body.error
    }
  } catch {
    // Ignore non-JSON error bodies and use the friendly fallback below.
  }
  return response.status === 401 ? "Sesi login berakhir. Silakan masuk kembali." : fallback
}

async function readResponse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    throw new Error(await readErrorMessage(response, "Data belum bisa dimuat. Silakan coba lagi nanti."))
  }
  return response.json() as Promise<T>
}

export function useUserCollection<T extends UserDocument>(collectionName: string) {
  const { isLoaded, isSignedIn, userId: clerkUserId } = useAuth()
  const userId = clerkUserId ?? null
  const [state, setState] = useState<CollectionState<T>>({
    userId: null,
    items: [],
    loading: true,
    error: null,
  })
  const [reloadNonce, setReloadNonce] = useState(0)

  const reload = useCallback(async () => {
    if (!userId || !isSignedIn) throw new Error("Sesi login berakhir. Silakan masuk kembali.")
    const response = await fetch(`/api/user-data/${encodeURIComponent(collectionName)}`, {
      cache: "no-store",
    })
    return readResponse<T[]>(response)
  }, [collectionName, isSignedIn, userId])

  useEffect(() => {
    if (!isLoaded) return
    if (!isSignedIn || !userId) {
      setState({ userId: null, items: [], loading: false, error: null })
      return
    }

    let active = true
    setState((previous) => ({
      userId,
      items: previous.userId === userId ? previous.items : [],
      loading: true,
      error: null,
    }))

    void reload()
      .then((items) => {
        if (active) setState({ userId, items, loading: false, error: null })
      })
      .catch((error: unknown) => {
        if (active) {
          setState({
            userId,
            items: [],
            loading: false,
            error:
              error instanceof Error && error.message
                ? error.message
                : "Data belum bisa dimuat. Silakan coba lagi nanti.",
          })
        }
      })

    return () => {
      active = false
    }
  }, [isLoaded, isSignedIn, reload, reloadNonce, userId])

  const refresh = useCallback(() => {
    setReloadNonce((value) => value + 1)
  }, [])

  const ensureSession = useCallback(() => {
    if (!isLoaded || !isSignedIn || !userId) {
      throw new Error("Sesi login berakhir. Silakan masuk kembali.")
    }
  }, [isLoaded, isSignedIn, userId])

  const mutate = useCallback(
    async (url: string, method: "POST" | "PATCH" | "PUT" | "DELETE", data?: unknown) => {
      ensureSession()
      const response = await fetch(url, {
        method,
        cache: "no-store",
        headers: data === undefined ? undefined : { "Content-Type": "application/json" },
        body: data === undefined ? undefined : JSON.stringify(data),
      })
      if (!response.ok) {
        throw new Error(await readErrorMessage(response, "Data gagal disimpan. Silakan coba lagi nanti."))
      }

      let responseBody: unknown
      if (response.status !== 204) {
        try {
          responseBody = await response.json()
        } catch {
          responseBody = undefined
        }
      }

      const items = await reload()
      setState({ userId, items, loading: false, error: null })
      return responseBody
    },
    [ensureSession, reload, userId],
  )

  const addItem = useCallback(
    (data: Omit<T, "id">) => mutate(`/api/user-data/${encodeURIComponent(collectionName)}`, "POST", data),
    [collectionName, mutate],
  )

  const addAssistantItem = useCallback(
    async (data: Omit<T, "id">, ticket: string) => {
      if (collectionName !== "chatMessages") throw new Error("Jenis pesan tidak valid.")
      ensureSession()
      const message = data as Record<string, unknown>
      const response = await fetch("/api/chat/messages", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ticket, text: message.text, sources: message.sources }),
      })
      if (!response.ok) {
        throw new Error(await readErrorMessage(response, "Balasan asisten gagal disimpan. Coba lagi."))
      }
      let responseBody: unknown
      try { responseBody = await response.json() } catch { responseBody = undefined }
      const items = await reload()
      setState({ userId, items, loading: false, error: null })
      return responseBody
    },
    [collectionName, ensureSession, reload, userId],
  )

  const updateItem = useCallback(
    async (id: string, data: Partial<Omit<T, "id">>) => {
      await mutate(
        `/api/user-data/${encodeURIComponent(collectionName)}/${encodeURIComponent(id)}`,
        "PATCH",
        data,
      )
    },
    [collectionName, mutate],
  )

  const setItem = useCallback(
    async (id: string, data: Omit<T, "id">) => {
      await mutate(
        `/api/user-data/${encodeURIComponent(collectionName)}/${encodeURIComponent(id)}`,
        "PUT",
        data,
      )
    },
    [collectionName, mutate],
  )

  const deleteItem = useCallback(
    async (id: string) => {
      await mutate(
        `/api/user-data/${encodeURIComponent(collectionName)}/${encodeURIComponent(id)}`,
        "DELETE",
      )
    },
    [collectionName, mutate],
  )

  const isCurrentUser = state.userId === userId

  return {
    items: isCurrentUser ? state.items : [],
    loading: !isLoaded || (!isCurrentUser && Boolean(userId)) || (isCurrentUser && state.loading),
    error: isCurrentUser ? state.error : null,
    ready: isLoaded && Boolean(isSignedIn && userId),
    refresh,
    addItem,
    addAssistantItem,
    updateItem,
    setItem,
    deleteItem,
  }
}
