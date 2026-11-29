import React, { useEffect, useState } from "react";
import { groupAvatarUrl, useGroupAvatars } from "../lib/groupAvatars";

/** The chat wallpaper is stored like a group picture under the fixed id below. */
export const CHAT_BG_ID = "bg:chat";
const BG_IDS = [CHAT_BG_ID];

function averageLuminance(img: HTMLImageElement): number {
  const c = document.createElement("canvas");
  c.width = 24;
  c.height = 24;
  const ctx = c.getContext("2d");
  if (!ctx) return 0.3;
  ctx.drawImage(img, 0, 0, 24, 24);
  const d = ctx.getImageData(0, 0, 24, 24).data;
  let sum = 0;
  for (let i = 0; i < d.length; i += 4) sum += (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
  return sum / (d.length / 4);
}

/**
 * Wallpaper behind a chat. A dark layer on top keeps the light chat text readable: the brighter the
 * picture, the darker the layer. Renders nothing when no wallpaper is set.
 */
export const ChatBackground: React.FC = () => {
  const version = useGroupAvatars(BG_IDS)[CHAT_BG_ID];
  const [scrim, setScrim] = useState(0.45);

  useEffect(() => {
    if (!version) return;
    const img = new Image();
    img.onload = () => {
      try {
        setScrim(Math.min(0.78, 0.38 + averageLuminance(img) * 0.5));
      } catch {
        setScrim(0.6);
      }
    };
    img.src = groupAvatarUrl(CHAT_BG_ID, version);
  }, [version]);

  if (!version) return null;
  return (
    <div className="chat-bg" aria-hidden="true">
      <img src={groupAvatarUrl(CHAT_BG_ID, version)} alt="" />
      <div className="chat-bg-scrim" style={{ background: `rgba(7,9,14,${scrim})` }} />
    </div>
  );
};
