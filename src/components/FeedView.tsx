import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  BellRing,
  Calendar,
  Compass,
  ExternalLink,
  Heart,
  Lightbulb,
  Mail,
  MapPin,
  MessageCircle,
  RefreshCw,
  ShoppingBag,
  SlidersHorizontal,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  Wand2,
  X,
} from "lucide-react";
import type { HermesProfile } from "../../shared/types";
import { getBotVisual } from "../lib/botTheme";
import { formatRelativeTime } from "../lib/format";
import {
  addFeedPreference,
  dismissFeedItem,
  fetchFeed,
  markFeedSeen,
  removeFeedPreference,
  toggleFeedLike,
  triggerFeedRefresh,
  type FeedCategoryDto,
  type FeedItemDto,
} from "../lib/hermesApi";

interface FeedViewProps {
  profiles: HermesProfile[];
  onStartBotWithPrompt: (botName: string, prompt: string) => void;
  onFeedUnreadChange?: (count: number) => void;
}

type FeedFilter = "all" | "weekend" | "local" | "calendar" | "idea" | "liked";

const FILTER_TABS: { id: FeedFilter; label: string }[] = [
  { id: "all", label: "Alle" },
  { id: "weekend", label: "Wochenende" },
  { id: "local", label: "Lokal" },
  { id: "calendar", label: "Kalender" },
  { id: "idea", label: "Ideen" },
  { id: "liked", label: "Favoriten" },
];

function categoryIcon(cat: FeedCategoryDto): React.ReactNode {
  switch (cat) {
    case "weekend":
      return <Compass size={16} />;
    case "local":
      return <MapPin size={16} />;
    case "calendar":
      return <Calendar size={16} />;
    case "mail":
      return <Mail size={16} />;
    case "deal":
      return <ShoppingBag size={16} />;
    case "alert":
      return <BellRing size={16} />;
    default:
      return <Lightbulb size={16} />;
  }
}

function categoryLabel(cat: FeedCategoryDto): string {
  switch (cat) {
    case "weekend":
      return "Wochenende";
    case "local":
      return "Lokal";
    case "calendar":
      return "Kalender";
    case "mail":
      return "Mails";
    case "deal":
      return "Angebote";
    case "alert":
      return "Hinweis";
    default:
      return "Idee";
  }
}

export const FeedView: React.FC<FeedViewProps> = ({
  profiles,
  onStartBotWithPrompt,
  onFeedUnreadChange,
}) => {
  const [items, setItems] = useState<FeedItemDto[]>([]);
  const [preferences, setPreferences] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [curating, setCurating] = useState(false);
  const [filter, setFilter] = useState<FeedFilter>("all");
  const [wishInput, setWishInput] = useState("");
  const [showOptions, setShowOptions] = useState(false);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const [justLikedId, setJustLikedId] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<{ text: string; tone: "ok" | "warn" } | null>(null);
  const [freshItemIds, setFreshItemIds] = useState<Set<string>>(new Set());
  const prevIdsRef = React.useRef<Set<string> | null>(null);
  const bannerTimerRef = React.useRef<number | null>(null);
  const freshTimerRef = React.useRef<number | null>(null);

  const showBanner = useCallback((text: string, tone: "ok" | "warn", durationMs = 4000) => {
    if (bannerTimerRef.current !== null) {
      window.clearTimeout(bannerTimerRef.current);
      bannerTimerRef.current = null;
    }
    setStatusBanner({ text, tone });
    bannerTimerRef.current = window.setTimeout(() => {
      bannerTimerRef.current = null;
      setStatusBanner(null);
    }, durationMs);
  }, []);

  useEffect(() => {
    return () => {
      if (freshTimerRef.current !== null) window.clearTimeout(freshTimerRef.current);
      if (bannerTimerRef.current !== null) {
        window.clearTimeout(bannerTimerRef.current);
      }
    };
  }, []);

  const profileMap = useMemo(() => new Map(profiles.map((p) => [p.name, p])), [profiles]);

  const loadFeed = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      else setRefreshing(true);
      try {
        const res = await fetchFeed();
        setItems(res.items);
        setPreferences(res.preferences);
        // already filling up when the feed is opened: remember what was there, only the rest is new
        if (res.refreshing && prevIdsRef.current === null) prevIdsRef.current = new Set(res.items.map((it) => it.id));
        setCurating(res.refreshing);
        onFeedUnreadChange?.(0);
        void markFeedSeen().catch(() => undefined);
      } catch {
        // ignore transient network errors
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [onFeedUnreadChange]
  );

  useEffect(() => {
    void loadFeed(false);
  }, [loadFeed]);

  // While Nova curates new cards silently in the background, poll every 4s until finished
  useEffect(() => {
    if (!curating) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "hidden") return;
      void fetchFeed()
        .then((res) => {
          setItems(res.items);
          setPreferences(res.preferences);
          if (!res.refreshing) {
            setCurating(false);
            const before = prevIdsRef.current;
            prevIdsRef.current = null;
            const newIds = before ? res.items.filter((it) => !before.has(it.id)).map((it) => it.id) : [];
            if (newIds.length > 0) {
              setFreshItemIds(new Set(newIds));
              if (freshTimerRef.current !== null) window.clearTimeout(freshTimerRef.current);
              freshTimerRef.current = window.setTimeout(() => setFreshItemIds(new Set()), 8000);
              showBanner(`✨ ${newIds.length} neue ${newIds.length === 1 ? "Karte" : "Karten"} hinzugefügt`, "ok", 6500);
            } else if (res.lastRefreshError) {
              showBanner("Feed-Abruf wurde abgebrochen – versuch es gleich nochmal.", "warn", 6500);
            } else {
              showBanner("✅ Feed ist aktuell – keine neuen doppelten Karten.", "ok", 6500);
            }
            void markFeedSeen().catch(() => undefined);
          }
        })
        .catch(() => undefined);
    }, 4000);
    return () => window.clearInterval(timer);
  }, [curating, showBanner]);

  const filteredItems = useMemo(() => {
    if (filter === "all") return items;
    if (filter === "liked") return items.filter((it) => it.liked);
    if (filter === "idea") return items.filter((it) => it.category === "idea" || it.category === "deal" || it.category === "mail" || it.category === "alert");
    return items.filter((it) => it.category === filter);
  }, [filter, items]);

  const handleLike = async (item: FeedItemDto) => {
    const next = !item.liked;
    setItems((prev) => prev.map((it) => (it.id === item.id ? { ...it, liked: next } : it)));
    if (next) {
      setJustLikedId(item.id);
      window.setTimeout(() => setJustLikedId((cur) => (cur === item.id ? null : cur)), 650);
    }
    try {
      await toggleFeedLike(item.id, next);
    } catch {
      setItems((prev) => prev.map((it) => (it.id === item.id ? { ...it, liked: !next } : it)));
    }
  };

  const handleDismiss = async (id: string) => {
    setItems((prev) => prev.filter((it) => it.id !== id));
    try {
      await dismissFeedItem(id);
    } catch {
      void loadFeed(true);
    }
  };

  const handleMoreLikeThis = async (item: FeedItemDto) => {
    const label = categoryLabel(item.category);
    const morePref = `Mehr: ${label}`;
    const lessPref = `Weniger: ${label}`;
    const isActive = preferences.includes(morePref);
    try {
      let updated: string[];
      if (isActive) {
        updated = await removeFeedPreference(morePref);
        showBanner(`👍 „Mehr: ${label}“ entfernt.`, "ok", 3200);
      } else {
        if (preferences.includes(lessPref)) {
          await removeFeedPreference(lessPref).catch(() => null);
        }
        updated = await addFeedPreference(morePref);
        showBanner(`👍 Gemerkt – künftig mehr „${label}“-Tipps.`, "ok", 3800);
      }
      setPreferences(updated);
    } catch {
      showBanner("Konnte Feed-Wunsch gerade nicht speichern.", "warn", 3500);
    }
  };

  const handleLessLikeThis = async (item: FeedItemDto) => {
    const label = categoryLabel(item.category);
    const lessPref = `Weniger: ${label}`;
    const morePref = `Mehr: ${label}`;
    setItems((prev) => prev.filter((it) => it.id !== item.id));
    try {
      if (preferences.includes(morePref)) {
        await removeFeedPreference(morePref).catch(() => null);
      }
      const [updated] = await Promise.all([
        addFeedPreference(lessPref),
        dismissFeedItem(item.id),
      ]);
      setPreferences(updated);
      showBanner(`👎 Gemerkt – künftig weniger „${label}“-Karten.`, "ok", 3800);
    } catch {
      void loadFeed(true);
    }
  };

  const handleAddWish = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = wishInput.trim();
    if (!clean) return;
    setWishInput("");
    try {
      const updated = await addFeedPreference(clean);
      setPreferences(updated);
    } catch {
      // ignore
    }
  };

  const handleRemoveWish = async (topic: string) => {
    setPreferences((prev) => prev.filter((p) => p !== topic));
    try {
      const updated = await removeFeedPreference(topic);
      setPreferences(updated);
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
      showBanner("Konnte Feed-Aktualisierung nicht starten.", "warn");
    }
  };

  return (
    <div className="feed-view">
      <div className="feed-toolbar-row">
        <div className="feed-filters" role="tablist" aria-label="Feed-Kategorien">
          {FILTER_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={filter === t.id}
              className={`chip${filter === t.id ? " selected" : ""}`}
              onClick={() => setFilter(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="icon-btn ghost"
          aria-label="Themen wünschen und Feed füllen"
          title="Themen wünschen und Feed füllen"
          aria-expanded={showOptions}
          onClick={() => setShowOptions((v) => !v)}
        >
          {curating || refreshing ? <RefreshCw size={18} className="spin" /> : <SlidersHorizontal size={18} />}
        </button>
      </div>

      {showOptions && (
        <div className="feed-options">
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
          {preferences.length > 0 && (
            <div className="feed-wish-chips">
              {preferences.map((pref) => (
                <span key={pref} className="feed-wish-chip">
                  <span>{pref}</span>
                  <button
                    type="button"
                    aria-label={`Wunsch ${pref} entfernen`}
                    onClick={() => void handleRemoveWish(pref)}
                  >
                    <X size={12} />
                  </button>
                </span>
              ))}
            </div>
          )}
          <div className="feed-header-actions">
            <button
              type="button"
              className="btn sm primary"
              disabled={curating}
              onClick={() => void handleRequestFreshFeed()}
            >
              <Wand2 size={14} className={curating ? "spin" : ""} /> {curating ? "Fülle Feed…" : "Neu füllen"}
            </button>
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
      ) : filteredItems.length === 0 ? (
        <div className="empty-state feed-empty">
          <Sparkles size={30} style={{ color: "var(--accent-send)", marginBottom: 8 }} />
          <h3>{filter === "all" ? "Dein Feed ist noch leer" : "Keine Karten in dieser Kategorie"}</h3>
          <p className="muted">
            {filter === "all"
              ? "Nova und dein Bot-Team sammeln hier Wochenend-Tipps, lokale Neuigkeiten und proaktive Ideen aus deinem Alltag."
              : "Wähle eine andere Kategorie oder lass Nova frische Karten zusammenstellen."}
          </p>
          <button type="button" className="btn primary sm" disabled={curating} onClick={() => void handleRequestFreshFeed()}>
            <Wand2 size={15} className={curating ? "spin" : ""} /> {curating ? "Nova sammelt Tipps im Hintergrund…" : "Feed jetzt still füllen"}
          </button>
        </div>
      ) : (
        <div className="feed-list">
          {filteredItems.map((item) => {
            const prof = profileMap.get(item.bot);
            const botLabel = prof ? getBotVisual(prof).label : item.bot;
            const targetBot = prof ? prof.name : profileMap.has("nova-chief") ? "nova-chief" : profiles[0]?.name || "default";
            const discussText =
              item.discussPrompt ||
              `Lass uns kurz über diesen Feed-Hinweis sprechen: „${item.title}“ – ${item.body}`;
            return (
              <article
                key={item.id}
                className={`feed-card cat-${item.category}${freshItemIds.has(item.id) ? " is-fresh" : ""}`}
              >
                <div className="feed-card-head">
                  <span className={`feed-cat-icon cat-${item.category}`}>{categoryIcon(item.category)}</span>
                  <div className="feed-card-meta">
                    <span className="feed-cat-name">{categoryLabel(item.category)}</span>
                    <span className="feed-meta-dot">·</span>
                    <span className="feed-bot-name">{botLabel}</span>
                    <span className="feed-meta-dot">·</span>
                    <span className="feed-time">{formatRelativeTime(item.createdAt)}</span>
                  </div>
                  <button
                    type="button"
                    className="feed-dismiss-btn"
                    aria-label="Karte ausblenden"
                    title="Ausblenden"
                    onClick={() => void handleDismiss(item.id)}
                  >
                    <X size={15} />
                  </button>
                </div>

                <h2 className="feed-card-title">{item.title}</h2>
                <p className="feed-card-body">{item.body}</p>

                {item.imageUrl && !brokenImages[item.id] && (
                  <div className="feed-card-img-wrap">
                    <img
                      src={item.imageUrl}
                      alt={item.title}
                      loading="lazy"
                      onError={() => setBrokenImages((prev) => ({ ...prev, [item.id]: true }))}
                    />
                  </div>
                )}

                {item.highlight && (
                  <div className={`feed-highlight-box tone-${item.highlight.tone || "info"}`}>
                    {item.highlight.badge && (
                      <span className="feed-highlight-badge">{item.highlight.badge}</span>
                    )}
                    <div className="feed-highlight-title">{item.highlight.title}</div>
                    {item.highlight.subtitle && (
                      <div className="feed-highlight-sub">{item.highlight.subtitle}</div>
                    )}
                  </div>
                )}

                <div className="feed-card-footer">
                  <button
                    type="button"
                    className={`feed-action-btn like${item.liked ? " active" : ""}${justLikedId === item.id ? " just-liked" : ""}`}
                    aria-label={item.liked ? "Favorit entfernen" : "Gefällt mir"}
                    onClick={() => void handleLike(item)}
                  >
                    <Heart size={16} fill={item.liked ? "currentColor" : "none"} />
                  </button>

                  <button
                    type="button"
                    className={`feed-action-btn icon-only more${preferences.includes(`Mehr: ${categoryLabel(item.category)}`) ? " active" : ""}`}
                    aria-label={preferences.includes(`Mehr: ${categoryLabel(item.category)}`) ? "Mehr davon entfernen" : "Mehr davon"}
                    aria-pressed={preferences.includes(`Mehr: ${categoryLabel(item.category)}`)}
                    title={preferences.includes(`Mehr: ${categoryLabel(item.category)}`) ? `Aktiv: Mehr „${categoryLabel(item.category)}“ (tippen zum Entfernen)` : `Mehr „${categoryLabel(item.category)}“`}
                    onClick={() => void handleMoreLikeThis(item)}
                  >
                    <ThumbsUp size={14} fill={preferences.includes(`Mehr: ${categoryLabel(item.category)}`) ? "currentColor" : "none"} />
                  </button>

                  <button
                    type="button"
                    className="feed-action-btn icon-only"
                    aria-label="Weniger davon"
                    title={`Weniger „${categoryLabel(item.category)}“`}
                    onClick={() => void handleLessLikeThis(item)}
                  >
                    <ThumbsDown size={14} />
                  </button>

                  <button
                    type="button"
                    className="feed-action-btn"
                    onClick={() => onStartBotWithPrompt(targetBot, discussText)}
                  >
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
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
