import type { Metadata } from "next"
import { OfflineRetry } from "@/components/offline-retry"

export const metadata: Metadata = {
  title: "Tidak ada koneksi",
  description: "Noteaa sedang offline. Periksa sambungan internet lalu coba lagi.",
}

export default function OfflinePage() {
  return (
    <main
      style={{
        background: "#0b1411",
        color: "#ecfdf5",
        minHeight: "100dvh",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: "12px",
        fontFamily: "system-ui, -apple-system, sans-serif",
        padding: "24px",
        textAlign: "center",
      }}
    >
      <div
        aria-hidden="true"
        style={{
          width: "64px",
          height: "64px",
          borderRadius: "18px",
          background: "#10b981",
          color: "#ffffff",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontSize: "30px",
          fontWeight: 800,
          marginBottom: "8px",
        }}
      >
        N
      </div>
      <h1 style={{ fontSize: "24px", fontWeight: 800, margin: 0 }}>Tidak ada koneksi</h1>
      <p style={{ color: "#94a3b8", margin: "0 0 12px", maxWidth: "340px", lineHeight: 1.5 }}>
        Noteaa membutuhkan koneksi internet untuk memuat catatan dan data akunmu. Periksa
        sambungan lalu coba lagi.
      </p>
      <OfflineRetry />
    </main>
  )
}
