"use client"

import { useEffect } from "react"

/**
 * Mendaftarkan service worker Noteaa (offline page + cache aset statis) hanya
 * di produksi. Tidak menyentuh auth, API, maupun data pengguna.
 */
export function PwaRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return
    if (!("serviceWorker" in navigator)) return

    const register = () => {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
        // Registrasi SW bersifat opsional; jangan ganggu aplikasi bila gagal.
      })
    }

    if (document.readyState === "complete") {
      register()
    } else {
      window.addEventListener("load", register, { once: true })
      return () => window.removeEventListener("load", register)
    }
  }, [])

  return null
}
