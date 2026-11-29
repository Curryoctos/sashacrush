import { PageHeader } from '@/components/ui/PageHeader'
import { ChatWindow } from '@/features/chat/components/ChatWindow'

export function ExecutiveChatPage() {
  return (
    <div className="ui-page">
      <PageHeader
        backTo="/executive/dashboard"
        backLabel="Dashboard"
        title="Executive Communications"
        description="Isolated admin ↔ executive channel (sellers cannot see it). Supports text, voice notes, gallery photos, and documents."
      />

      <ChatWindow landId={null} channel="executive_channel" />
    </div>
  )
}
