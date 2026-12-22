import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ExternalLink, Heart, MessageCircle, RefreshCw, SlidersHorizontal, Sparkles, Undo2, Wand2, WifiOff, X } from "lucide-react";
import type { HermesProfile } from "../../shared/types";
import { getBotVisual } from "../lib/botTheme";
import { feedCategoryIcon, feedCategoryLabel } from "../lib/feedCategories";
import { formatRelativeTime } from "../lib/format";
import {
  addFeedPreference,
  fetchFeed,
  markFeedSeen,
  removeFeedPreference,
  sendFeedVerdict,
  triggerFeedRefresh,
  type FeedItemDto,
  type FeedVerdictDto,
} from "../lib/hermesApi";
import { FeedDeck } from "./FeedDeck";

interface FeedViewProps {
  profiles: HermesProfile[];
  onStartBotWithPrompt: (botName: string, prompt: string) => void;
  onFeedUnreadChange?: (count: number) => void;
  /** Goes up with every tap on the Feed tab: leads back from favourites or a category to all cards. */
  homeSignal?: number;
}

type FeedFilter = "all" | "weekend" | "local" | "calendar" | "idea" | "kept" | "liked";

const FILTERS: { id: FeedFilter; label: string }[] = [
  { id: "all", label: "Alle" },
  { id: "weekend", label: "Wochenende" },
  { id: "local", label: "Lokal" },
  { id: "calendar", label: "Kalender" },
  { id: "idea", label: "Ideen" },
  { id: "kept", label: "Drin gelassen" },
  { id: "liked", label: "Favoriten" },
];

const IDEA_CATEGORIES = new Set(["idea", "deal", "mail", "alert"]);
const LESS_RE = /^weniger:\s*/i;

function matches(item: FeedItemDto, filter: FeedFilter): boolean {
  if (filter === "liked") return Boolean(item.liked);
  if (item.liked) return false;
  if (filter === "kept") return Boolean(item.kept);
  if (item.kept) return false;
  if (filter === "all") return true;
  return filter === "idea" ? IDEA_CATEGORIES.has(item.category) : item.category === filter;
}

const verdictOf = (item: FeedItemDto): FeedVerdictDto => (item.liked ? "like" : item.kept ? "keep" : "none");

/** The list as it looks once the verdict is in: same rule for a tap, an undo and an answer that was already on its way. */
function withVerdict(items: FeedItemDto[], item: FeedItemDto, verdict: FeedVerdictDto): FeedItemDto[] {
  const rest = items.filter((it) => it.id !== item.id);
  if (verdict === "less" || verdict === "remove") return rest;
  const next = { ...item, liked: verdict === "like", kept: verdict === "keep" };
  return [...rest, next].sort((a, b) => b.createdAt - a.createdAt);
}

export const FeedView: React.FC<FeedViewProps> = ({ profiles, onStartBotWithPrompt, onFeedUnreadChange, homeSignal = 0 }) => {
  const [items, setItems] = useState<FeedItemDto[]>([]);
  const [preferences, setPreferences] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [curating, setCurating] = useState(false);
  const [filter, setFilter] = useState<FeedFilter>("all");
  const [wishInput, setWishInput] = useState("");
  const [showOptions, setShowOptions] = useState(false);
  const [statusBanner, setStatusBanner] = useState<{ text: string; tone: "ok" | "warn" } | null>(null);
  /** The card that stays in front although newer ones arrive, or that an undo brought back. */
  const [frontId, setFrontId] = useState<string | null>(null);
  /** In "Drin gelassen": cards that were passed on and wait at the back. */
  const [passed, setPassed] = useState<string[]>([]);
  const [history, setHistory] = useState<{ item: FeedItemDto; before: FeedVerdictDto }[]>([]);
  const prevIdsRef = useRef<Set<string> | null>(null);
  const bannerTimerRef = useRef<number | null>(null);
  const decisions = useRef(new Map<string, { item: FeedItemDto; verdict: FeedVerdictDto; settledAt: number | null }>());
  /** One line per card: its verdicts arrive in order, and a stuck request holds back no other card. */
  const sendQueues = useRef(new Map<string, Promise<void>>());
  const sendNo = useRef(0);
  const prefsNo = useRef(0);

  const showBanner = useCallback((text: string, tone: "ok" | "warn", durationMs = 4000) => {
    if (bannerTimerRef.current !== null) window.clearTimeout(bannerTimerRef.current);
    setStatusBanner({ text, tone });
    bannerTimerRef.current = window.setTimeout(() => {
      bannerTimerRef.current = null;
      setStatusBanner(null);
    }, durationMs);
  }, []);

  useEffect(() => () => {
    if (bannerTimerRef.current !== null) window.clearTimeout(bannerTimerRef.current);
  }, []);

  const profileMap = useMemo(() => new Map(profiles.map((p) => [p.name, p])), [profiles]);
  const botLabel = useCallback(
    (item: FeedItemDto) => {
      const prof = profileMap.get(item.bot);
      return prof ? getBotVisual(prof).label : item.bot;
    },
    [profileMap]
  );

  const deck = useMemo(() => {
    if (filter === "liked") return [];
    const shown = items.filter((it) => matches(it, filter));
    const rank = (it: FeedItemDto) => (it.id === frontId ? -1 : filter === "kept" ? passed.indexOf(it.id) + 1 : 0);
    return shown.sort((a, b) => rank(a) - rank(b));
  }, [filter, frontId, items, passed]);
  const frontRef = useRef<string | null>(null);
  frontRef.current = deck[0]?.id ?? null;

  /** Takes over a server answer without bringing back a card that was judged while it was on its way. */
  const takeOver = useCallback((fresh: FeedItemDto[], startedAt: number) => {
    let next = fresh;
    for (const d of decisions.current.values()) {
      if (d.settledAt === null || d.settledAt >= startedAt) next = withVerdict(next, d.item, d.verdict);
    }
    setFrontId(frontRef.current);
    setItems(next);
    setLoadFailed(false);
  }, []);

  const loadFeed = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      else setRefreshing(true);
      const startedAt = Date.now();
      try {
        const res = await fetchFeed();
        takeOver(res.items, startedAt);
        setPreferences(res.preferences);
        // already filling up when the feed is opened: remember what was there, only the rest is new
        if (res.refreshing && prevIdsRef.current === null) prevIdsRef.current = new Set(res.items.map((it) => it.id));
        setCurating(res.refreshing);
        onFeedUnreadChange?.(0);
        void markFeedSeen().catch(() => undefined);
      } catch {
        setLoadFailed(true);
        if (silent) showBanner("Konnte den Feed gerade nicht laden.", "warn");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [onFeedUnreadChange, showBanner, takeOver]
  );

  useEffect(() => {
    void loadFeed(false);
  }, [loadFeed]);

  const showFilter = useCallback((next: FeedFilter) => {
    setFilter(next);
    setFrontId(null);
    setShowOptions(false);
  }, []);
  const lastHomeSignal = useRef(homeSignal);
  useEffect(() => {
    if (lastHomeSignal.current === homeSignal) return;
    lastHomeSignal.current = homeSignal;
    showFilter("all");
  }, [homeSignal, showFilter]);

  // While new cards are being collected in the background, poll every 4s until finished
  useEffect(() => {
    if (!curating) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "hidden") return;
      const startedAt = Date.now();
      void fetchFeed()
        .then((res) => {
          takeOver(res.items, startedAt);
          setPreferences(res.preferences);
          if (res.refreshing) return;
          setCurating(false);
          const before = prevIdsRef.current;
          prevIdsRef.current = null;
          const added = before ? res.items.filter((it) => !before.has(it.id)).length : 0;
          if (added > 0) showBanner(`${added} neue ${added === 1 ? "Karte" : "Karten"} im Feed`, "ok", 5000);
          else if (res.lastRefreshError) showBanner("Das Füllen wurde abgebrochen. Versuch es gleich noch mal.", "warn", 6500);
          else showBanner("Gerade gibt es nichts Neues.", "ok", 5000);
          void markFeedSeen().catch(() => undefined);
        })
        .catch(() => undefined);
    }, 4000);
    return () => window.clearInterval(timer);
  }, [curating, showBanner, takeOver]);

  /** Shows the verdict at once and saves it; a failed save puts the card back. */
  const judge = useCallback(
    (item: FeedItemDto, verdict: FeedVerdictDto, before: FeedVerdictDto) => {
      const entry = { item, verdict, settledAt: null as number | null };
      decisions.current.set(item.id, entry);
      setItems((prev) => withVerdict(prev, item, verdict));
      const queues = sendQueues.current;
      const save = (queues.get(item.id) ?? Promise.resolve()).then(() => {
        const no = ++sendNo.current;
        return sendFeedVerdict(item.id, verdict)
          .then((prefs) => {
            entry.settledAt = Date.now();
            // Answers can overtake each other: an older list of wishes must not replace a newer one.
            if (no < prefsNo.current) return;
            prefsNo.current = no;
            setPreferences(prefs);
          })
          .catch(() => {
            if (decisions.current.get(item.id) !== entry) return;
            decisions.current.delete(item.id);
            setItems((prev) => withVerdict(prev, item, before));
            setHistory((prev) => prev.filter((h) => h.item.id !== item.id));
            showBanner("Konnte das gerade nicht speichern. Die Karte ist wieder da.", "warn");
          });
      });
      queues.set(item.id, save);
      void save.then(() => {
        if (queues.get(item.id) === save) queues.delete(item.id);
      });
    },
    [showBanner]
  );

  const handleVerdict = useCallback(
    (item: FeedItemDto, verdict: FeedVerdictDto) => {
      const before = verdictOf(item);
      setFrontId(null);
      if (verdict === before) {
        // Left in once more: nothing to save, it only moves to the back.
        setPassed((prev) => [...prev.filter((id) => id !== item.id), item.id]);
        return;
      }
      setHistory((prev) => [...prev.slice(-19), { item, before }]);
      judge(item, verdict, before);
    },
    [judge]
  );

  const handleUndo = () => {
    const last = history[history.length - 1];
    if (!last) return;
    setHistory((prev) => prev.slice(0, -1));
    // Show the place where the card reappears, not an unrelated category.
    if (!matches(last.item, filter)) setFilter(last.before === "like" ? "liked" : last.before === "keep" ? "kept" : "all");
    setFrontId(last.item.id);
    const now = items.find((it) => it.id === last.item.id);
    judge(last.item, last.before, now ? verdictOf(now) : "less");
  };

  const handleAddWish = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = wishInput.trim();
    if (!clean) return;
    setWishInput("");
    try {
      setPreferences(await addFeedPreference(clean));
    } catch {
      setWishInput(clean);
      showBanner("Konnte den Wunsch gerade nicht speichern.", "warn", 3500);
    }
  };

  const handleRemoveWish = async (topic: string) => {
    setPreferences((prev) => prev.filter((p) => p !== topic));
    try {
      setPreferences(await removeFeedPreference(topic));
    } catch {
      setPreferences((prev) => (prev.includes(topic) ? prev : [...prev, topic]));
      showBanner("Konnte den Wunsch gerade nicht entfernen.", "warn", 3500);
    }
  };

  const handleRequestFreshFeed = async () => {
    if (curating) return;
    prevIdsRef.current = new Set(items.map((it) => it.id));
    setStatusBanner(null);
    setCurating(true);
    try {
      await triggerFeedRefresh();
    } catch {
      setCurating(false);
      prevIdsRef.current = null;
      showBanner("Konnte das Füllen nicht starten.", "warn");
    }
  };

  const renderActions = (item: FeedItemDto) => {
    const targetBot = profileMap.has(item.bot)
      ? item.bot
      : profileMap.has("nova-chief")
        ? "nova-chief"
        : profiles[0]?.name || "default";
    const discussText =
      item.discussPrompt || `Lass uns kurz über diesen Feed-Hinweis sprechen: „${item.title}“ – ${item.body}`;
    return (
      <div className="feed-card-footer">
        <button type="button" className="feed-action-btn" onClick={() => onStartBotWithPrompt(targetBot, discussText)}>
          <MessageCircle size={15} />
          <span>Diskutieren</span>
        </button>
        {item.actionPrompt && (
          <button
            type="button"
            className="feed-action-btn primary"
            onClick={() => onStartBotWithPrompt(targetBot, item.actionPrompt!)}
          >
            <Wand2 size={15} />
            <span>{item.actionLabel || "Los geht's"}</span>
          </button>
        )}
        {item.sourceUrl && (
          <a
            href={item.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="feed-source-link"
            aria-label="Quelle öffnen"
            title="Quelle öffnen"
          >
            <ExternalLink size={15} />
          </a>
        )}
      </div>
    );
  };

  const likedItems = items.filter((it) => it.liked);
  const keptCount = items.filter((it) => matches(it, "kept")).length;
  const wishes = preferences.filter((p) => !LESS_RE.test(p));
  const unwanted = preferences.filter((p) => LESS_RE.test(p));
  const filterLabel = filter === "all" ? "" : FILTERS.find((f) => f.id === filter)!.label;
  const count = filter === "liked" ? likedItems.length : deck.length;
  const summary = [filterLabel, count > 0 ? `${filter === "liked" ? "" : "noch "}${count} ${count === 1 ? "Karte" : "Karten"}` : ""]
    .filter(Boolean)
    .join(" · ");

  const fillButton = (
    <button type="button" className="btn sm primary" disabled={curating} onClick={() => void handleRequestFreshFeed()}>
      <Wand2 size={14} className={curating ? "spin" : ""} /> {curating ? "Fülle Feed…" : "Neu füllen"}
    </button>
  );
  const chip = (pref: string, text: string) => (
    <span key={pref} className="feed-wish-chip">
      <span>{text}</span>
      <button type="button" aria-label={`${pref} entfernen`} onClick={() => void handleRemoveWish(pref)}>
        <X size={12} />
      </button>
    </span>
  );

  return (
    <div className={`feed-view${filter === "liked" ? "" : " is-deck"}`}>
      <div className="feed-toolbar-row">
        {filter !== "all" && (
          <button
            type="button"
            className="icon-btn ghost feed-back"
            aria-label="Zurück zu allen Karten"
            title="Zurück zu allen Karten"
            onClick={() => showFilter("all")}
          >
            <ChevronLeft size={22} />
          </button>
        )}
        <span className="feed-summary" aria-live="polite">{summary}</span>
        {history.length > 0 && (
          <button type="button" className="icon-btn ghost" aria-label="Rückgängig" title="Rückgängig" onClick={handleUndo}>
            <Undo2 size={18} />
          </button>
        )}
        <button
          type="button"
          className="icon-btn ghost"
          aria-label="Auswahl, Wünsche und Füllen"
          title="Auswahl, Wünsche und Füllen"
          aria-expanded={showOptions}
          onClick={() => setShowOptions((v) => !v)}
        >
          {curating || refreshing ? <RefreshCw size={18} className="spin" /> : <SlidersHorizontal size={18} />}
        </button>
      </div>

      {showOptions && (
        <div className="feed-options">
          <div className="feed-wish-chips" role="group" aria-label="Was der Feed zeigt">
            {FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                aria-pressed={filter === f.id}
                className={`chip${filter === f.id ? " selected" : ""}`}
                onClick={() => showFilter(f.id)}
              >
                {f.label}
              </button>
            ))}
          </div>
          <form className="feed-wish-form" onSubmit={handleAddWish}>
            <input
              type="text"
              className="feed-wish-input"
              value={wishInput}
              onChange={(e) => setWishInput(e.target.value)}
              placeholder="Thema wünschen, z. B. Wochenendtipps"
              aria-label="Thema für deinen Feed wünschen"
              maxLength={140}
            />
            {wishInput.trim() && (
              <button type="submit" className="btn sm primary">
                Merken
              </button>
            )}
          </form>
          {wishes.length > 0 && <div className="feed-wish-chips">{wishes.map((p) => chip(p, p))}</div>}
          {unwanted.length > 0 && (
            <details className="feed-unwanted">
              <summary>Nicht mehr ({unwanted.length})</summary>
              <div className="feed-wish-chips">{unwanted.map((p) => chip(p, p.replace(LESS_RE, "")))}</div>
            </details>
          )}
          <div className="feed-header-actions">
            {fillButton}
            <button type="button" className="btn ghost sm" onClick={() => void loadFeed(true)} disabled={refreshing}>
              <RefreshCw size={15} className={refreshing ? "spin" : ""} /> Neu laden
            </button>
          </div>
        </div>
      )}

      {statusBanner && (
        <div className={`feed-status-banner tone-${statusBanner.tone}`} role="status">
          {statusBanner.text}
        </div>
      )}

      {loading ? (
        <div className="empty-state">
          <p>Lade deinen Feed…</p>
        </div>
      ) : deck.length > 0 ? (
        <FeedDeck items={deck} botLabel={botLabel} onVerdict={handleVerdict} renderActions={renderActions} />
      ) : filter === "liked" && likedItems.length > 0 ? (
        <div className="feed-list">
          {likedItems.map((item) => (
            <article key={item.id} className="feed-card">
              <div className="feed-card-head">
                <span className={`feed-cat-icon cat-${item.category}`}>{feedCategoryIcon(item.category)}</span>
                <div className="feed-card-meta">
                  <span className="feed-cat-name">{feedCategoryLabel(item.category)}</span>
                  <span>·</span>
                  <span>{botLabel(item)}</span>
                  <span>·</span>
                  <span>{formatRelativeTime(item.createdAt)}</span>
                </div>
                <button
                  type="button"
                  className="feed-dismiss-btn"
                  aria-label="Aus Favoriten entfernen"
                  title="Aus Favoriten entfernen"
                  onClick={() => handleVerdict(item, "remove")}
                >
                  <X size={15} />
                </button>
              </div>
              <h2 className="feed-card-title">{item.title}</h2>
              <p className="feed-card-body">{item.body}</p>
              {item.highlight && (
                <div className={`feed-highlight-box tone-${item.highlight.tone || "info"}`}>
                  {item.highlight.badge && <span className="feed-highlight-badge">{item.highlight.badge}</span>}
                  <div className="feed-highlight-title">{item.highlight.title}</div>
                  {item.highlight.subtitle && <div className="feed-highlight-sub">{item.highlight.subtitle}</div>}
                </div>
              )}
              {renderActions(item)}
            </article>
          ))}
        </div>
      ) : loadFailed && items.length === 0 ? (
        <div className="empty-state feed-empty">
          <WifiOff size={30} style={{ color: "var(--text-muted)", marginBottom: 8 }} />
          <h3>Feed nicht geladen</h3>
          <p className="muted">Gerade gibt es keine Verbindung. Deine Karten sind noch da.</p>
          <div className="feed-empty-actions">
            <button type="button" className="btn sm primary" onClick={() => void loadFeed(false)}>
              <RefreshCw size={14} /> Erneut laden
            </button>
          </div>
        </div>
      ) : (
        <div className="empty-state feed-empty">
          <Sparkles size={30} style={{ color: "var(--accent-send)", marginBottom: 8 }} />
          <h3>{filter === "all" ? "Alles gesehen" : filter === "liked" ? "Noch keine Favoriten" : "Hier ist gerade nichts"}</h3>
          <p className="muted">
            {filter === "liked"
              ? "Wisch eine Karte nach rechts, dann liegt sie hier."
              : curating
                ? "Deine Bots suchen gerade neue Vorschläge."
                : "Neue Vorschläge kommen morgens und nachmittags von selbst."}
          </p>
          <div className="feed-empty-actions">
            {filter !== "liked" && fillButton}
            {filter !== "all" && (
              <button type="button" className="btn sm" onClick={() => showFilter("all")}>
                Alle Karten
              </button>
            )}
            {filter !== "kept" && keptCount > 0 && (
              <button type="button" className="btn sm" onClick={() => showFilter("kept")}>
                Drin gelassen ({keptCount})
              </button>
            )}
            {filter !== "liked" && likedItems.length > 0 && (
              <button type="button" className="btn sm" onClick={() => showFilter("liked")}>
                <Heart size={14} /> Favoriten ({likedItems.length})
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
