"use client"

import type { ReactNode } from "react"
import { ClerkProvider } from "@clerk/nextjs"
import { dark } from "@clerk/themes"
import { useTheme } from "next-themes"

export function ClerkThemeProvider({ children }: { children: ReactNode }) {
  const { resolvedTheme } = useTheme()
  const isDark = resolvedTheme === "dark"

  return (
    <ClerkProvider
      appearance={{
        theme: isDark ? dark : undefined,
        variables: {
          colorPrimary: isDark ? "#2fbf8f" : "#0f7a55",
          colorBackground: isDark ? "#131f1a" : "#ffffff",
          colorForeground: isDark ? "#eef6f2" : "#16241d",
          colorMutedForeground: isDark ? "#a7bdb2" : "#52645b",
          colorInput: isDark ? "#1c2b24" : "#ffffff",
          colorInputForeground: isDark ? "#eef6f2" : "#16241d",
          colorNeutral: isDark ? "#eef6f2" : "#16241d",
          colorDanger: isDark ? "#f0716b" : "#c0342e",
          borderRadius: "0.875rem",
          fontFamily: "var(--font-jakarta), ui-sans-serif, system-ui, sans-serif",
        },
        elements: {
          card: "shadow-card border border-border",
          headerTitle: "tracking-tight",
          formButtonPrimary: "font-semibold",
          footerActionLink: "font-semibold",
          userButtonTrigger: "size-11 rounded-full",
          avatarBox: "size-10",
        },
      }}
    >
      {children}
    </ClerkProvider>
  )
}
