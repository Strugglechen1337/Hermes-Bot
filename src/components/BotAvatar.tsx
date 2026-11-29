import React from "react";
import type { BotVisualIdentity } from "../lib/botTheme";

interface BotAvatarProps {
  visual: BotVisualIdentity;
  imageUrl?: string | null;
  size?: "xs" | "sm" | "md" | "lg" | "xl";
  online?: boolean;
  showStatus?: boolean;
  /** The bot is working right now: a soft pulsing ring. */
  working?: boolean;
  /** Who the work is for: you (orange), another bot (green), a routine (violet). */
  workKind?: "user" | "bot" | "routine";
  className?: string;
}

export const BotAvatar: React.FC<BotAvatarProps> = ({
  visual,
  imageUrl,
  size = "md",
  online = false,
  showStatus = false,
  working = false,
  workKind = "user",
  className = "",
}) => {
  const sizeClass = size === "md" ? "" : size;

  return (
    <div
      className={`avatar ${sizeClass}${working ? ` working work-${workKind}` : ""} ${className}`.trim()}
      style={imageUrl ? { background: "#14161b" } : { background: visual.gradient }}
    >
      {imageUrl ? (
        <img
          src={imageUrl}
          alt={visual.label}
          className="avatar-img"
        />
      ) : (
        <span>{visual.initials}</span>
      )}
      {showStatus && (
        <span
          className={`avatar-status ${online ? "online" : ""}`}
          title={online ? "Aktiv" : "Offline"}
        />
      )}
    </div>
  );
};
