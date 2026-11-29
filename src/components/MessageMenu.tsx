import React, { useState } from "react";
import { Plus } from "lucide-react";
import { MORE_REACTIONS, QUICK_REACTIONS } from "../../shared/reactionEmojis";

/** Message text as plain reading text: no markdown markers, list dashes, card tags or links. */
export function plainPreview(text: string): string {
  return (text || "")
    .replace(/\[(?:POCKET_PAGE|PACKAGE_CARD|DEAL_CARD|SECRET_REQUEST|VAULT_REQUEST|CHECKLIST|CHOICE_CARD|REACT):[^\]]*\]/gi, " ")
    .replace(/`?MEDIA:\s*\/[^\s`<>()[\]"']+`?/gi, " ")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/^\s{0,3}(?:#{1,6}\s+|>\s?|[-*+]\s+|\d+[.)]\s+)/gm, "")
    .replace(/(\*\*|__|~~|`)/g, "")
    .replace(/(^|\s)[*_](\S)/g, "$1$2")
    .replace(/(\S)[*_](?=\s|$|[.,!?])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

export const MessagePreview: React.FC<{ text: string }> = ({ text }) => (
  <div className="msg-menu-preview">{plainPreview(text)}</div>
);

/** Quick emojis plus a "+" that opens more. `onPick(emoji, wasActive)`. */
export const ReactionBar: React.FC<{ active: string[]; onPick: (emoji: string, wasActive: boolean) => void }> = ({ active, onPick }) => {
  const [more, setMore] = useState(false);
  const button = (emoji: string) => {
    const on = active.includes(emoji);
    return (
      <button
        key={emoji}
        type="button"
        className={`reaction-pick-btn${on ? " active" : ""}`}
        aria-label={`Mit ${emoji} reagieren`}
        onClick={() => onPick(emoji, on)}
      >
        {emoji}
      </button>
    );
  };
  return (
    <div className="reaction-picker-bar" aria-label="Mit Emoji reagieren">
      <div className="reaction-picker-row">
        {QUICK_REACTIONS.map(button)}
        <button
          type="button"
          className={`reaction-pick-btn more${more ? " active" : ""}`}
          aria-label={more ? "Weniger Emojis" : "Mehr Emojis"}
          aria-expanded={more}
          onClick={() => setMore((m) => !m)}
        >
          <Plus size={18} style={{ transform: more ? "rotate(45deg)" : undefined, transition: "transform 0.15s ease" }} />
        </button>
      </div>
      {more && <div className="reaction-picker-more">{MORE_REACTIONS.map(button)}</div>}
    </div>
  );
};

export interface MessageAction {
  key: string;
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  active?: boolean;
}

/** Actions as a grid of compact tiles (three per row). */
export const ActionTiles: React.FC<{ actions: MessageAction[] }> = ({ actions }) => (
  <div className="msg-action-tiles">
    {actions.map((a) => (
      <button key={a.key} type="button" className={`msg-action-tile${a.active ? " active" : ""}`} onClick={a.onClick}>
        <span className="msg-action-tile-icon">{a.icon}</span>
        <span className="msg-action-tile-label">{a.label}</span>
      </button>
    ))}
  </div>
);
