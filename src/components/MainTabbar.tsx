import type { ReactNode } from "react";
import { CalendarClock, Sparkles, Sun, Users } from "lucide-react";
import { formatBadgeCount } from "../lib/unreadStore";
import { BotsLogoIcon } from "./BotsLogoIcon";

export type MainTab = "today" | "bots" | "feed" | "groups" | "routines";

interface MainTabbarProps {
  tab: string;
  unreadBots: number;
  unreadFeed: number;
  unreadGroups: number;
  /** Part of the sidebar on a wide screen instead of floating over the page. */
  inline?: boolean;
  /** Beside an open chat. Only a folded iPhone Duo has room for that (`.side-rail`), elsewhere it stays hidden. */
  inChat?: boolean;
  /** Closes the open chat, exactly like its back arrow. */
  onLeaveChat: () => void;
  onSelect: (tab: MainTab) => void;
}

export function MainTabbar({
  tab, unreadBots, unreadFeed, unreadGroups, inline = false, inChat = false, onLeaveChat, onSelect,
}: MainTabbarProps) {
  const item = (key: MainTab, text: string, icon: ReactNode, badge = 0, label?: string) => (
    <button
      type="button"
      className={`tabbar-item ${tab === key ? "active" : ""}`}
      aria-label={badge > 0 ? label : undefined}
      aria-current={tab === key ? "page" : undefined}
      onClick={() => {
        if (inChat) onLeaveChat();
        onSelect(key);
      }}
    >
      <span className="tabbar-icon-wrap">
        {icon}
        {badge > 0 && <span className="tabbar-badge" aria-hidden="true">{formatBadgeCount(badge)}</span>}
      </span>
      <span>{text}</span>
    </button>
  );
  return (
    <nav className={`tabbar${inline ? " inline" : ""}${inChat ? " in-chat" : ""}`} aria-label="Hauptnavigation">
      {item("today", "Heute", <Sun size={21} />)}
      {item("bots", "Bots", <BotsLogoIcon size={22} />, unreadBots,
        `Bots (${unreadBots} ungelesene ${unreadBots === 1 ? "Nachricht" : "Nachrichten"})`)}
      {item("feed", "Feed", <Sparkles size={20} />, unreadFeed, `Feed (${unreadFeed} neue Tipps)`)}
      {item("groups", "Gruppen", <Users size={20} />, unreadGroups, `Gruppen (${unreadGroups} mit neuen Nachrichten)`)}
      {item("routines", "Routinen", <CalendarClock size={20} />)}
    </nav>
  );
}
