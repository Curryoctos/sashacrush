import { PageHeader } from '@/components/ui/PageHeader'
import { ChatWindow } from '@/features/chat/components/ChatWindow'
import { UnreadBadge } from '@/features/chat/components/UnreadBadge'
import { useExecutiveUnreadMessages } from '@/features/dashboard/useExecutiveUnreadMessages'

export function ExecutiveChatPage() {
  const unreadCount = useExecutiveUnreadMessages()

  return (
    <div className="ui-page">
      <PageHeader
        backTo="/executive/dashboard"
        backLabel="Dashboard"
        title="Executive Communications"
        description="Private Admin ↔ Executive conversations (agents and sellers cannot see them). Supports text, voice notes, gallery photos, and documents."
      />

      <div className="mb-4 flex items-center gap-2">
        <h2 className="ui-section-title">Messages</h2>
        <UnreadBadge count={unreadCount} />
      </div>

      <ChatWindow
        landId={null}
        channel="executive_channel"
        contextLabel="Executive channel"
      />
    </div>
  )
}
