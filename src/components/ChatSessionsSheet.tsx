import type { ComponentProps } from "react";
import { MessageSquarePlus, X } from "lucide-react";
import { ChatHistory } from "./ChatHistory";
import { Sheet } from "./Sheet";

/** The bot's chat history with "new chat" on top. Split out of DirectChatView in v4.58.6. */
export function ChatSessionsSheet({
  open,
  botLabel,
  historyKey,
  onNewChat,
  onClose,
  ...history
}: {
  open: boolean;
  botLabel: string;
  /** Remounts the list when the archive scope changes. */
  historyKey: string;
  onNewChat: () => void;
  onClose: () => void;
} & ComponentProps<typeof ChatHistory>) {
  return (
    <Sheet open={open} onClose={onClose}>
      <div className="sheet-header">
        <h2 className="sheet-title">Chats mit {botLabel}</h2>
        <button type="button" className="icon-btn ghost" aria-label="Schließen" onClick={onClose}>
          <X size={20} />
        </button>
      </div>

      <button type="button" className="btn primary full" style={{ marginBottom: 12 }} onClick={onNewChat}>
        <MessageSquarePlus size={17} /> Neuen Chat starten
      </button>

      {open && <ChatHistory key={historyKey} {...history} />}
    </Sheet>
  );
}
