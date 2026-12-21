import type { ReactNode } from "react";
import {
  ChevronDown,
  ChevronRight,
  SlidersHorizontal,
  Users,
} from "lucide-react";

export type ChatAction = {
  key: string;
  icon: ReactNode;
  label: string;
  sub?: string;
  run: () => void;
};
type Props = {
  mode: "attach" | "all";
  send: ChatAction[];
  chat: ChatAction[];
  bot: ChatAction[];
  teammates: { name: string; label: string }[];
  onMention: (label: string) => void;
  close: () => void;
};
export function ChatActions({
  mode,
  send,
  chat,
  bot,
  teammates,
  onMention,
  close,
}: Props) {
  const run = (action: ChatAction) => {
    close();
    action.run();
  };
  function row(a: ChatAction) {
    return (
      <button
        type="button"
        className="menu-line"
        key={a.key}
        onClick={() => run(a)}
      >
        {a.icon}
        <span>{a.label}</span>
        {a.sub && <small title={a.sub}>{a.sub}</small>}
        <ChevronRight size={16} />
      </button>
    );
  }
  const list = (items: ChatAction[]) => (
    <div className="menu-block">{items.map(row)}</div>
  );
  if (mode === "attach")
    return <div className="chat-actions">{list(send)}</div>;
  const shortcuts = chat.filter((a) =>
    ["search", "history", "media"].includes(a.key),
  );
  const primary = chat.filter((a) => ["new", "handover"].includes(a.key));
  const quickBot = bot.filter((a) => ["model", "settings"].includes(a.key));
  const more = [...bot, ...chat].filter(
    (a) =>
      !shortcuts.includes(a) && !primary.includes(a) && !quickBot.includes(a),
  );
  return (
    <div className="chat-actions">
      <div className="menu-shortcuts">
        {shortcuts.map((a) => (
          <button
            type="button"
            key={a.key}
            className={"shortcut-" + a.key}
            onClick={() => run(a)}
          >
            {a.icon}
            <span>{a.label}</span>
          </button>
        ))}
      </div>
      {list([...primary, ...quickBot])}
      <div className="menu-block">
        {teammates.length > 0 && (
          <details>
            <summary className="menu-line">
              <Users size={20} />
              <span>Anderen Bot fragen</span>
              <ChevronDown size={16} />
            </summary>
            <div className="menu-peers">
              {teammates.map((tm) => (
                <button
                  type="button"
                  key={tm.name}
                  onClick={() => {
                    close();
                    onMention(tm.label);
                  }}
                >
                  {tm.label}
                </button>
              ))}
            </div>
          </details>
        )}
        <details>
          <summary className="menu-line">
            <SlidersHorizontal size={20} />
            <span>Weitere Optionen</span>
            <ChevronDown size={16} />
          </summary>
          {more.map(row)}
          <p className="chat-key-hint">Strg/⌘ + Alt + F · Suche<br/>Strg/⌘ + Alt + H · Verlauf<br/>Strg/⌘ + Alt + M · Medien</p>
        </details>
      </div>
    </div>
  );
}
