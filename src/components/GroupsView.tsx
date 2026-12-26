import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  ArrowUp,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  FileText,
  Mic,
  MoreHorizontal,
  Paperclip,
  Plus,
  RefreshCw,
  Reply,
  Share2,
  Sparkles,
  Square,
  Trash2,
  Users,
  Volume2,
  X,
} from "lucide-react";
import type {
  HermesGroupsCapabilities,
  HermesProfile,
  HermesRoom,
  HermesRoomContext,
  HermesRoomEvent,
  HermesRoomMember,
  HermesRoomMemberActivity,
  HermesRoomState,
} from "../../shared/types";
import { buildGroupMembersPayload } from "../lib/botCollaboration";
import { isTransientNetworkError, type QueuedOfflineMessage } from "../lib/chatEnhancements";
import { failedAttempt, useOutbox } from "../lib/useOutbox";
import { usePictureWindow, useResumePoint } from "../lib/resumePoint";
import { useComposerText } from "../lib/composerText";
import { ComposerTextarea } from "./ComposerTextarea";
import { OfflineQueueStack } from "./ChatLiveStatusBar";
import { useModalDialog } from "../lib/useModalDialog";
import { getBotVisual, getProfileAvatarByName } from "../lib/botTheme";
import { memberActivityLabel } from "../lib/liveActivity";

const BrowserDesktopView = lazy(() => import("./BrowserDesktopView").then((m) => ({ default: m.BrowserDesktopView })));

/** Members as the bot names the user knows (not internal profile ids). */
function memberNames(members: HermesRoomMember[], profiles: HermesProfile[]): string {
  return members
    .map((m) => m.display_name || (m.profile ? getProfileAvatarByName(m.profile, profiles).label : "") || m.member_id || "Bot")
    .join(" · ");
}
import { formatRelativeTime, formatShortTime, randomClientId, toTimestampMs } from "../lib/format";
import { transcribeAudioBlob, uploadChatFile } from "../lib/hermesApi";
import { pruneUnusedBlobUrls } from "../lib/mediaLifecycle";
import {
  clearGroupAvatar,
  groupAvatarUrl,
  prepareGroupAvatarBlob,
  saveGroupAvatar,
  useGroupAvatars,
} from "../lib/groupAvatars";
import { hermesWs, UnconfirmedSubmission, type WsConnectionState } from "../lib/hermesWs";
import { BrowserHelpCard } from "./BrowserHelpCard";
import { SecretCard } from "./SecretCard";
import { BROWSER_DONE, BROWSER_HELP_HOURS, LOGIN_HOURS, LOOK_IN_ONE_PASSWORD, askInText, isRecentAsk, secretSavedText } from "../lib/secretAsk";
import { loadGroupDraft, saveGroupDraft } from "../lib/draftStore";
import {
  extractBotReactions,
  extractPackageCards,
  extractPocketPages,
  detectBotBrowserHelp,
  stripSecretRequestTag,
  type DetectedPocketPage,
} from "../lib/secretDetection";
import { buildReactionNotice, isReactionNotice } from "../lib/reactionNotice";
import { isContextCompactionMessage } from "../lib/unreadStore";
import { FloatingMessageMenu, plainPreview } from "./MessageMenu";
import { fetchSessionReactions, toggleSessionReaction, type BrowserDesktopInfo } from "../lib/hermesApi";
import type { GroupUnreadInfo } from "../lib/unreadStore";
import { BotAvatar } from "./BotAvatar";
import { ChatBackground } from "./ChatBackground";
import { ConfirmSheet } from "./ConfirmSheet";
import { ImageGenSheet } from "./ImageGenSheet";
import { PackageTrackingCard } from "./PackageTrackingCard";
import { PocketPageCard, PocketPageViewer } from "./InChatPromptCards";
import { extractPastedImages, shouldSubmitComposerOnKeyDown } from "../lib/composerKeys";
import { SafeMarkdown } from "./SafeMarkdown";
import { isTtsSupported, stopSpeaking, subscribeTtsState, toggleSpeakText } from "../lib/tts";
import { Sheet } from "./Sheet";

interface GroupsViewProps {
  profiles: HermesProfile[];
  avatars: Record<string, string>;
  unreadByGroup?: Record<string, GroupUnreadInfo>;
  wsState: WsConnectionState;
  selectedRoomId: string | null;
  onSelectRoom: (roomId: string | null) => void;
  onMarkGroupRead?: (roomId: string, latestSeq?: number, updatedAtMs?: number) => void;
  /**
   * Two columns on a wide screen: "list-only" never opens a room (the chosen one is highlighted), "chat-only"
   * shows the chosen room or a hint to pick one. "full" (default) switches between list and room like a phone.
   */
  layoutMode?: "full" | "list-only" | "chat-only";
}

export const GroupsView: React.FC<GroupsViewProps> = ({
  profiles,
  avatars,
  unreadByGroup = {},
  wsState,
  selectedRoomId,
  onSelectRoom,
  onMarkGroupRead,
  layoutMode = "full",
}) => {
  const [rooms, setRooms] = useState<HermesRoom[]>([]);
  // newest message per room for the list ("Mia: …"), read by the server from the room events
  const [roomPreviews, setRoomPreviews] = useState<Record<string, { text: string; at: number }>>({});
  const groupPics = useGroupAvatars(useMemo(() => rooms.map((r) => r.room_id), [rooms]));
  const [capabilities, setCapabilities] = useState<HermesGroupsCapabilities | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showCreateSheet, setShowCreateSheet] = useState(false);

  // Create group form state
  const [newName, setNewName] = useState("");
  const [selectedMembers, setSelectedMembers] = useState<string[]>([]);
  const [newPurpose, setNewPurpose] = useState("");
  const [newRouting, setNewRouting] = useState<"auto" | "everyone" | "lead">("auto");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const loadRooms = useCallback(async () => {
    if (wsState !== "connected") {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [caps, listRes] = await Promise.all([
        hermesWs.call<HermesGroupsCapabilities>("groups.capabilities", {}).catch(() => null),
        hermesWs.call<{ rooms?: HermesRoom[] }>("groups.list", {
          include_disbanded: false,
          limit: 50,
        }),
      ]);
      if (caps) setCapabilities(caps);
      setRooms(Array.isArray(listRes?.rooms) ? listRes.rooms : []);
      void fetch("/api/pocket/group-previews", { credentials: "same-origin" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { previews?: Record<string, { text: string; at: number }> } | null) => {
          if (d?.previews && typeof d.previews === "object") setRoomPreviews(d.previews);
        })
        .catch(() => undefined);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Gruppenräume konnten nicht geladen werden."
      );
    } finally {
      setLoading(false);
    }
  }, [wsState]);

  useEffect(() => {
    void loadRooms();
  }, [loadRooms]);

  useEffect(() => {
    return hermesWs.onEvent((ev) => {
      if (ev.type === "groups.changed") {
        void loadRooms();
      }
    });
  }, [loadRooms]);

  const seatableProfiles = useMemo(() => {
    if (capabilities?.seatable_profiles && capabilities.seatable_profiles.length > 0) {
      const allowed = new Set(capabilities.seatable_profiles);
      const matched = profiles.filter((p) => allowed.has(p.name));
      if (matched.length > 0) return matched;
    }
    return profiles;
  }, [capabilities, profiles]);

  const selectedRoom = useMemo(
    () => rooms.find((r) => r.room_id === selectedRoomId) || null,
    [rooms, selectedRoomId]
  );

  function toggleMember(name: string) {
    setSelectedMembers((prev) =>
      prev.includes(name) ? prev.filter((item) => item !== name) : [...prev, name]
    );
  }

  async function handleCreateGroup(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim()) {
      setCreateError("Bitte einen Gruppennamen eingeben.");
      return;
    }
    if (selectedMembers.length < 2) {
      setCreateError("Bitte mindestens 2 Hermes-Bots auswählen.");
      return;
    }
    setCreating(true);
    setCreateError(null);
    try {
      const roomId = randomClientId("room");
      const members = buildGroupMembersPayload(selectedMembers, profiles);
      const res = await hermesWs.call<{ room: HermesRoom }>("groups.create", {
        room_id: roomId,
        name: newName.trim(),
        members,
      });

      if (newPurpose.trim() || newRouting !== "auto") {
        await hermesWs
          .call("groups.context", {
            room_id: res.room.room_id,
            event_id: randomClientId("ctx"),
            purpose: newPurpose.trim(),
            notes: "",
            routing: newRouting,
            ...(newRouting === "lead" && members[0]?.member_id
              ? { lead_member_id: members[0].member_id }
              : {}),
          })
          .catch(() => {
            // Optional context setup
          });
      }

      setShowCreateSheet(false);
      setNewName("");
      setSelectedMembers([]);
      setNewPurpose("");
      setNewRouting("auto");
      await loadRooms();
      onSelectRoom(res.room.room_id);
    } catch (err) {
      setCreateError(
        err instanceof Error ? err.message : "Gruppe konnte nicht erstellt werden."
      );
    } finally {
      setCreating(false);
    }
  }

  if (layoutMode === "chat-only" && !selectedRoom) {
    return (
      <div className="desktop-chat-empty">
        <Users size={30} style={{ color: "var(--accent-indigo)" }} />
        <h3>{loading ? "Lade Gruppen…" : rooms.length === 0 ? "Noch keine Gruppenchats" : "Gruppe auswählen"}</h3>
        <p>{rooms.length === 0 ? "Lege links mit „Neue Gruppe“ eine an." : "Wähle links eine Gruppe, um den Chat hier zu öffnen."}</p>
      </div>
    );
  }

  if (selectedRoom && layoutMode !== "list-only") {
    return (
      <GroupRoomView
        key={selectedRoom.room_id}
        room={selectedRoom}
        profiles={profiles}
        avatars={avatars}
        wsState={wsState}
        hideBackButton={layoutMode === "chat-only"}
        onMarkGroupRead={onMarkGroupRead}
        onBack={() => {
          onSelectRoom(null);
          void loadRooms();
        }}
        onDisbanded={() => {
          onSelectRoom(null);
          void loadRooms();
        }}
      />
    );
  }

  return (
    <div>
      {wsState !== "connected" && (
        <div className="notice warn" style={{ marginBottom: 12 }}>
          <AlertCircle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>
            Gruppenchats nutzen das Hermes-Gateway über WebSocket. Verbindung:{" "}
            {wsState === "connecting" ? "wird aufgebaut…" : "getrennt"}.
          </span>
        </div>
      )}

      {error && (
        <div className="notice err" style={{ marginBottom: 12 }}>
          <AlertCircle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          <div style={{ flex: 1 }}>
            <div>{error}</div>
            <button
              type="button"
              className="btn sm"
              style={{ marginTop: 8 }}
              onClick={() => void loadRooms()}
            >
              <RefreshCw size={14} /> Erneut laden
            </button>
          </div>
        </div>
      )}

      <div className="section-header">
        <h2 className="section-title">Gruppenchats ({rooms.length})</h2>
        <div style={{ display: "flex", gap: 6 }}>
          <button
            type="button"
            className="icon-btn ghost"
            aria-label="Gruppen aktualisieren"
            style={{ minWidth: 34, minHeight: 34 }}
            onClick={() => void loadRooms()}
          >
            <RefreshCw size={15} />
          </button>
          <button
            type="button"
            className="btn sm primary"
            disabled={wsState !== "connected"}
            onClick={() => {
              setCreateError(null);
              setShowCreateSheet(true);
            }}
          >
            <Plus size={15} /> Neue Gruppe
          </button>
        </div>
      </div>

      {loading && rooms.length === 0 ? (
        <div className="empty-state">
          <p>Lade Gruppenräume vom Hermes-Gateway…</p>
        </div>
      ) : rooms.length === 0 ? (
        <div className="empty-state">
          <Users size={30} style={{ color: "var(--accent-indigo)" }} />
          <h3>Noch keine Gruppenchats</h3>
          <p>
            Erstelle eine Gruppe aus mehreren Hermes-Bots (z. B. Mika + Recherche + Entwickler),
            damit sie gemeinsam an Aufgaben arbeiten können.
          </p>
          <button
            type="button"
            className="btn primary"
            disabled={wsState !== "connected"}
            onClick={() => setShowCreateSheet(true)}
          >
            <Plus size={16} /> Erste Gruppe erstellen
          </button>
        </div>
      ) : (
        <div className="card-stack">
          {rooms.map((room) => {
            const unread = unreadByGroup[room.room_id];
            return (
              <button
                key={room.room_id}
                type="button"
                className={`bot-card ${unread ? "has-unread-card" : ""} ${layoutMode === "list-only" && room.room_id === selectedRoomId ? "is-selected" : ""}`}
                onClick={() => {
                  onMarkGroupRead?.(
                    room.room_id,
                    typeof room.latest_seq === "number" ? room.latest_seq : undefined,
                    toTimestampMs(room.updated_at) ?? Date.now()
                  );
                  onSelectRoom(room.room_id);
                }}
              >
                <div
                  className="avatar"
                  style={{ background: "linear-gradient(135deg, #6366f1 0%, #f59e0b 100%)", overflow: "hidden" }}
                >
                  {groupPics[room.room_id] ? (
                    <img
                      src={groupAvatarUrl(room.room_id, groupPics[room.room_id])}
                      alt=""
                      style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                    />
                  ) : (
                    <Users size={20} color="#090b10" />
                  )}
                </div>
                <div className="bot-card-body">
                  <div className="bot-card-row">
                    <span className="bot-card-name">{room.name}</span>
                    <div className="bot-list-right-meta">
                      <span
                        className={`bot-list-time ${unread ? "unread" : ""}`}
                      >
                        {formatRelativeTime(room.updated_at)}
                      </span>
                      {unread && (
                        <span
                          className="unread-badge"
                          aria-label="Neue Nachrichten in dieser Gruppe"
                        >
                          Neu
                        </span>
                      )}
                    </div>
                  </div>
                  <div className={`bot-card-meta ${unread ? "unread" : ""}`}>
                    {roomPreviews[room.room_id]?.text ||
                      memberNames(room.members, profiles)}
                  </div>
                </div>
                <ChevronRight size={18} style={{ color: "var(--text-muted)", flexShrink: 0 }} />
              </button>
            );
          })}
        </div>
      )}
      {!loading && rooms.length > 0 && rooms.length < 3 && (
        // v4.58.0: with one or two groups the tab was mostly empty; one quiet line says what else groups do.
        <p className="settings-hint groups-few-hint">
          Eine Gruppe lässt mehrere Bots gemeinsam an einem Thema arbeiten – zum Beispiel Planung,
          Recherche und Termine in einem Chat. Mit „Neue Gruppe“ legst du weitere an.
        </p>
      )}

      <Sheet
        open={showCreateSheet}
        onClose={() => {
          if (!creating) setShowCreateSheet(false);
        }}
      >
        <div className="sheet-header">
          <h2 className="sheet-title">Neue Bot-Gruppe</h2>
          <button
            type="button"
            className="icon-btn ghost"
            aria-label="Schließen"
            disabled={creating}
            onClick={() => setShowCreateSheet(false)}
          >
            <X size={20} />
          </button>
        </div>

        <form onSubmit={handleCreateGroup}>
          <div className="field">
            <label htmlFor="grp-name">Gruppenname</label>
            <input
              id="grp-name"
              className="input"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="z. B. Morgen-Briefing oder Projektteam"
              required
            />
          </div>

          <div className="field">
            <label>Teilnehmende Bots (mind. 2)</label>
            <div className="chip-row">
              {seatableProfiles.map((p) => {
                const vis = getBotVisual(p);
                const picked = selectedMembers.includes(p.name);
                return (
                  <button
                    key={p.name}
                    type="button"
                    className={`chip ${picked ? "selected" : ""}`}
                    onClick={() => toggleMember(p.name)}
                  >
                    <BotAvatar visual={vis} imageUrl={avatars[p.name]} size="xs" />
                    {vis.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="field">
            <label htmlFor="grp-routing">Zusammenarbeits-Modus</label>
            <select
              id="grp-routing"
              className="select"
              value={newRouting}
              onChange={(e) =>
                setNewRouting(e.target.value as "auto" | "everyone" | "lead")
              }
            >
              <option value="auto">Automatisch (passende Bots antworten)</option>
              <option value="everyone">Alle Bots antworten nacheinander</option>
              <option value="lead">Lead-Bot koordiniert die Runde</option>
            </select>
          </div>

          <div className="field">
            <label htmlFor="grp-purpose">Ziel / Kontext (optional)</label>
            <textarea
              id="grp-purpose"
              className="textarea"
              value={newPurpose}
              onChange={(e) => setNewPurpose(e.target.value)}
              placeholder="Woran soll diese Gruppe gemeinsam arbeiten?"
            />
          </div>

          {createError && (
            <div className="notice err" style={{ marginBottom: 12 }}>
              <AlertCircle size={17} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{createError}</span>
            </div>
          )}

          <button type="submit" className="btn primary full" disabled={creating}>
            {creating ? "Erstelle Gruppe…" : "Gruppe erstellen"}
          </button>
        </form>
      </Sheet>
    </div>
  );
};

// ── Active Group Room View ────────────────────────────────────────────────────

interface GroupRoomViewProps {
  room: HermesRoom;
  profiles: HermesProfile[];
  avatars: Record<string, string>;
  wsState: WsConnectionState;
  hideBackButton?: boolean;
  onMarkGroupRead?: (roomId: string, latestSeq?: number, updatedAtMs?: number) => void;
  onBack: () => void;
  onDisbanded: () => void;
}

const GroupRoomView: React.FC<GroupRoomViewProps> = ({
  room,
  profiles,
  avatars,
  wsState,
  hideBackButton = false,
  onMarkGroupRead,
  onBack,
  onDisbanded,
}) => {
  const [events, setEvents] = useState<HermesRoomEvent[]>([]);
  const roomPicVersion = useGroupAvatars(useMemo(() => [room.room_id], [room.room_id]))[room.room_id];
  const [savingPic, setSavingPic] = useState(false);
  const [showPicGen, setShowPicGen] = usePictureWindow(`group:${room.room_id}`);
  const [showPicLightbox, setShowPicLightbox] = useState(false);
  const picLightboxRef = useRef<HTMLDivElement | null>(null);
  useModalDialog(showPicLightbox, () => setShowPicLightbox(false), picLightboxRef);
  const picInputRef = useRef<HTMLInputElement | null>(null);
  const [roomState, setRoomState] = useState<HermesRoomState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { composer, hasText, setInput } = useComposerText(() => loadGroupDraft(room.room_id));
  const [attachments, setAttachments] = useState<
    Array<{ id: string; file: File; isImage: boolean; previewUrl?: string }>
  >([]);
  const [uploadingAttachments, setUploadingAttachments] = useState(false);
  const [sending, setSending] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const createdBlobUrlsRef = useRef<Set<string>>(new Set());
  const inFlightAttachmentsRef = useRef<typeof attachments>([]);
  const sendQueuedRef = useRef<(text?: string, item?: QueuedOfflineMessage) => Promise<void>>(async () => undefined);
  const outbox = useOutbox(
    `group:${room.room_id}`, false, room.room_id, wsState === "connected" && !uploadingAttachments, sendQueuedRef
  );
  /** Text messages on their way right now: shown at once, before Hermes confirms them. */
  const [onTheWay, setOnTheWay] = useState<QueuedOfflineMessage[]>([]);

  useEffect(() => {
    const save = () => saveGroupDraft(room.room_id, composer.get());
    save();
    return composer.subscribe(save);
  }, [room.room_id, composer]);

  const [showContextSheet, setShowContextSheet] = useState(showPicGen);
  const [purpose, setPurpose] = useState("");
  const [notes, setNotes] = useState("");
  const [routing, setRouting] = useState<"auto" | "everyone" | "lead">("auto");
  const [savingContext, setSavingContext] = useState(false);
  const [confirmDisband, setConfirmDisband] = useState(false);
  const [disbanding, setDisbanding] = useState(false);
  const [openPocketPage, setOpenPocketPage] = useState<DetectedPocketPage | null>(null);
  const [replyTo, setReplyTo] = useState<{ author: string; excerpt: string } | null>(null);
  const [contextMsg, setContextMsg] = useState<{ author: string; text: string; eventId?: string; bot?: string } | null>(null);
  const [burstReaction, setBurstReaction] = useState<{ eventId: string; emoji: string } | null>(null);
  const burstTimerRef = useRef<number | null>(null);
  const triggerReactionBurst = useCallback((eventId: string, emoji: string) => {
    setBurstReaction({ eventId, emoji });
    if (burstTimerRef.current !== null) window.clearTimeout(burstTimerRef.current);
    burstTimerRef.current = window.setTimeout(() => {
      setBurstReaction(null);
      burstTimerRef.current = null;
    }, 750);
  }, []);
  const [roomReactions, setRoomReactions] = useState<Record<string, string[]>>({});
  useEffect(() => {
    let cancelled = false;
    void fetchSessionReactions(room.room_id).then((r) => {
      if (!cancelled) setRoomReactions(r);
    });
    return () => {
      cancelled = true;
    };
  }, [room.room_id]);
  const [speakingKey, setSpeakingKey] = useState<string | null>(null);
  useEffect(() => {
    const unsub = subscribeTtsState(setSpeakingKey);
    return () => {
      unsub();
      stopSpeaking();
    };
  }, []);
  const [copiedEventId, setCopiedEventId] = useState<string | null>(null);
  const [voiceState, setVoiceState] = useState<"idle" | "recording" | "transcribing">("idle");

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const cursorRef = useRef<number>(0);
  const scrollTimersRef = useRef<number[]>([]);
  const scrollRafRef = useRef<number | null>(null);
  const isUserTouchingRef = useRef(false);
  const userHasScrolledRef = useRef(false);
  const lastUserScrollAtRef = useRef(0);
  const isNearBottomRef = useRef(true);
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressStartRef = useRef<{ x: number; y: number } | null>(null);
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const mountedRef = useRef(true);
  const syncInFlightRef = useRef(false);

  const stopDictation = useCallback(() => {
    try {
      if (mediaRecRef.current && mediaRecRef.current.state !== "inactive") {
        mediaRecRef.current.onstop = null;
        mediaRecRef.current.stop();
        mediaRecRef.current.stream.getTracks().forEach((t) => t.stop());
      }
    } catch {
      // ignore
    }
    mediaRecRef.current = null;
    setVoiceState("idle");
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopDictation();
      if (burstTimerRef.current !== null) {
        window.clearTimeout(burstTimerRef.current);
        burstTimerRef.current = null;
      }
      if (longPressTimerRef.current !== null) {
        window.clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
      for (const url of createdBlobUrlsRef.current) {
        try {
          URL.revokeObjectURL(url);
        } catch {
          // ignore
        }
      }
      createdBlobUrlsRef.current.clear();
    };
  }, [stopDictation]);

  useEffect(() => {
    const keepAttachments =
      inFlightAttachmentsRef.current.length > 0
        ? [...attachments, ...inFlightAttachmentsRef.current]
        : attachments;
    pruneUnusedBlobUrls(createdBlobUrlsRef.current, keepAttachments, []);
  }, [attachments]);

  function handleAddFiles(fileList: FileList | File[] | null) {
    if (!fileList || fileList.length === 0) return;
    const incoming = Array.from(fileList);
    const added = incoming.slice(0, 8).map((file) => {
      const isImage = file.type.startsWith("image/");
      const previewUrl = isImage ? URL.createObjectURL(file) : undefined;
      if (previewUrl) createdBlobUrlsRef.current.add(previewUrl);
      return { id: randomClientId("gatt"), file, isImage, previewUrl };
    });
    setAttachments((prev) => {
      const combined = [...prev, ...added];
      const kept = combined.slice(0, 8);
      const dropped = combined.slice(8);
      for (const d of dropped) {
        if (d.previewUrl) {
          URL.revokeObjectURL(d.previewUrl);
          createdBlobUrlsRef.current.delete(d.previewUrl);
        }
      }
      if (dropped.length > 0 || incoming.length > 8) {
        setError("Maximal 8 Anhänge pro Nachricht.");
      }
      return kept;
    });
  }

  function removeAttachment(id: string) {
    setAttachments((prev) => {
      const target = prev.find((a) => a.id === id);
      if (target?.previewUrl) {
        URL.revokeObjectURL(target.previewUrl);
        createdBlobUrlsRef.current.delete(target.previewUrl);
      }
      return prev.filter((a) => a.id !== id);
    });
  }

  const cancelLongPress = useCallback(() => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressStartRef.current = null;
  }, []);

  const startLongPress = useCallback(
    (e: React.TouchEvent, author: string, text: string, eventId?: string, bot?: string) => {
      if (e.touches.length !== 1 || !text.trim()) return;
      cancelLongPress();
      const t = e.touches[0];
      longPressStartRef.current = { x: t.clientX, y: t.clientY };
      longPressTimerRef.current = window.setTimeout(() => {
        longPressTimerRef.current = null;
        longPressStartRef.current = null;
        try {
          navigator.vibrate?.(12);
        } catch {
          // ignore
        }
        setContextMsg({ author, text, eventId, bot });
      }, 420);
    },
    [cancelLongPress]
  );

  const moveLongPress = useCallback(
    (e: React.TouchEvent) => {
      const start = longPressStartRef.current;
      if (!start || e.touches.length !== 1) return;
      const t = e.touches[0];
      if (Math.abs(t.clientX - start.x) > 10 || Math.abs(t.clientY - start.y) > 10) {
        cancelLongPress();
      }
    },
    [cancelLongPress]
  );

  const handleToggleDictation = useCallback(async () => {
    if (voiceState === "transcribing") return;
    if (voiceState === "recording") {
      try {
        mediaRecRef.current?.stop();
      } catch {
        setVoiceState("idle");
      }
      return;
    }
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      setError("Audio-Aufnahme wird in diesem Browser leider nicht unterstützt.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mountedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      const mimeType = MediaRecorder.isTypeSupported("audio/mp4")
        ? "audio/mp4"
        : MediaRecorder.isTypeSupported("audio/webm")
          ? "audio/webm"
          : "";
      const rec = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      audioChunksRef.current = [];
      rec.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        mediaRecRef.current = null;
        const blob = new Blob(audioChunksRef.current, { type: rec.mimeType || "audio/mp4" });
        if (blob.size < 200 || !mountedRef.current) {
          if (mountedRef.current) setVoiceState("idle");
          return;
        }
        setVoiceState("transcribing");
        void transcribeAudioBlob(blob)
          .then(({ transcript }) => {
            if (transcript && mountedRef.current) {
              setInput((prev) => (prev.trim() ? `${prev.trim()} ${transcript}` : transcript));
            }
          })
          .catch((err) => {
            if (mountedRef.current) {
              setError(
                err instanceof Error ? err.message : "Spracherkennung fehlgeschlagen."
              );
            }
          })
          .finally(() => {
            if (mountedRef.current) setVoiceState("idle");
          });
      };
      mediaRecRef.current = rec;
      setVoiceState("recording");
      rec.start(250);
    } catch {
      if (mountedRef.current) {
        setError("Mikrofonzugriff wurde nicht erlaubt.");
        setVoiceState("idle");
      }
    }
  }, [voiceState]);

  const cancelPendingScrollSettle = useCallback(() => {
    for (const id of scrollTimersRef.current) window.clearTimeout(id);
    scrollTimersRef.current = [];
    if (scrollRafRef.current !== null) {
      window.cancelAnimationFrame(scrollRafRef.current);
      scrollRafRef.current = null;
    }
  }, []);

  const isUserActivelyScrolling = useCallback(() => {
    if (isUserTouchingRef.current) return true;
    return userHasScrolledRef.current && Date.now() - lastUserScrollAtRef.current < 450;
  }, []);

  const handleGroupScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (userHasScrolledRef.current) {
      lastUserScrollAtRef.current = Date.now();
    }
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    isNearBottomRef.current = distanceFromBottom < 140;
    if (distanceFromBottom <= 24 && !isUserTouchingRef.current) {
      userHasScrolledRef.current = false;
    }
  }, []);

  const scrollToBottom = useCallback(
    (force = false) => {
      if (force) {
        userHasScrolledRef.current = false;
        lastUserScrollAtRef.current = 0;
        isNearBottomRef.current = true;
      } else if (userHasScrolledRef.current || isUserActivelyScrolling() || !isNearBottomRef.current) {
        return;
      }
      if (scrollRafRef.current !== null) {
        window.cancelAnimationFrame(scrollRafRef.current);
      }
      scrollRafRef.current = requestAnimationFrame(() => {
        scrollRafRef.current = null;
        const el = scrollRef.current;
        if (!el) return;
        if (!force && (userHasScrolledRef.current || isUserActivelyScrolling())) return;
        const targetTop = Math.max(0, el.scrollHeight - el.clientHeight);
        if (targetTop - el.scrollTop > 2) {
          el.scrollTop = targetTop;
        }
        isNearBottomRef.current = true;
      });
    },
    [isUserActivelyScrolling]
  );

  const scrollToBottomWithSettle = useCallback(
    (force = false) => {
      if (!force && (userHasScrolledRef.current || isUserActivelyScrolling() || !isNearBottomRef.current)) {
        return;
      }
      cancelPendingScrollSettle();
      scrollToBottom(force);
      for (const delay of [60, 180, 340]) {
        scrollTimersRef.current.push(window.setTimeout(() => scrollToBottom(false), delay));
      }
    },
    [cancelPendingScrollSettle, isUserActivelyScrolling, scrollToBottom]
  );

  useEffect(() => {
    const onViewportChange = (ev: Event) => {
      const detail = (ev as CustomEvent<{ keyboardOpen?: boolean }>).detail;
      if (detail?.keyboardOpen) {
        scrollToBottomWithSettle(true);
      }
    };
    window.addEventListener("hp:viewport-change", onViewportChange);
    return () => {
      window.removeEventListener("hp:viewport-change", onViewportChange);
      cancelPendingScrollSettle();
    };
  }, [cancelPendingScrollSettle, scrollToBottomWithSettle]);

  const syncRoom = useCallback(
    async (incremental = false) => {
      if (hermesWs.getState() !== "connected") return;
      if (incremental && syncInFlightRef.current) return;
      syncInFlightRef.current = true;
      const targetRoomId = room.room_id;
      try {
        const [stateRes, firstLog] = await Promise.all([
          hermesWs.call<HermesRoomState>("groups.state", { room_id: targetRoomId }),
          hermesWs.call<{
            events: HermesRoomEvent[];
            cursor: number;
            latest_seq: number;
          }>("groups.log", {
            room_id: targetRoomId,
            since_seq: incremental ? cursorRef.current : 0,
            limit: 120,
          }),
        ]);
        if (!mountedRef.current) return;

        // Follow subsequent pages if a room has >120 events so the newest are never missing on open (the cap only stops a runaway)
        const allIncoming: HermesRoomEvent[] = Array.isArray(firstLog?.events) ? [...firstLog.events] : [];
        let cursor = typeof firstLog?.cursor === "number" ? firstLog.cursor : 0;
        let latestFromLog = typeof firstLog?.latest_seq === "number" ? firstLog.latest_seq : 0;
        for (let page = 0; !incremental && page < 100 && cursor > 0 && cursor < latestFromLog; page++) {
          const nextLog = await hermesWs
            .call<{ events: HermesRoomEvent[]; cursor: number; latest_seq: number }>("groups.log", {
              room_id: targetRoomId,
              since_seq: cursor,
              limit: 120,
            })
            .catch(() => null);
          if (!mountedRef.current || !nextLog) break;
          const batch = Array.isArray(nextLog.events) ? nextLog.events : [];
          if (batch.length === 0) break;
          allIncoming.push(...batch);
          const nextCursor = typeof nextLog.cursor === "number" ? nextLog.cursor : cursor;
          if (nextCursor <= cursor) break;
          cursor = nextCursor;
          if (typeof nextLog.latest_seq === "number") latestFromLog = Math.max(latestFromLog, nextLog.latest_seq);
        }

        if (!mountedRef.current) return;
        setRoomState(stateRes);
        const ctx: HermesRoomContext | null | undefined = stateRes?.context;
        if (!incremental && ctx) {
          setPurpose(ctx.purpose || "");
          setNotes(ctx.notes || "");
          if (ctx.routing) setRouting(ctx.routing);
        }

        if (incremental && allIncoming.length > 0) {
          setEvents((prev) => {
            const seen = new Set(prev.map((e) => e.event_id));
            const merged = [...prev];
            for (const ev of allIncoming) {
              if (!seen.has(ev.event_id)) merged.push(ev);
            }
            return merged.sort((a, b) => a.seq - b.seq);
          });
          scrollToBottomWithSettle();
        } else if (!incremental) {
          setEvents(allIncoming);
          scrollToBottomWithSettle();
        }
        if (cursor > 0) {
          cursorRef.current = Math.max(cursorRef.current, cursor);
        }
        const latestSeq = Math.max(
          latestFromLog,
          typeof stateRes?.latest_seq === "number" ? stateRes.latest_seq : 0,
          cursorRef.current
        );
        onMarkGroupRead?.(targetRoomId, latestSeq, Date.now());
        setError(null);
      } catch (err) {
        if (mountedRef.current) {
          setError(
            err instanceof Error ? err.message : "Gruppenverlauf konnte nicht synchronisiert werden."
          );
        }
      } finally {
        syncInFlightRef.current = false;
        if (mountedRef.current) setLoading(false);
      }
    },
    [onMarkGroupRead, room.room_id, scrollToBottomWithSettle, wsState]
  );

  const loadedRoomIdRef = useRef<string | null>(null);

  useEffect(() => {
    const isDifferentRoom = loadedRoomIdRef.current !== room.room_id;
    if (isDifferentRoom) {
      loadedRoomIdRef.current = room.room_id;
      cursorRef.current = 0;
      userHasScrolledRef.current = false;
      lastUserScrollAtRef.current = 0;
      isNearBottomRef.current = true;
      cancelPendingScrollSettle();
      setInput(loadGroupDraft(room.room_id));
      setLoading(true);
      void syncRoom(false);
      return;
    }
    if (wsState === "connected") {
      // Catch up incrementally after a brief WebSocket drop without blanking rendered messages
      void syncRoom(cursorRef.current > 0);
    }
  }, [room.room_id, wsState, cancelPendingScrollSettle, syncRoom]);

  // Catch up immediately when returning to the app from iOS lockscreen / background
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible" && wsState === "connected") {
        void syncRoom(cursorRef.current > 0);
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [syncRoom, wsState]);

  useEffect(() => {
    return hermesWs.onEvent((ev) => {
      if (ev.type === "groups.changed") {
        void syncRoom(true);
      }
    });
  }, [syncRoom]);

  const activities: HermesRoomMemberActivity[] = useMemo(() => {
    const raw =
      roomState?.driver_status?.member_activity ||
      roomState?.activities ||
      roomState?.active_members ||
      [];
    return Array.isArray(raw) ? raw : [];
  }, [roomState]);

  const anyBotBusy =
    Boolean(roomState?.driver_status?.working) ||
    activities.some((a) => a.status === "running" || a.status === "queued");
  // Locked while bots are working or a message is still waiting: after a restart this group opens again.
  useResumePoint(anyBotBusy || outbox.items.length > 0 ? { room: room.room_id } : null);

  // Backstop poll while bots are actively discussing so replies appear immediately
  useEffect(() => {
    if (!anyBotBusy || wsState !== "connected") return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void syncRoom(true);
      }
    }, 2200);
    return () => window.clearInterval(timer);
  }, [anyBotBusy, syncRoom, wsState]);

  /** Sends one text. If the connection fails it waits in the outbox; Hermes recognises a repeat by its id. */
  async function deliver(entry: QueuedOfflineMessage) {
    setOnTheWay((prev) => [...prev.filter((i) => i.id !== entry.id), entry]);
    try {
      const res = await hermesWs.call<{ event?: HermesRoomEvent }>("groups.send", {
        room_id: room.room_id,
        event_id: entry.id,
        payload: { text: entry.text, thread_id: room.room_id },
      });
      outbox.remove(entry.id);
      const sent = res?.event;
      if (sent?.event_id && typeof sent.seq === "number") {
        setEvents((prev) =>
          prev.some((e) => e.event_id === sent.event_id) ? prev : [...prev, sent].sort((a, b) => a.seq - b.seq)
        );
      }
      setError(null);
      void syncRoom(true);
    } catch (err) {
      const transient = err instanceof UnconfirmedSubmission || isTransientNetworkError(err);
      outbox.put(failedAttempt(entry, transient));
      if (!transient) setError(err instanceof Error ? err.message : "Gruppennachricht fehlgeschlagen.");
    } finally {
      if (mountedRef.current) setOnTheWay((prev) => prev.filter((i) => i.id !== entry.id));
    }
  }
  sendQueuedRef.current = async (_text, item) => {
    if (item) await deliver(item);
  };

  async function handleSend() {
    stopDictation();
    const rawText = (textareaRef.current?.value ?? composer.get()).trim();
    const pendingFiles = attachments;
    if (!rawText && pendingFiles.length === 0) return;
    if (pendingFiles.length === 0) {
      const entry: QueuedOfflineMessage = {
        id: randomClientId("msg"),
        text: replyTo ? `> ${replyTo.author}: ${replyTo.excerpt}\n\n${rawText}` : rawText,
        createdAt: Date.now(),
        session: room.room_id,
      };
      setInput("");
      saveGroupDraft(room.room_id, "");
      setReplyTo(null);
      if (textareaRef.current) textareaRef.current.value = "";
      // Guard against late iOS keyboard dictation commits arriving right after send
      window.setTimeout(() => setInput((cur) => (cur.trim() === rawText ? "" : cur)), 90);
      // Offline, or earlier messages still waiting: line up behind them.
      if (wsState !== "connected" || outbox.items.some((i) => !i.paused)) outbox.put(entry);
      else void deliver(entry);
      scrollToBottomWithSettle(true);
      return;
    }
    if (wsState !== "connected") {
      setError("Gerade offline. Fotos und Dateien lassen sich erst mit Verbindung senden.");
      return;
    }
    const previousReply = replyTo;
    if (pendingFiles.length > 0) {
      inFlightAttachmentsRef.current = pendingFiles;
    }
    setSending(true);
    setError(null);
    setInput("");
    saveGroupDraft(room.room_id, "");
    setAttachments([]);
    setReplyTo(null);
    if (textareaRef.current) {
      textareaRef.current.value = "";
    }
    const clearGuardTimer = window.setTimeout(() => {
      setInput((cur) => (cur.trim() === rawText ? "" : cur));
    }, 90);
    try {
      const mediaLines: string[] = [];
      if (pendingFiles.length > 0) {
        setUploadingAttachments(true);
        for (const item of pendingFiles) {
          const uploaded = await uploadChatFile(item.file);
          if (uploaded?.path) {
            mediaLines.push(`MEDIA:${uploaded.path}`);
          }
        }
        setUploadingAttachments(false);
      }
      const baseText = [rawText, ...mediaLines].filter(Boolean).join("\n");
      if (!baseText) {
        throw new Error("Anhang konnte nicht hochgeladen werden.");
      }
      const text = previousReply ? `> ${previousReply.author}: ${previousReply.excerpt}\n\n${baseText}` : baseText;
      await hermesWs.call("groups.send", {
        room_id: room.room_id,
        event_id: randomClientId("msg"),
        payload: {
          text,
          thread_id: room.room_id,
        },
      });
      inFlightAttachmentsRef.current = [];
      await syncRoom(true);
    } catch (err) {
      window.clearTimeout(clearGuardTimer);
      setUploadingAttachments(false);
      const unconfirmed = err instanceof UnconfirmedSubmission;
      setInput(rawText);
      if (pendingFiles.length > 0) setAttachments(pendingFiles);
      inFlightAttachmentsRef.current = [];
      if (previousReply) setReplyTo(previousReply);
      setError(
        unconfirmed
          ? "Versand nicht bestätigt – die Gruppe arbeitet eventuell bereits. Bitte Verlauf prüfen, bevor du erneut sendest."
          : err instanceof Error
            ? err.message
            : "Gruppennachricht fehlgeschlagen."
      );
      if (unconfirmed && hermesWs.getState() === "connected") {
        void syncRoom(true);
      }
    } finally {
      setSending(false);
    }
  }

  async function handleStopRoom() {
    try {
      await hermesWs.call("groups.stop", { room_id: room.room_id });
      await syncRoom(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Konnte Bot-Runde nicht stoppen.");
    }
  }

  async function handleSaveContext(e: React.FormEvent) {
    e.preventDefault();
    setSavingContext(true);
    try {
      const leadId = room.members[0]?.member_id || room.members[0]?.handle || undefined;
      await hermesWs.call("groups.context", {
        room_id: room.room_id,
        event_id: randomClientId("ctx"),
        purpose: purpose.trim(),
        notes: notes.trim(),
        routing,
        ...(routing === "lead" && leadId ? { lead_member_id: leadId } : {}),
      });
      setShowContextSheet(false);
      await syncRoom(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gruppenkontext konnte nicht gespeichert werden.");
    } finally {
      setSavingContext(false);
    }
  }

  async function handlePickRoomPic(file: File | undefined) {
    if (!file) return;
    setSavingPic(true);
    try {
      await saveGroupAvatar(room.room_id, await prepareGroupAvatarBlob(file));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gruppenbild konnte nicht gespeichert werden.");
    } finally {
      setSavingPic(false);
    }
  }

  async function handleRemoveRoomPic() {
    setSavingPic(true);
    try {
      await clearGroupAvatar(room.room_id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gruppenbild konnte nicht entfernt werden.");
    } finally {
      setSavingPic(false);
    }
  }

  async function handleDisbandRoom() {
    setDisbanding(true);
    try {
      await hermesWs.call("groups.disband", {
        room_id: room.room_id,
        cancel_id: randomClientId("disband"),
      });
      saveGroupDraft(room.room_id, "");
      setConfirmDisband(false);
      onDisbanded();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gruppe konnte nicht aufgelöst werden.");
    } finally {
      setDisbanding(false);
    }
  }

  const eventText = (ev: (typeof events)[number]): string => {
    const p = ev.payload as Record<string, unknown>;
    return typeof p.text === "string" ? p.text : typeof p.content === "string" ? p.content : typeof p.message === "string" ? p.message : "";
  };
  const visibleEvents = useMemo(
    () =>
      events.filter((ev) => {
        if (ev.kind === "message.user") {
          const t = eventText(ev);
          return !isReactionNotice(t) && !isContextCompactionMessage(t);
        }
        if (ev.kind === "message.member") {
          const t = eventText(ev).trim();
          return (
            !isContextCompactionMessage(t) &&
            !/^(?:\[SILENT\]|\[?NO_REPLY\]?)$/i.test(t) &&
            !/^(?:\[REACT:\s*[^\]]+\]\s*)+$/i.test(t)
          );
        }
        return ev.kind === "room.context_set" || ev.kind === "turn.failed" || ev.kind === "member.unavailable";
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [events]
  );
  // Like the direct chat: the action row only under the newest bot message (others: long-press menu).
  const [dismissedAsk, setDismissedAsk] = useState("");
  const [helpDesk, setHelpDesk] = useState<{ eventId: string; bot: string; label: string; desktop: BrowserDesktopInfo } | null>(null);
  /** The newest login or browser help a bot asked for since the user last wrote. */
  const openAskEventId = useMemo(() => {
    for (let k = visibleEvents.length - 1; k >= 0; k--) {
      const ev = visibleEvents[k];
      if (ev.kind === "message.user") return null;
      if (ev.kind === "message.member" && (askInText(eventText(ev)) || detectBotBrowserHelp(eventText(ev))))
        return isRecentAsk(ev.created_at, askInText(eventText(ev)) ? LOGIN_HOURS : BROWSER_HELP_HOURS) ? ev.event_id : null;
    }
    return null;
  }, [visibleEvents]);
  function answerAsk(eventId: string, text: string) {
    setDismissedAsk(eventId);
    const entry: QueuedOfflineMessage = { id: randomClientId("msg"), text, createdAt: Date.now(), session: room.room_id };
    if (wsState !== "connected" || outbox.items.some((i) => !i.paused)) outbox.put(entry);
    else void deliver(entry);
  }
  const newestMemberEventId = useMemo(() => {
    for (let k = visibleEvents.length - 1; k >= 0; k--) if (visibleEvents[k].kind === "message.member") return visibleEvents[k].event_id;
    return null;
  }, [visibleEvents]);
  const botReactionsByEvent = useMemo(() => {
    const map: Record<string, string[]> = {};
    let lastUser: string | null = null;
    for (const ev of events) {
      if (ev.kind === "message.user" && !isReactionNotice(eventText(ev))) lastUser = ev.event_id;
      else if (ev.kind === "message.member" && lastUser) {
        const emojis = extractBotReactions(eventText(ev));
        if (emojis.length) map[lastUser] = Array.from(new Set([...(map[lastUser] || []), ...emojis]));
      }
    }
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events]);

  const toggleRoomReaction = (eventId: string, emoji: string) => {
    setRoomReactions((prev) => {
      const cur = prev[eventId] || [];
      const next = cur.includes(emoji) ? cur.filter((e) => e !== emoji) : [...cur, emoji];
      const copy = { ...prev };
      if (next.length) copy[eventId] = next;
      else delete copy[eventId];
      return copy;
    });
    void toggleSessionReaction(room.room_id, eventId, emoji)
      .then(setRoomReactions)
      .catch(() => null);
  };

  /** Sends the hidden note to the room, addressed to the bot whose message got the emoji. */
  const notifyBotOfReaction = (emoji: string, text: string, bot: string, label: string) => {
    if (wsState !== "connected") return;
    const note =
      buildReactionNotice([{ emoji, text }]) +
      ` Gemeint ist nur ${label} (@${bot}); alle anderen Bots antworten darauf mit [SILENT].`;
    void hermesWs
      .call("groups.send", {
        room_id: room.room_id,
        event_id: randomClientId("msg"),
        payload: { text: note, thread_id: room.room_id },
      })
      .then(() => syncRoom(true))
      .catch(() => null);
  };

  const renderReactionPills = (eventId: string) => {
    const mine = roomReactions[eventId] || [];
    const all = Array.from(new Set([...mine, ...(botReactionsByEvent[eventId] || [])]));
    if (all.length === 0) return null;
    return (
      <div className="msg-reactions-row" aria-label="Reaktionen">
        {all.map((emoji) => (
          <button
            key={emoji}
            type="button"
            className={`msg-reaction-pill${mine.includes(emoji) ? " mine" : ""}${burstReaction?.eventId === eventId && burstReaction.emoji === emoji ? " just-burst" : ""}`}
            onClick={() => toggleRoomReaction(eventId, emoji)}
          >
            <span>{emoji}</span>
          </button>
        ))}
      </div>
    );
  };

  return (
    <div
      className="chat-screen"
      onTouchStart={(e) => {
        if (hideBackButton || e.touches.length !== 1) return;
        const t = e.touches[0];
        swipeStartRef.current = t.clientX <= 28 ? { x: t.clientX, y: t.clientY } : null;
      }}
      onTouchEnd={(e) => {
        const start = swipeStartRef.current;
        swipeStartRef.current = null;
        if (hideBackButton || !start || e.changedTouches.length !== 1) return;
        const t = e.changedTouches[0];
        const dx = t.clientX - start.x;
        const dy = Math.abs(t.clientY - start.y);
        if (dx > 72 && dx > dy * 1.6) {
          onBack();
        }
      }}
    >
      <ChatBackground />
      <header className="chat-floating-header">
        {!hideBackButton ? (
          <button
            type="button"
            className="glass-circle-btn"
            aria-label="Zurück zu Gruppen"
            onClick={onBack}
          >
            <ChevronLeft size={22} />
          </button>
        ) : (
          <div style={{ width: 42, flexShrink: 0 }} aria-hidden="true" />
        )}

        <div className="glass-title-pill-group">
          <button
            type="button"
            className="glass-avatar-trigger"
            aria-label={`Gruppenbild von ${room.name} groß anzeigen`}
            onClick={() => setShowPicLightbox(true)}
          >
            <div
              className="avatar sm"
              style={{
                width: 30,
                height: 30,
                borderRadius: "50%",
                overflow: "hidden",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                background: "linear-gradient(135deg, #6366f1 0%, #f59e0b 100%)",
              }}
            >
              {roomPicVersion ? (
                <img
                  src={groupAvatarUrl(room.room_id, roomPicVersion)}
                  alt=""
                  style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                />
              ) : (
                <Users size={16} color="#090b10" />
              )}
            </div>
          </button>
          <button type="button" className="glass-title-trigger" onClick={() => setShowContextSheet(true)}>
            <span className="glass-title-pill-label">{room.name}</span>
          </button>
        </div>

        <button
          type="button"
          className="glass-circle-btn"
          aria-label="Gruppenkontext bearbeiten"
          onClick={() => setShowContextSheet(true)}
        >
          <MoreHorizontal size={20} />
        </button>
      </header>

      <div
        ref={scrollRef}
        className="chat-messages"
        onScroll={handleGroupScroll}
        onTouchStart={() => {
          isUserTouchingRef.current = true;
          userHasScrolledRef.current = true;
          lastUserScrollAtRef.current = Date.now();
          cancelPendingScrollSettle();
        }}
        onTouchEnd={() => {
          isUserTouchingRef.current = false;
          lastUserScrollAtRef.current = Date.now();
          const el = scrollRef.current;
          if (el && el.scrollHeight - el.scrollTop - el.clientHeight <= 24) {
            userHasScrolledRef.current = false;
          }
        }}
        onTouchCancel={() => {
          isUserTouchingRef.current = false;
          lastUserScrollAtRef.current = Date.now();
          const el = scrollRef.current;
          if (el && el.scrollHeight - el.scrollTop - el.clientHeight <= 24) {
            userHasScrolledRef.current = false;
          }
        }}
        onWheel={() => {
          userHasScrolledRef.current = true;
          lastUserScrollAtRef.current = Date.now();
          cancelPendingScrollSettle();
        }}
      >
        {error && (
          <div className="notice err">
            <AlertCircle size={17} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{error}</span>
          </div>
        )}

        {loading && visibleEvents.length === 0 ? (
          <div className="empty-state">
            <p>Lade Gruppennachrichten…</p>
          </div>
        ) : visibleEvents.length === 0 ? (
          <div className="empty-state" style={{ marginTop: 20 }}>
            <h3>{room.name}</h3>
            <p>
              Schreibe eine Aufgabe in die Runde – die beteiligten Bots antworten direkt im
              Hermes-Gruppenraum.
            </p>
          </div>
        ) : (
          visibleEvents.map((ev) => {
            const payloadText =
              typeof ev.payload.text === "string"
                ? ev.payload.text
                : typeof ev.payload.content === "string"
                  ? ev.payload.content
                  : typeof ev.payload.message === "string"
                    ? ev.payload.message
                    : "";

            if (ev.kind === "message.user") {
              return (
                <div key={ev.event_id} className="msg-row user">
                  <div
                    className="msg-bubble"
                    onTouchStart={(e) => startLongPress(e, "Du", payloadText, ev.event_id)}
                    onTouchMove={moveLongPress}
                    onTouchEnd={cancelLongPress}
                    onTouchCancel={cancelLongPress}
                    onContextMenu={(e) => {
                      if (!payloadText.trim()) return;
                      e.preventDefault();
                      setContextMsg({ author: "Du", text: payloadText, eventId: ev.event_id });
                    }}
                  >
                    <SafeMarkdown text={payloadText} />
                  </div>
                  <div className="msg-time">{formatShortTime(ev.created_at)}</div>
                  {renderReactionPills(ev.event_id)}
                </div>
              );
            }

            if (ev.kind === "message.member") {
              const botName = ev.actor.profile || ev.actor.display_name || ev.actor.id;
              const vis = getProfileAvatarByName(botName, profiles);
              const cleanText = stripSecretRequestTag(payloadText);
              const pocketPages = extractPocketPages(payloadText);
              const memberLabel = ev.actor.display_name || vis.label;
              return (
                <div key={ev.event_id} className="msg-row assistant">
                  <div className="msg-author">
                    <BotAvatar
                      visual={vis}
                      imageUrl={ev.actor.profile ? avatars[ev.actor.profile] : null}
                      size="xs"
                    />
                    <span>{memberLabel}</span>
                  </div>
                  <div
                    className="msg-bubble"
                    onTouchStart={(e) => startLongPress(e, memberLabel, cleanText, ev.event_id, ev.actor.profile || undefined)}
                    onTouchMove={moveLongPress}
                    onTouchEnd={cancelLongPress}
                    onTouchCancel={cancelLongPress}
                    onContextMenu={(e) => {
                      if (!cleanText.trim()) return;
                      e.preventDefault();
                      setContextMsg({ author: memberLabel, text: cleanText, eventId: ev.event_id, bot: ev.actor.profile || undefined });
                    }}
                  >
                    {cleanText && <SafeMarkdown text={cleanText} />}
                    {pocketPages.map((page) => (
                      <PocketPageCard
                        key={page.id}
                        page={page}
                        onOpen={setOpenPocketPage}
                      />
                    ))}
                    {extractPackageCards(payloadText).map((pkg, pIdx) => (
                      <PackageTrackingCard
                        key={`${pkg.shop}-${pkg.trackingNumber || pkg.orderNumber || pIdx}`}
                        pkg={pkg}
                      />
                    ))}
                  </div>
                  {ev.actor.profile && ev.event_id === openAskEventId && dismissedAsk !== ev.event_id && askInText(payloadText) && (
                    <SecretCard
                      profileName={ev.actor.profile}
                      botLabel={memberLabel}
                      formTitle={askInText(payloadText)?.title}
                      fields={askInText(payloadText)?.fields}
                      onSaved={(keys) => answerAsk(ev.event_id, `@${ev.actor.profile} ${secretSavedText(keys)}`)}
                      onLookUp={() => answerAsk(ev.event_id, `@${ev.actor.profile} ${LOOK_IN_ONE_PASSWORD}`)}
                      onClose={() => setDismissedAsk(ev.event_id)}
                    />
                  )}
                  {ev.actor.profile && ev.event_id === openAskEventId && dismissedAsk !== ev.event_id && !askInText(payloadText) && (
                    <BrowserHelpCard
                      profileName={ev.actor.profile}
                      botLabel={memberLabel}
                      hint={detectBotBrowserHelp(payloadText)?.prompt ?? ""}
                      onOpen={(desktop) => setHelpDesk({ eventId: ev.event_id, bot: ev.actor.profile || "", label: memberLabel, desktop })}
                      onDone={() => answerAsk(ev.event_id, `@${ev.actor.profile} ${BROWSER_DONE}`)}
                      onClose={() => setDismissedAsk(ev.event_id)}
                    />
                  )}
                  {renderReactionPills(ev.event_id)}
                  {cleanText && (ev.event_id === newestMemberEventId || speakingKey === `grp-${ev.event_id}`) && (
                    <div className="msg-actions-row compact">
                      <button
                        type="button"
                        className="msg-action-btn"
                        aria-label="Auf Nachricht antworten"
                        title="Antworten"
                        onClick={() => {
                          const flat = cleanText.replace(/\s+/g, " ").trim();
                          setReplyTo({
                            author: ev.actor.display_name || vis.label,
                            excerpt: flat.length > 140 ? `${flat.slice(0, 140)}…` : flat,
                          });
                          requestAnimationFrame(() => textareaRef.current?.focus());
                        }}
                      >
                        <Reply size={15} />
                      </button>
                      {isTtsSupported() && (
                        <button
                          type="button"
                          className={`msg-action-btn${speakingKey === `grp-${ev.event_id}` ? " active" : ""}`}
                          aria-label={speakingKey === `grp-${ev.event_id}` ? "Vorlesen stoppen" : "Nachricht vorlesen"}
                          onClick={() =>
                            toggleSpeakText(`grp-${ev.event_id}`, cleanText, ev.actor.profile ? { bot: ev.actor.profile } : {})
                          }
                        >
                          {speakingKey === `grp-${ev.event_id}` ? <Square size={13} /> : <Volume2 size={15} />}
                        </button>
                      )}
                      <button
                        type="button"
                        className="msg-action-btn"
                        aria-label="Nachricht kopieren"
                        title="Kopieren"
                        onClick={() => {
                          void navigator.clipboard?.writeText(cleanText).then(() => {
                            setCopiedEventId(ev.event_id);
                            window.setTimeout(() => {
                              setCopiedEventId((cur) => (cur === ev.event_id ? null : cur));
                            }, 1600);
                          });
                        }}
                      >
                        {copiedEventId === ev.event_id ? <Check size={15} /> : <Copy size={15} />}
                      </button>
                      {typeof navigator !== "undefined" && typeof navigator.share === "function" && (
                        <button
                          type="button"
                          className="msg-action-btn"
                          aria-label="Nachricht teilen"
                          title="Nachricht teilen"
                          onClick={() => {
                            void navigator
                              .share({ title: ev.actor.display_name || vis.label, text: cleanText })
                              .catch(() => undefined);
                          }}
                        >
                          <Share2 size={15} />
                        </button>
                      )}
                    </div>
                  )}
                  <div className="msg-time">{formatShortTime(ev.created_at)}</div>
                </div>
              );
            }

            return (
              <div key={ev.event_id} className="msg-row system">
                <div className="msg-bubble">
                  {ev.kind === "room.context_set"
                    ? "Gruppenkontext aktualisiert"
                    : ev.kind === "turn.failed"
                      ? `Hinweis (${ev.actor.display_name || ev.actor.profile || "Bot"}): ${payloadText || "Antwort fehlgeschlagen"}`
                      : payloadText || ev.kind}
                </div>
              </div>
            );
          })
        )}

        <OfflineQueueStack
          items={[...outbox.items.filter((i) => !onTheWay.some((o) => o.id === i.id)), ...onTheWay]}
          connected={wsState === "connected"}
          session={room.room_id}
          busy=""
          onTheWay={new Set(onTheWay.map((i) => i.id))}
          volatile={outbox.volatile}
          onRetry={(item) => void outbox.retry(item)}
          onRemove={outbox.remove}
        />

        {activities.length > 0 && (
          <div className="chip-row" style={{ marginTop: 4 }}>
            {activities.map((act) => (
              <span key={`${act.member_id}-${act.status}`} className="pill accent">
                <span className="pulse-dot" />
                {getProfileAvatarByName(act.profile || act.member_id, profiles).label} {memberActivityLabel(act)}
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="composer-wrap">
        {attachments.length > 0 && (
          <div className="attachment-tray">
            {attachments.map((att) => (
              <div key={att.id} className="attachment-chip">
                {att.isImage && att.previewUrl ? (
                  <img
                    src={att.previewUrl}
                    alt={att.file.name}
                    className="attachment-chip-thumb"
                  />
                ) : (
                  <FileText size={16} style={{ flexShrink: 0, color: "var(--accent-indigo)" }} />
                )}
                <span className="attachment-chip-name">{att.file.name}</span>
                <button
                  type="button"
                  className="attachment-chip-remove"
                  aria-label="Anhang entfernen"
                  onClick={() => removeAttachment(att.id)}
                >
                  <X size={12} />
                </button>
              </div>
            ))}
          </div>
        )}
        {replyTo && (
          <div className="reply-preview-bar" role="status">
            <Reply size={14} style={{ color: "var(--accent)", flexShrink: 0 }} />
            <div className="reply-preview-text">
              <span className="reply-preview-author">{replyTo.author}</span>
              <span className="reply-preview-excerpt">{replyTo.excerpt}</span>
            </div>
            <button
              type="button"
              className="icon-btn ghost"
              aria-label="Zitat entfernen"
              onClick={() => setReplyTo(null)}
            >
              <X size={15} />
            </button>
          </div>
        )}
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="image/*,.pdf,.txt,.md,.csv,.json,.zip,.mp3,.m4a,.wav,.mp4"
          hidden
          onChange={(e) => {
            handleAddFiles(e.target.files);
            e.target.value = "";
          }}
        />
        <div className="composer-box">
          <button
            type="button"
            className="composer-plus-btn"
            aria-label="Foto oder Datei anhängen"
            disabled={sending || uploadingAttachments || wsState !== "connected"}
            onClick={() => fileInputRef.current?.click()}
          >
            <Paperclip size={18} />
          </button>
          <ComposerTextarea
            ref={textareaRef}
            composer={composer}
            onFocus={() => scrollToBottomWithSettle(true)}
            onPaste={(e) => {
              const images = extractPastedImages(e.clipboardData);
              if (images.length > 0) {
                e.preventDefault();
                handleAddFiles(images);
              }
            }}
            onKeyDown={(e) => {
              if (shouldSubmitComposerOnKeyDown(e)) {
                e.preventDefault();
                if (!sending) void handleSend();
              }
            }}
            placeholder={
              uploadingAttachments
                ? "Lade Anhang hoch…"
                : voiceState === "recording"
                  ? "Sprich jetzt… (Mikrofon zum Beenden tippen)"
                  : voiceState === "transcribing"
                    ? "Transkribiere…"
                    : "Nachricht an die Gruppe…"
            }
          />
          <button
            type="button"
            className={`composer-mic-btn${voiceState === "recording" ? " recording" : ""}`}
            disabled={voiceState === "transcribing"}
            aria-label={voiceState === "recording" ? "Aufnahme beenden" : "Spracheingabe starten"}
            onClick={() => void handleToggleDictation()}
          >
            <Mic size={17} />
          </button>
          {anyBotBusy && !hasText && attachments.length === 0 ? (
            <button
              type="button"
              className="send-btn stop"
              aria-label="Bot-Runde stoppen"
              onClick={() => void handleStopRoom()}
            >
              <Square size={15} fill="currentColor" />
            </button>
          ) : (
            <button
              type="button"
              className="send-btn"
              aria-label="In Gruppe senden"
              disabled={
                (!hasText && attachments.length === 0) || sending ||
                (attachments.length > 0 && wsState !== "connected")
              }
              onClick={() => void handleSend()}
            >
              <ArrowUp size={19} />
            </button>
          )}
        </div>
      </div>

      <Sheet
        open={showContextSheet}
        onClose={() => {
          if (!savingContext) setShowContextSheet(false);
        }}
      >
        <div className="sheet-header">
          <h2 className="sheet-title">Gruppen-Einstellungen</h2>
          <button
            type="button"
            className="icon-btn ghost"
            aria-label="Schließen"
            onClick={() => setShowContextSheet(false)}
          >
            <X size={20} />
          </button>
        </div>

        <div className="bot-hero" style={{ paddingBottom: 6 }}>
          <button
            type="button"
            className="avatar-edit-btn"
            disabled={savingPic}
            onClick={() => picInputRef.current?.click()}
            aria-label="Gruppenbild ändern"
          >
            <div
              className="avatar lg"
              style={{
                width: 76,
                height: 76,
                borderRadius: "50%",
                overflow: "hidden",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                background: "linear-gradient(135deg, #6366f1 0%, #f59e0b 100%)",
              }}
            >
              {roomPicVersion ? (
                <img
                  src={groupAvatarUrl(room.room_id, roomPicVersion)}
                  alt=""
                  style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                />
              ) : (
                <Users size={30} color="#090b10" />
              )}
            </div>
            <span className="avatar-camera-badge" style={{ width: 24, height: 24 }}>
              <Camera size={13} />
            </span>
          </button>
          <input
            ref={picInputRef}
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              void handlePickRoomPic(f);
            }}
          />
          {roomPicVersion ? (
            <button type="button" className="btn ghost" disabled={savingPic} onClick={() => void handleRemoveRoomPic()}>
              Bild entfernen
            </button>
          ) : (
            <span className="field-hint">{savingPic ? "Speichere…" : "Tippen, um ein Gruppenbild zu wählen"}</span>
          )}
          <button type="button" className="btn sm" disabled={savingPic} onClick={() => setShowPicGen(true)}>
            <Sparkles size={14} /> Mit KI erzeugen
          </button>
        </div>

        <form onSubmit={handleSaveContext}>
          <div className="field">
            <label htmlFor="edit-routing">Routing</label>
            <select
              id="edit-routing"
              className="select"
              value={routing}
              onChange={(e) =>
                setRouting(e.target.value as "auto" | "everyone" | "lead")
              }
            >
              <option value="auto">Automatisch</option>
              <option value="everyone">Alle Bots</option>
              <option value="lead">Lead-Bot</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="edit-purpose">Ziel</label>
            <input
              id="edit-purpose"
              className="input"
              value={purpose}
              onChange={(e) => setPurpose(e.target.value)}
              placeholder="Gemeinsames Ziel der Gruppe"
            />
          </div>
          <div className="field">
            <label htmlFor="edit-notes">Geteilte Notizen</label>
            <textarea
              id="edit-notes"
              className="textarea"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Hinweise für alle Bots ab der nächsten Nachricht"
            />
          </div>

          <button type="submit" className="btn primary full" disabled={savingContext}>
            {savingContext ? "Speichere…" : "Kontext speichern"}
          </button>
        </form>

        <div style={{ marginTop: 18, paddingTop: 14, borderTop: "1px solid var(--border-subtle)" }}>
          <button
            type="button"
            className="btn danger full"
            onClick={() => {
              setShowContextSheet(false);
              setConfirmDisband(true);
            }}
          >
            <Trash2 size={16} /> Gruppe auflösen
          </button>
        </div>
      </Sheet>

      {/* After the settings, not inside them: when both open at once (after a restart), it has to lie on top. */}
      <ImageGenSheet
        open={showPicGen}
        owner={`group:${room.room_id}`}
        ownerName={room.name}
        kind="group"
        title="Gruppenbild erzeugen"
        defaultSubject={room.name}
        subjectLabel="Gruppenname / Thema"
        onClose={() => setShowPicGen(false)}
        onPick={async (blob) => {
          await saveGroupAvatar(room.room_id, await prepareGroupAvatarBlob(new File([blob], "g.png", { type: blob.type })));
        }}
      />

      {showPicLightbox &&
        createPortal(
          <div
            ref={picLightboxRef}
            className="avatar-lightbox-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label={`Gruppenbild von ${room.name}`}
            onClick={() => setShowPicLightbox(false)}
          >
            <div className="avatar-lightbox-content" onClick={(e) => e.stopPropagation()}>
              {roomPicVersion ? (
                <img src={groupAvatarUrl(room.room_id, roomPicVersion)} alt={room.name} className="avatar-lightbox-photo" />
              ) : (
                <div
                  className="avatar-lightbox-photo"
                  style={{
                    background: "linear-gradient(135deg, #6366f1 0%, #f59e0b 100%)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Users size={72} color="#090b10" />
                </div>
              )}
              <div>
                <div style={{ fontSize: "1.2rem", fontWeight: 700 }}>{room.name}</div>
                <p style={{ margin: "6px 0 0", fontSize: "0.85rem", color: "var(--text-secondary)", lineHeight: 1.45 }}>
                  {memberNames(room.members, profiles)}
                </p>
              </div>
              <div style={{ display: "flex", gap: 10 }}>
                <button
                  type="button"
                  className="btn sm"
                  onClick={() => {
                    setShowPicLightbox(false);
                    setShowContextSheet(true);
                  }}
                >
                  Gruppe bearbeiten
                </button>
                <button type="button" className="btn sm primary" onClick={() => setShowPicLightbox(false)}>
                  Schließen
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      <ConfirmSheet
        open={confirmDisband}
        title="Gruppe wirklich auflösen?"
        description={`Der Gruppenraum „${room.name}“ wird dauerhaft geschlossen.`}
        confirmLabel="Gruppe auflösen"
        danger
        busy={disbanding}
        onCancel={() => setConfirmDisband(false)}
        onConfirm={() => void handleDisbandRoom()}
      />

      {helpDesk?.desktop.path && (
        <Suspense fallback={null}>
          <BrowserDesktopView
            id={helpDesk.desktop.id || ""}
            path={helpDesk.desktop.path}
            botLabel={helpDesk.label}
            deskLabel={helpDesk.desktop.label}
            onClose={() => setHelpDesk(null)}
            onDone={() => {
              setHelpDesk(null);
              answerAsk(helpDesk.eventId, `@${helpDesk.bot} ${BROWSER_DONE}`);
            }}
          />
        </Suspense>
      )}
      <PocketPageViewer
        page={openPocketPage}
        onClose={() => setOpenPocketPage(null)}
      />

      <FloatingMessageMenu
        open={Boolean(contextMsg)}
        onClose={() => setContextMsg(null)}
        author={contextMsg?.author || ""}
        text={contextMsg?.text || ""}
        isOwn={contextMsg?.author === "Du"}
        activeReactions={contextMsg?.eventId ? roomReactions[contextMsg.eventId] || [] : []}
        onPickReaction={
          contextMsg?.eventId
            ? (emoji, wasActive) => {
                toggleRoomReaction(contextMsg.eventId!, emoji);
                if (!wasActive) {
                  triggerReactionBurst(contextMsg.eventId!, emoji);
                  if (contextMsg.bot) notifyBotOfReaction(emoji, contextMsg.text, contextMsg.bot, contextMsg.author);
                }
                setContextMsg(null);
              }
            : undefined
        }
        actions={
          contextMsg
            ? [
                {
                  key: "reply",
                  icon: <Reply size={18} />,
                  label: "Antworten",
                  onClick: () => {
                    const flat = plainPreview(contextMsg.text);
                    setReplyTo({
                      author: contextMsg.author,
                      excerpt: flat.length > 140 ? `${flat.slice(0, 140)}…` : flat,
                    });
                    setContextMsg(null);
                    requestAnimationFrame(() => textareaRef.current?.focus());
                  },
                },
                {
                  key: "copy",
                  icon: <Copy size={18} />,
                  label: "Kopieren",
                  onClick: () => {
                    void navigator.clipboard?.writeText(contextMsg.text);
                    setContextMsg(null);
                  },
                },
                ...(isTtsSupported() && contextMsg.eventId
                  ? [
                      {
                        key: "speak",
                        icon: speakingKey === `grp-${contextMsg.eventId}` ? <Square size={16} /> : <Volume2 size={18} />,
                        label: speakingKey === `grp-${contextMsg.eventId}` ? "Stopp" : "Vorlesen",
                        active: speakingKey === `grp-${contextMsg.eventId}`,
                        onClick: () => {
                          toggleSpeakText(`grp-${contextMsg.eventId}`, contextMsg.text, contextMsg.bot ? { bot: contextMsg.bot } : {});
                          setContextMsg(null);
                        },
                      },
                    ]
                  : []),
                ...(typeof navigator !== "undefined" && typeof navigator.share === "function"
                  ? [
                      {
                        key: "share",
                        icon: <Share2 size={18} />,
                        label: "Teilen",
                        onClick: () => {
                          const txt = contextMsg.text;
                          const auth = contextMsg.author;
                          setContextMsg(null);
                          void navigator.share({ title: auth, text: txt }).catch(() => undefined);
                        },
                      },
                    ]
                  : []),
              ]
            : []
        }
      />
    </div>
  );
};
