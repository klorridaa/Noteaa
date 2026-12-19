import type { Metadata } from "next"
import { AppShell } from "@/components/app-shell"
import { ChatContent } from "@/components/chatbot/chat-content"

export const metadata: Metadata = { title: "Asisten AI" }

export default function ChatbotPage() {
  return (
    <AppShell>
      <ChatContent />
    </AppShell>
  )
}
