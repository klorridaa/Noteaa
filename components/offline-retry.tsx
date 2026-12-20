"use client"

export function OfflineRetry() {
  return (
    <button
      type="button"
      onClick={() => window.location.reload()}
      style={{
        background: "#10b981",
        color: "#ffffff",
        border: "none",
        padding: "12px 24px",
        borderRadius: "10px",
        cursor: "pointer",
        fontWeight: 700,
        fontSize: "15px",
      }}
    >
      Coba lagi
    </button>
  )
}
