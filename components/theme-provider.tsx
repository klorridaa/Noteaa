"use client"

import { useEffect } from "react"
import { ThemeProvider as NextThemesProvider, type ThemeProviderProps } from "next-themes"

export { useTheme } from "next-themes"

export function ThemeProvider({ children, ...props }: ThemeProviderProps) {
  useEffect(() => {
    // Older builds stored a manual light/dark choice under this key. Remove it so
    // the app always follows the device's color scheme.
    try {
      window.localStorage.removeItem("Noteaa-theme")
    } catch {
      // Storage may be unavailable in private browsing; nothing else to do.
    }
  }, [])

  return <NextThemesProvider {...props}>{children}</NextThemesProvider>
}
