import React from "react";
import {
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  Lock,
  MoreHorizontal,
  Pin,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import { getBotVisual } from "../lib/botTheme";
import type { ChatQuickFilter, PinnedChatMessage } from "../lib/chatEnhancements";
import { formatBadgeCount } from "../lib/unreadStore";
import { BotAvatar } from "./BotAvatar";

type BotVisual = ReturnType<typeof getBotVisual>;

export interface ChatHeaderBarProps {
  visual: BotVisual;
  avatarUrl?: string | null;
  isPrivateBot: boolean;
  hideBackButton: boolean;
  otherUnreadCount: number;
  working: boolean;
  workKind?: "user" | "bot" | "routine";
  onBack: () => void;
  onOpenAvatarLightbox: () => void;
  onOpenBotSettings: () => void;
  onSyncForce: () => void;
  onOpenOptions: () => void;
  inChatSearchOpen: boolean;
  inChatSearchQuery: string;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  inChatMatchIndices: number[];
  activeMatchPos: number;
  chatQuickFilter: ChatQuickFilter;
  pinnedMessages: PinnedChatMessage[];
  activePinCursor: number;
  onSearchQueryChange: (val: string) => void;
  onJumpToMatch: (pos: number) => void;
  onCloseSearch: () => void;
  onFilterChange: (filter: ChatQuickFilter) => void;
  onJumpToPin: (pin: PinnedChatMessage) => void;
  onUnpin: (pin: PinnedChatMessage) => void;
}

export const ChatHeaderBar: React.FC<ChatHeaderBarProps> = ({
  visual,
  avatarUrl,
  isPrivateBot,
  hideBackButton,
  otherUnreadCount,
  working,
  workKind,
  onBack,
  onOpenAvatarLightbox,
  onOpenBotSettings,
  onSyncForce,
  onOpenOptions,
  inChatSearchOpen,
  inChatSearchQuery,
  searchInputRef,
  inChatMatchIndices,
  activeMatchPos,
  chatQuickFilter,
  pinnedMessages,
  activePinCursor,
  onSearchQueryChange,
  onJumpToMatch,
  onCloseSearch,
  onFilterChange,
  onJumpToPin,
  onUnpin,
}) => {
  const currentPin =
    !inChatSearchOpen && pinnedMessages.length > 0
      ? pinnedMessages[activePinCursor % pinnedMessages.length]
      : null;

  return (
    <>
      <header className="chat-floating-header">
        {!hideBackButton ? (
          <button
            type="button"
            className="glass-circle-btn"
            aria-label={
              otherUnreadCount > 0
                ? `Zurück zu Bots (${otherUnreadCount} neue ${otherUnreadCount === 1 ? "Nachricht" : "Nachrichten"})`
                : "Zurück zu Bots"
            }
            onClick={onBack}
          >
            <ChevronLeft size={22} />
            {otherUnreadCount > 0 && (
              <span className="back-unread-badge" aria-hidden="true">
                {formatBadgeCount(otherUnreadCount)}
              </span>
            )}
          </button>
        ) : (
          <div style={{ width: 42, height: 42, flexShrink: 0 }} aria-hidden="true" />
        )}

        <div className="glass-title-pill-group">
          <button
            type="button"
            className="glass-avatar-trigger"
            aria-label={`Profilbild von ${visual.label} groß anzeigen`}
            onClick={onOpenAvatarLightbox}
          >
            <BotAvatar
              visual={visual}
              imageUrl={avatarUrl}
              size="sm"
              working={working}
              workKind={workKind}
            />
          </button>
          <button
            type="button"
            className="glass-title-trigger"
            onClick={onOpenBotSettings}
          >
            {isPrivateBot && (
              <Lock size={12} style={{ color: "var(--status-ok)", flexShrink: 0 }} />
            )}
            <span className="glass-title-pill-label">{visual.label}</span>
          </button>
        </div>

        <div className="chat-header-right">
          <button
            type="button"
            className="glass-circle-btn"
            aria-label="Verlauf neu laden"
            title="Verlauf neu laden"
            onClick={onSyncForce}
          >
            <RefreshCw size={18} />
          </button>
          <button
            type="button"
            className="glass-circle-btn"
            aria-label="Chat-Optionen"
            onClick={onOpenOptions}
          >
            <MoreHorizontal size={20} />
          </button>
        </div>
      </header>

      {inChatSearchOpen && (
        <div className="in-chat-search-bar" role="search" aria-label="Im Chat suchen">
          <div className="in-chat-search-row">
            <Search size={15} style={{ color: "var(--text-muted)", flexShrink: 0 }} />
            <input
              ref={searchInputRef}
              type="search"
              className="in-chat-search-input"
              value={inChatSearchQuery}
              onChange={(e) => onSearchQueryChange(e.target.value)}
              placeholder="Im Chat suchen…"
            />
            {inChatSearchQuery.trim() && (
              <span className="in-chat-search-count">
                {inChatMatchIndices.length > 0
                  ? `${Math.min(activeMatchPos + 1, inChatMatchIndices.length)}/${inChatMatchIndices.length}`
                  : "0"}
              </span>
            )}
            <button
              type="button"
              className="icon-btn ghost"
              aria-label="Vorheriger Treffer"
              disabled={inChatMatchIndices.length === 0}
              onClick={() => onJumpToMatch(activeMatchPos - 1)}
            >
              <ChevronUp size={16} />
            </button>
            <button
              type="button"
              className="icon-btn ghost"
              aria-label="Nächster Treffer"
              disabled={inChatMatchIndices.length === 0}
              onClick={() => onJumpToMatch(activeMatchPos + 1)}
            >
              <ChevronDown size={16} />
            </button>
            <button
              type="button"
              className="icon-btn ghost"
              aria-label="Suche schließen"
              onClick={onCloseSearch}
            >
              <X size={16} />
            </button>
          </div>
          <div className="in-chat-filter-pills" role="group" aria-label="Nachrichten filtern">
            {(
              [
                { id: "all", label: "Alle" },
                { id: "links", label: "Links" },
                { id: "media", label: "Medien" },
                {
                  id: "pinned",
                  label: pinnedMessages.length > 0 ? `Gepinnt (${pinnedMessages.length})` : "Gepinnt",
                },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                className={`chat-filter-pill${chatQuickFilter === f.id ? " active" : ""}`}
                onClick={() => onFilterChange(f.id)}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {currentPin && (
        <div className="chat-pin-bar" role="region" aria-label="Angepinnte Nachricht">
          <button
            type="button"
            className="chat-pin-bar-main"
            onClick={() => onJumpToPin(currentPin)}
          >
            <Pin size={13} style={{ color: "var(--accent)", flexShrink: 0 }} />
            <span className="chat-pin-bar-text">
              <strong>{currentPin.author}:</strong> {currentPin.excerpt}
            </span>
            {pinnedMessages.length > 1 && (
              <span className="chat-pin-bar-count">
                {(activePinCursor % pinnedMessages.length) + 1}/{pinnedMessages.length}
              </span>
            )}
          </button>
          <button
            type="button"
            className="icon-btn ghost"
            style={{ minWidth: 28, minHeight: 28, padding: 4 }}
            aria-label="Pin entfernen"
            onClick={() => onUnpin(currentPin)}
          >
            <X size={13} />
          </button>
        </div>
      )}
    </>
  );
};
