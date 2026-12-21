import { useEffect, useMemo, useState } from "react";
import {
  ArrowUpRight,
  BookOpen,
  CheckCheck,
  ChevronRight,
  ListChecks,
  Search,
} from "lucide-react";
import type { HermesProfile } from "../../shared/types";
import { fetchBotsWithBrowser, type ApprovalDto } from "../lib/hermesApi";
import { actionMatchText, asksForBrowser, BROWSER_WORDS, matchesSearch } from "../lib/todaySearch";
import { getBotVisual } from "../lib/botTheme";
import { loadChiefBot, loadPinnedBots, resolveChiefBotName, resolvePinnedBotNames } from "../lib/botPinStore";
import { BotAvatar } from "./BotAvatar";
import { TasksSheet } from "./TasksSheet";
import { restore } from "../lib/taskBoard";

function Horizon({ hour }: { hour: number }) {
  const dark = hour < 6 || hour >= 20;
  return (
    <svg
      className="day-art"
      viewBox="0 0 360 146"
      preserveAspectRatio="xMaxYMid slice"
      aria-hidden="true"
    >
      <defs>
        <radialGradient id="day-halo" cx=".76" cy=".58" r=".65">
          <stop stopColor={dark ? "#657ac4" : "#e69749"} />
          <stop offset=".46" stopColor={dark ? "#34395f" : "#774a3a"} />
          <stop offset="1" stopColor="#1c1c26" />
        </radialGradient>
        <linearGradient id="day-shade">
          <stop stopColor="#14151d" />
          <stop offset=".42" stopColor="#171821" stopOpacity=".84" />
          <stop offset=".85" stopColor="#181921" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path fill="url(#day-halo)" d="M0 0h360v146H0z" />
      <circle cx="277" cy="70" r="29" fill={dark ? "#e2e8ff" : "#ffdc96"} />
      {dark && (
        <path fill="#545f9b" d="M265 44a29 29 0 0 0 40 36 29 29 0 0 0-40-36" />
      )}
      <path
        d="M108 101l70-38 28 14 19-4 36 17 49-23 13 3 37-21v98H108z"
        fill="#26263b"
        opacity=".54"
      />
      <path
        d="M74 117l126-27 21 5 31-5 41 13 38-23 29-8v75H74z"
        fill="#272837"
      />
      <path d="M110 101q50-28 116 6t134-15v55H110z" fill="#1c1f2c" />
      <path d="M0 134q94-20 142-17t109 15q59 6 109-19v34H0z" fill="#141621" />
      <path
        d="M210 50l5 2 5-4m-23-6 4 2 3-3m18-6 3 1 4-3"
        stroke="#ffe2c3"
        opacity=".8"
        fill="none"
        strokeLinecap="round"
      />
      <path fill="url(#day-shade)" d="M0 0h360v146H0z" />
    </svg>
  );
}

/**
 * Desktop only (hidden by CSS below 1100 px): one-click access to the Chief, pinned and then the other
 * public bots, so the left column is not empty on a large screen. Uses data the page already has.
 */
function QuickBots({
  profiles,
  avatars,
  openBot,
}: {
  profiles: HermesProfile[];
  avatars: Record<string, string | null | undefined>;
  openBot: (bot: string) => void;
}) {
  const ordered = useMemo(() => {
    const chief = resolveChiefBotName(profiles, loadChiefBot());
    const pinned = resolvePinnedBotNames(profiles, loadPinnedBots(), chief);
    const rank = (name: string) => (name === chief ? 0 : pinned.includes(name) ? 1 + pinned.indexOf(name) : 99);
    return [...profiles].sort((a, b) => rank(a.name) - rank(b.name)).slice(0, 8);
  }, [profiles]);
  if (ordered.length === 0) return null;
  return (
    <nav className="today-bots" aria-label="Deine Bots">
      <h3>Deine Bots</h3>
      <div className="today-bots-grid">
        {ordered.map((p) => {
          const visual = getBotVisual(p);
          return (
            <button key={p.name} type="button" onClick={() => openBot(p.name)} title={`${visual.label} öffnen`}>
              <BotAvatar visual={visual} imageUrl={avatars[p.name] ?? null} size="md" />
              <span>{visual.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}

export function Today({
  profiles,
  avatars,
  approvals,
  openBot,
  openBrowser,
  searchAll,
  review,
  actions,
  unread,
}: {
  profiles: HermesProfile[];
  avatars: Record<string, string | null | undefined>;
  approvals: ApprovalDto[];
  openBot: (bot: string) => void;
  /** Opens the bot's chat with its live browser on top. */
  openBrowser?: (bot: string) => void;
  searchAll?: (term: string) => void;
  review: (id: string) => void;
  actions: Record<string, () => void>;
  unread: number;
}) {
  const [query, setQuery] = useState("");
  const [now, setNow] = useState(new Date());
  const [tasks, setTasks] = useState(restore);
  useEffect(() => {
    const refresh = () => setTasks(restore());
    const timer = setInterval(() => setNow(new Date()), 60000);
    window.addEventListener("hp:board", refresh);
    refresh();
    return () => {
      clearInterval(timer);
      window.removeEventListener("hp:board", refresh);
    };
  }, []);
  const open = tasks.filter(
    (t) => t.stage !== 3 && profiles.some((p) => p.name === t.bot),
  );
  const checks = open.filter((t) => t.stage === 2).length;
  const hour = now.getHours();
  const term = query.trim().toLowerCase();
  const labelOf = (botName: string) => {
    const found = profiles.find((p) => p.name === botName);
    return found ? getBotVisual(found).label : botName;
  };
  // Asked once, and only when someone types "browser" (or live/desktop …).
  const [browserBots, setBrowserBots] = useState<string[] | null>(null);
  const wantsBrowser = Boolean(openBrowser) && asksForBrowser(term);
  const botNames = profiles.map((p) => p.name).join(",");
  useEffect(() => {
    if (!wantsBrowser || !botNames) return;
    let cancelled = false;
    fetchBotsWithBrowser(botNames.split(","))
      .then((names) => {
        if (!cancelled) setBrowserBots(names);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [wantsBrowser, botNames]);
  const hits = [
    ...(wantsBrowser && openBrowser
      ? profiles
          .filter((p) => browserBots?.includes(p.name))
          .map((p) => {
            const label = `Browser · ${getBotVisual(p).label}`;
            return { key: `browser:${p.name}`, label, match: `${label} ${p.name} ${BROWSER_WORDS}`, run: () => openBrowser(p.name) };
          })
      : []),
    ...Object.entries(actions).map(([name, run]) => ({ key: `act:${name}`, label: name, match: actionMatchText(name), run })),
    ...profiles.map((p) => {
      const label = getBotVisual(p).label;
      return {
        key: `bot:${p.name}`,
        label,
        match: `${label} ${p.name}`,
        run: () => openBot(p.name),
      };
    }),
  ].filter((x) => matchesSearch(x.match, term));
  return (
    <section className="today">
      <div className="day-lead">
        <div className="day-hero">
          <Horizon hour={hour} />
          <small>
            {now.toLocaleDateString("de-DE", {
              weekday: "long",
              day: "numeric",
              month: "long",
            })}
          </small>
          <h2>
            {hour < 5
              ? "Gute Nacht"
              : hour < 11
                ? "Guten Morgen"
                : hour < 18
                  ? "Guten Tag"
                  : "Guten Abend"}
          </h2>
          <button onClick={actions.Briefings}>
            <BookOpen size={16} /> Briefings <ArrowUpRight size={14} />
          </button>
        </div>
        <div className="today-search">
          <Search size={17} />
          <input
            id="today-search"
            type="search"
            aria-label="Befehlspalette"
            placeholder="Bots, Chats und mehr suchen"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && term && !e.nativeEvent.isComposing) {
                const exact = hits.find((h) => h.label.toLowerCase() === term || h.match.toLowerCase() === term);
                if (exact) exact.run();
                else if (wantsBrowser && hits[0]?.key.startsWith("browser:")) {
                  // one browser: open it; several: go to the list so the bot can be picked with the keyboard
                  // (preventDefault: otherwise the same key press also clicks the row that just got the focus)
                  e.preventDefault();
                  if (hits.filter((h) => h.key.startsWith("browser:")).length === 1) hits[0].run();
                  else document.querySelector<HTMLButtonElement>(".today .day-list [data-hit]")?.focus();
                }
                else if (searchAll && term.length >= 2) searchAll(query.trim());
                else hits[0]?.run();
              }
              if (e.key === "Escape") setQuery("");
            }}
          />
        </div>
        {term && (
          <div className="day-list">
            {searchAll && term.length >= 2 ? (
              <button className="day-row" onClick={() => searchAll(query.trim())}>
                <Search size={16}/> <span>Überall suchen<small>Chats, Aufgaben, Routinen und Dateien</small></span><ChevronRight size={16}/>
              </button>
            ) : !hits.length && <p className="settings-hint">Keine Treffer</p>}
            {hits.map((h) => (
              <button key={h.key} data-hit onClick={h.run} className="day-row">
                {h.label}
                <ArrowUpRight size={16} />
              </button>
            ))}
          </div>
        )}
        {!term && !!approvals.length && (
          <details className="day-attention" open={approvals.length < 3}>
            <summary>
              <CheckCheck size={17} />{" "}
              {approvals.length === 1
                ? "Eine Freigabe offen"
                : approvals.length + " Freigaben offen"}
            </summary>
            {approvals.map((a) => (
              <button
                key={a.id}
                onClick={() => review(a.id)}
                className="day-row"
              >
                {labelOf(a.bot)} · {a.title}
                <ChevronRight size={16} />
              </button>
            ))}
          </details>
        )}
        {!term && unread > 0 && (
          <button className="day-unread" onClick={actions.Bots}>
            {unread === 1
              ? "Eine ungelesene Nachricht"
              : unread + " ungelesene Nachrichten"}
            <ChevronRight size={16} />
          </button>
        )}
        {!term && <QuickBots profiles={profiles} avatars={avatars} openBot={openBot} />}
      </div>
      <div className="day-body" hidden={!!term}>
        <TasksSheet
          inline
          open={!term}
          onClose={() => {}}
          profiles={profiles}
          avatars={avatars}
          onOpenBot={openBot}
        />
        <button className="day-row day-board" onClick={actions.Aufgaben}>
          <ListChecks size={20} />
          <span>
            Aufgaben
            <small>
              {open.length
                ? open.length +
                  " offen" +
                  (checks ? " · " + checks + " zur Prüfung" : "")
                : "Aufgabe planen"}
            </small>
          </span>
          <ChevronRight size={17} />
        </button>
      </div>
    </section>
  );
}
