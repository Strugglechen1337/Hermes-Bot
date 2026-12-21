import React from "react";

/** Shown for the moment the chat code is still loading: same frame as the chat, no layout jump. */
export const ChatSkeleton: React.FC<{ name: string }> = ({ name }) => (
  <div className="chat-screen chat-skeleton" role="status" aria-label={`Chat mit ${name} wird geladen`}>
    <div className="chat-skeleton-head">
      <span className="skeleton chat-skeleton-avatar" />
      <span className="chat-skeleton-name">{name}</span>
    </div>
    <div className="chat-skeleton-list" aria-hidden="true">
      <span className="skeleton chat-skeleton-bubble in" style={{ width: "62%" }} />
      <span className="skeleton chat-skeleton-bubble out" style={{ width: "44%" }} />
      <span className="skeleton chat-skeleton-bubble in" style={{ width: "72%" }} />
    </div>
    <div className="skeleton chat-skeleton-input" aria-hidden="true" />
  </div>
);
