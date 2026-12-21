import { readPref } from "../lib/localOptions";
import { pruneUnusedBlobUrls, shouldNotifyBackgroundReply } from "../lib/mediaLifecycle";
import React, { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {ChatActions,type ChatAction as Tile} from "./ChatActions";
import { ChatBackground } from "./ChatBackground";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Bookmark,
  CalendarClock,
  Check,
  ChevronRight,
  Copy,
  Cpu,
  Monitor,
  FileText,
  Forward,
  Gauge,
  History,
  Image as ImageIcon,
  KeyRound,
  Lock,
  MessageSquarePlus,
  RefreshCw,
  ClipboardList,
  Mic,
  Paperclip,
  Pin,
  Plug,
  Plus,
  Reply,
  Search,
  Settings2,
  Share2,
  ShieldCheck,
  Square,
  Trash2,
  Volume2,
  X,
} from "lucide-react";
import type {
  HermesAccountUsageResponse,
  HermesChatMessage,
  HermesConnectionRequest,
  HermesErrorSurface,
  HermesFallbackProvider,
  HermesPendingApproval,
  HermesProfile,
  HermesServerRequest,
  HermesSessionSummary,
  HermesUsageLimitError,
} from "../../shared/types";
import {
  evaluateApprovalPolicy,
  loadApprovalRules,
  loadAutoApproveSafe,
  saveApprovalRules,
} from "../lib/approvalPolicy";
import { splitSnapshotPrompt } from "../lib/snapshotPrompt";
import {
  BOT_CHAT_TITLE,
  getBotHandle,
  pickPreferredBotSession,
} from "../lib/botCollaboration";
import { getBotVisual } from "../lib/botTheme";
import { cleanId, handoffFromArgs, normalizeHandle, resolveHandoffTarget } from "../lib/botHandoff";
import {
  addLiveHandoff,
  applyLiveResult,
  isHumanTurn,
  messageRounds,
  pendingLiveHandoffs,
  overlayLiveDeliveries,
  resolveHandoffStatuses,
  type HandoffStatus,
  type LiveHandoff,
} from "../lib/handoffStatus";
import { HANDOFF_STALE_MS, HandoffCard } from "./HandoffCard";
import {
  fetchLiveDeliveries,
  isUnsupportedMethodError,
  NO_LIVE_DELIVERIES,
  sameLiveDeliveries,
  type LiveDelivery,
} from "../lib/botDeliveries";
import { SummaryCard } from "./SummaryCard";
import { ChatHistory, archiveKey, forgetSession } from "./ChatHistory";
import { attachmentSuggestions, toolActivityLabel } from "../lib/liveActivity";
import { useBotActivity } from "../lib/useBotActivity";
import { playReceiveSound, playSendSound } from "../lib/sounds";
import { loadBotDraft, saveBotDraft } from "../lib/draftStore";
import { isContextCompactionMessage, isInternalBotNoiseMessage } from "../lib/unreadStore";
import { repeatedPackageCards } from "../lib/packageDedupe";
import { keepOlderMessages, olderThanShown } from "../lib/olderMessages";
import { buildReactionNotice, mapBotReactionsToMessageIndices } from "../lib/reactionNotice";
import { areMessageListsEquivalent, computeStableMessageKeys, createHistoryWindow, loadCachedChat, saveCachedChat } from "../lib/chatCache";
import { consumePrefetchedChat } from "../lib/chatPrefetch";
import { ChatHeaderBar } from "./ChatHeaderBar";
import {trackTask} from "../lib/taskBoard";
import {recordDelivery,recordReply} from "../lib/deliveryStats";
import { useOutbox, failedAttempt } from "../lib/useOutbox";
import { ChatLiveStatusBar, OfflineQueueStack } from "./ChatLiveStatusBar";
import {
  isTransientNetworkError,

  loadPinnedMessages,
  matchesChatQuickFilter,

  savePinnedMessages,
  togglePinnedMessageList,
  type ChatQuickFilter,
  type PinnedChatMessage,
  type QueuedOfflineMessage,
} from "../lib/chatEnhancements";
import { FloatingMessageMenu, plainPreview } from "./MessageMenu";
import {
  formatChatDividerTime,
  formatShortTime,
  randomClientId,
  toTimestampMs,
} from "../lib/format";
import {
  deleteSession,
  fetchModelOptions,
  fetchProfileFallback,
  fetchServerUiPreferences,
  fetchSessionMessages,
  fetchChatStamp,
  fetchOlderMessages,
  fetchBotActivity,
  fetchBotChatId,
  type BotActivityMap,
  fetchSessionReactions,
  fetchSessions,
  normalizeMessages,
  prepareChatImageDataUrl,
  renameSession,
  saveBookmark,
  toggleSessionReaction,
  transcribeAudioBlob,
  updateProfileModel,
  updateServerUiPreferences,
  uploadChatFile,
  fetchBrowserDesktop,
  type BrowserDesktopInfo,
  type QuickPromptItem,
} from "../lib/hermesApi";
import { hermesWs, UnconfirmedSubmission, type WsConnectionState } from "../lib/hermesWs";
import { PRIVATE_CHAT_TITLE } from "../lib/privateVault";
import { notifyIfBackgrounded } from "../lib/pushClient";
import { isTtsSupported, primeAudio, speakReply, stopSpeaking, subscribeTtsState, toggleSpeakText } from "../lib/tts";
import { getVoiceReplySettings, isVoiceMessage, shouldSpeakReply, voiceMessageText } from "../lib/voiceMessages";
import { HANDOVER_REQUEST, handoverMessage, shouldShowLongChatHint } from "../lib/handover";
import { extractPastedImages, shouldSubmitComposerOnKeyDown } from "../lib/composerKeys";
import {
  detectBotSecretForm,
  detectBotVaultRequest,
  detectBotBrowserHelp,
  detectBotVerifyRequest,
  type DetectedVerifyRequest,
  extractBotReactions,
  extractChecklists,
  extractInlineChoiceCard,
  extractPackageCards,
  extractSummaryCards,
  extractPocketPages,
  extractProductDeals,
  parseCronjobResponseMessage,
  stripSecretRequestTag,
  type DetectedDealCard,
  type DetectedPocketPage,
  type DetectedSecretRequest,
  type DetectedVaultRequest,
} from "../lib/secretDetection";
import {
  EMPTY_CHAT_USAGE,
  formatCompactWindowLabel,
  getPrimaryLimitSummary,
  mergeAccountUsage,
  mergeUsagePayload,
  RECOMMENDED_ANTHROPIC_FALLBACK,
  type ChatUsageState,
} from "../lib/usageLimits";
import { containsLinkCardList } from "./LinkCardCarousel";
import { BotAvatar } from "./BotAvatar";
import { ConfirmSheet } from "./ConfirmSheet";
import { InChatConnectionCard } from "./InChatConnectionCard";
import { InteractiveChecklistCard } from "./InteractiveChecklistCard";
import { PackageTrackingCard } from "./PackageTrackingCard";
import {
  ApprovalPromptCard,
  ClarifyPromptCard,
  InlineChoiceCard,
  ManualSecretCard,
  PocketPageCard,
  PocketPageViewer,
  ProductDealCard,
  SECRET_REQUEST_METHODS,
  SecretPromptCard,
  UsageLimitCard,
  VaultFormCard,
  VerifyCard,
} from "./InChatPromptCards";
import { SafeMarkdown } from "./SafeMarkdown";
import { Sheet } from "./Sheet";

const LimitSheet = lazy(() =>
  import("./LimitSheet").then((m) => ({ default: m.LimitSheet }))
);
const ModelPickerSheet = lazy(() =>
  import("./ModelPickerSheet").then((m) => ({ default: m.ModelPickerSheet }))
);
const BotMediaGallerySheet = lazy(() =>
  import("./BotMediaGallerySheet").then((m) => ({ default: m.BotMediaGallerySheet }))
);
const BotRoutinesSheet = lazy(() =>
  import("./BotRoutinesSheet").then((m) => ({ default: m.BotRoutinesSheet }))
);
const BrowserDesktopView = lazy(() =>
  import("./BrowserDesktopView").then((m) => ({ default: m.BrowserDesktopView }))
);

// ── Direct 1:1 Bot Chat Screen ────────────────────────────────────────────────

export interface DirectChatViewProps {
  archiveAccount?: string;
  profile: HermesProfile;
  allProfiles: HermesProfile[];
  isPrivateBot?: boolean;
  autoHandoverEnabled?: boolean;
  hideBackButton?: boolean;
  draftPrefill?: { botName: string; text: string; id: number; taskId?: string; autoSend?: boolean } | null;
  onConsumeDraftPrefill?: () => void;
  onForwardToBot?: (targetBotName: string, text: string) => void;
  initialSessionId?: string | null;
  initialSessionTitle?: string | null;
  avatarUrl: string | null;
  otherUnreadCount?: number;
  wsState: WsConnectionState;
  onBack: () => void;
  onMarkBotRead?: (
    profileName: string,
    info?: {
      sessionId?: string | null;
      lastActiveMs?: number;
      messageCount?: number;
      messages?: HermesChatMessage[];
    }
  ) => void;
  onRegisterSession?: (profileName: string, sessionId: string | null) => void;
  onOpenBotSettings: () => void;
  /** Opens another bot's chat (used by the hand-off card). */
  onOpenBot?: (profileName: string) => void;
  onOpenConnectors?: () => void;
  onRefreshProfiles: () => Promise<void> | void;
}

interface QueuedAttachment {
  id: string;
  file: File;
  isImage: boolean;
  previewUrl?: string;
}

// Match chatCache's 30-message window so opening a long chat (like Nova) renders
// the exact same 30 non-tool messages on Frame 1 (cache) and after hydration —
// zero 70-message DOM explosion or reflow twitch on open.
const INITIAL_VISIBLE_MESSAGES = 30;
const VISIBLE_MESSAGES_STEP = 80;

/** Bot whose live browser is open; survives a remount of the chat (e.g. on rotation). */
let browserDesktopOpenFor: string | null = null;

const answeredClarifyKeys = new Map<string, number>();
const ANSWERED_CLARIFY_TTL_MS = 30 * 60_000;

function clarifyPromptKey(sessionId: string | null, req: HermesServerRequest | null): string | null {
  if (!req) return null;
  const p = req.params || {};
  const promptId =
    (typeof p.__prompt_id === "string" && p.__prompt_id.trim()) ||
    (typeof p.prompt_id === "string" && p.prompt_id.trim()) ||
    "";
  const firstQ =
    Array.isArray(p.questions) && p.questions.length > 0 && typeof (p.questions[0] as { question?: unknown })?.question === "string"
      ? String((p.questions[0] as { question: string }).question).trim().slice(0, 140)
      : typeof p.question === "string"
        ? p.question.trim().slice(0, 140)
        : "";
  const base = promptId || firstQ || String(req.id ?? "");
  if (!base) return null;
  return `${sessionId || "_"}::${base}`;
}

function isClarifyAlreadyAnswered(sessionId: string | null, req: HermesServerRequest | null): boolean {
  const key = clarifyPromptKey(sessionId, req);
  if (!key) return false;
  const ts = answeredClarifyKeys.get(key);
  if (!ts) return false;
  if (Date.now() - ts > ANSWERED_CLARIFY_TTL_MS) {
    answeredClarifyKeys.delete(key);
    return false;
  }
  return true;
}

function markClarifyAnswered(sessionId: string | null, req: HermesServerRequest | null): string | null {
  const key = clarifyPromptKey(sessionId, req);
  if (key) answeredClarifyKeys.set(key, Date.now());
  return key;
}

export const DirectChatView: React.FC<DirectChatViewProps> = ({
  archiveAccount,
  profile,
  allProfiles,
  isPrivateBot = false,
  autoHandoverEnabled = true,
  hideBackButton = false,
  draftPrefill = null,
  onConsumeDraftPrefill,
  onForwardToBot,
  initialSessionId = null,
  initialSessionTitle = null,
  avatarUrl,
  otherUnreadCount = 0,
  wsState,
  onBack,
  onMarkBotRead,
  onRegisterSession,
  onOpenBotSettings,
  onOpenBot,
  onOpenConnectors,
  onRefreshProfiles,
}) => {
  const visual = getBotVisual(profile);
  const allProfileNames = useMemo(() => allProfiles.map((p) => p.name), [allProfiles]);
  const archiveScope = archiveKey(archiveAccount, profile.name, isPrivateBot);
  const canonicalTitle = isPrivateBot ? PRIVATE_CHAT_TITLE : BOT_CHAT_TITLE;
  const [showAvatarLightbox, setShowAvatarLightbox] = useState(false);

  const initialCachedRef = useRef<ReturnType<typeof loadCachedChat> | undefined>(undefined);
  if (initialCachedRef.current === undefined) {
    const cached = isPrivateBot ? null : loadCachedChat(profile.name);
    initialCachedRef.current =
      cached && (!initialSessionId || cached.sessionId === initialSessionId) ? cached : null;
  }

  const [sessions, setSessions] = useState<HermesSessionSummary[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [activeTitle, setActiveTitle] = useState<string>(
    () => initialCachedRef.current?.title || "Neuer Chat"
  );
  // "long chat" hint hidden for this session id (the next long chat shows it again)
  const [dismissedLongChatSid, setDismissedLongChatSid] = useState<string | null>(null);
  // the open chat's entry count in the store, from the background stamp check
  const [storedEntries, setStoredEntries] = useState<{ sid: string; count: number } | null>(null);
  // loading messages from before the newest page; `done` once the start of the chat was reached
  const [olderLoad, setOlderLoad] = useState<{ sid: string; busy: boolean; done: boolean } | null>(null);
  const [messages, setMessages] = useState<HermesChatMessage[]>(
    () => initialCachedRef.current?.messages || []
  );
  const [loadingChat, setLoadingChat] = useState(true);
  const [chatError, setChatError] = useState<string | null>(null);

  const [input, setInput] = useState(() => isPrivateBot ? '' : loadBotDraft(profile.name));
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    setInput(isPrivateBot ? '' : loadBotDraft(profile.name));
    setReplyTo(null);
  }, [profile.name, isPrivateBot]);

  useEffect(() => {
    saveBotDraft(profile.name, isPrivateBot ? "" : input);
  }, [profile.name, input, isPrivateBot]);
  const [attachments, setAttachments] = useState<QueuedAttachment[]>([]);
  const [uploadingAttachments, setUploadingAttachments] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const dragDepthRef = useRef(0);
  const [isStreaming, setIsStreaming] = useState(false);
  const [liveStatus, setLiveStatus] = useState<string | null>(null);
  const [activeTool, setActiveTool] = useState<string | null>(null);
  const [toolSteps, setToolSteps] = useState(0);
  const [livePage, setLivePage] = useState<{ host: string; title: string } | null>(null);
  const ownActivity = useBotActivity(useMemo(() => [profile.name], [profile.name]), 5000, !isPrivateBot);
  const [mainChatId, setMainChatId] = useState<string | null>(null);
  // Long chats render only the newest messages first (a phone struggles with 600 bubbles).
  const [visibleCount, setVisibleCount] = useState(INITIAL_VISIBLE_MESSAGES);
  const expandScrollRef = useRef<{ height: number; top: number } | null>(null);
  const [liveHandoffs, setLiveHandoffs] = useState<LiveHandoff[]>([]);
  const [botActivity, setBotActivity] = useState<BotActivityMap>({});
  const [liveDeliveries, setLiveDeliveries] = useState<Map<string, LiveDelivery>>(NO_LIVE_DELIVERIES);
  const [deliveryListOk, setDeliveryListOk] = useState(true);
  const [pendingApproval, setPendingApproval] = useState<HermesPendingApproval | null>(null);
  const [pendingConnection, setPendingConnection] = useState<HermesConnectionRequest | null>(null);
  const [pendingClarify, setPendingClarify] = useState<HermesServerRequest | null>(null);
  const [pendingSecret, setPendingSecret] = useState<HermesServerRequest | null>(null);
  const [pendingVaultForm, setPendingVaultForm] = useState<DetectedVaultRequest | null>(null);
  const [pendingVerify, setPendingVerify] = useState<DetectedVerifyRequest | null>(null);
  const [browserHelp, setBrowserHelp] = useState<string | null>(null);
  const [manualSecret, setManualSecret] = useState<{
    open: boolean;
    formTitle?: string;
    initialKey: string;
    promptText?: string;
    fields?: DetectedSecretRequest[];
  }>({
    open: false,
    initialKey: "",
  });

  // Live Chat & Plan Limit + Automatic Fallback state
  const [usage, setUsage] = useState<ChatUsageState>(EMPTY_CHAT_USAGE);
  const [loadingAccountUsage, setLoadingAccountUsage] = useState(false);
  const [fallbacks, setFallbacks] = useState<HermesFallbackProvider[]>([]);
  const [usageLimitError, setUsageLimitError] = useState<HermesUsageLimitError | null>(null);
  const [switchingFallback, setSwitchingFallback] = useState(false);
  const [showLimitSheet, setShowLimitSheet] = useState(false);

  const [activeModelOverride, setActiveModelOverride] = useState<{
    provider: string;
    model: string;
  } | null>(null);
  const [modelPickerState, setModelPickerState] = useState<{
    open: boolean;
    search: string;
    provider: string;
  }>({ open: false, search: "", provider: "" });

  const [showSessionsSheet, setShowSessionsSheet] = useState(false);
  const [showActionsSheet, setShowActionsSheet] = useState(false);
  const [actionsMode, setActionsMode] = useState<"all" | "attach">("all");
  const [browserDesktop, setBrowserDesktop] = useState<BrowserDesktopInfo | null>(null);
  // Rotating the phone switches the app between one- and two-column layout, which remounts this
  // chat. Remember (at module level) that the live browser was open so it comes back after rotating.
  const [showBrowserDesktop, setShowBrowserDesktopState] = useState(
    () => browserDesktopOpenFor === profile.name
  );
  const setShowBrowserDesktop = (open: boolean) => {
    browserDesktopOpenFor = open ? profile.name : null;
    setShowBrowserDesktopState(open);
  };
  useEffect(() => {
    let cancelled = false;
    setBrowserDesktop(null);
    fetchBrowserDesktop(profile.name)
      .then((info) => {
        if (!cancelled) setBrowserDesktop(info);
      })
      .catch(() => {
        if (!cancelled) setBrowserDesktop(null);
      });
    return () => {
      cancelled = true;
    };
  }, [profile.name]);
  // Refresh the computer status (online / tabs / recording) whenever the menu opens.
  useEffect(() => {
    if (!showActionsSheet || !browserDesktop?.available) return;
    let cancelled = false;
    fetchBrowserDesktop(profile.name)
      .then((info) => {
        if (!cancelled && info.available) setBrowserDesktop(info);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showActionsSheet, profile.name]);
  const [sessionToDelete, setSessionToDelete] = useState<HermesSessionSummary | null>(null);
  const [deletingSession, setDeletingSession] = useState(false);
  const [hasNewBelow, setHasNewBelow] = useState(false);
  const [openPocketPage, setOpenPocketPage] = useState<DetectedPocketPage | null>(null);
  const [copiedMsgKey, setCopiedMsgKey] = useState<string | null>(null);
  const [forwardText, setForwardText] = useState<string | null>(null);
  const isStreamingRef = useRef<boolean>(false);
  isStreamingRef.current = isStreaming;

  // Apply forwarded draft prefill when navigating from another bot
  useEffect(() => {
    if (!draftPrefill || draftPrefill.botName !== profile.name) return;
    boardDraft.current=draftPrefill.taskId ? {text:draftPrefill.text,id:draftPrefill.taskId} : null;
    setInput(draftPrefill.text);
    if (draftPrefill.autoSend) pendingAutoSendRef.current = draftPrefill.text;
    onConsumeDraftPrefill?.();
    requestAnimationFrame(() => {
      if (textareaRef.current) {
        textareaRef.current.focus();
        autoResizeInput(textareaRef.current);
      }
    });
  }, [draftPrefill, onConsumeDraftPrefill, profile.name]);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const messagesInnerRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const imagePickerRef = useRef<HTMLInputElement | null>(null);
  const filePickerRef = useRef<HTMLInputElement | null>(null);
  const activeSessionRef = useRef<string | null>(null);
  // stamp of the history last downloaded by the background sync (see syncLatestMessages)
  const lastChatStampRef = useRef<{ sid: string; stamp: string } | null>(null);
  const attachedOnWsRef = useRef<boolean>(false);
  const execGenerationRef = useRef<number>(0);
  const sessionLoadGenRef = useRef<number>(0);
  const loadingChatRef = useRef<boolean>(true);
  const cachedShownSidRef = useRef<string | null>(initialCachedRef.current?.sessionId ?? null);
  const scrollTimersRef = useRef<number[]>([]);
  const isNearBottomRef = useRef<boolean>(true);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressStartRef = useRef<{ x: number; y: number } | null>(null);
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  /** The running recording should be sent as a voice message (not put into the text field). */
  const sendVoiceRef = useRef(false);
  /** The last message I sent was a voice message, so its reply may be read aloud. */
  const lastSentVoiceRef = useRef(false);
  const lastSubmittedPromptRef = useRef<string | null>(null);
  const handleSendRef = useRef<(text?: string, item?: QueuedOfflineMessage) => Promise<void>>(async () => undefined);
  const boardDraft=useRef<{text:string;id:string}|null>(null);
  const pendingAutoSendRef = useRef<string | null>(null);
  const [autoSendNonce, setAutoSendNonce] = useState(0);
  /** "Neuer Chat mit Übergabe": the bot is writing the summary in the old chat. */
  const handoverPendingRef = useRef(false);
  const [handoverBusy, setHandoverBusy] = useState(false);
  /** The finished summary ("" when it failed), picked up by an effect that opens the new chat. */
  const [handoverSummary, setHandoverSummary] = useState<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const [replyTo, setReplyTo] = useState<{ author: string; excerpt: string } | null>(null);
  const [delivery, setDelivery] = useState<{id: string; confirmed: boolean} | null>(null);
  const sentAt = useRef<{session:string; start:number; id:string} | null>(null);
  const [contextMsg, setContextMsg] = useState<{
    msgKey: string;
    author: string;
    text: string;
    role: string;
  } | null>(null);
  const [burstReaction, setBurstReaction] = useState<{ msgKey: string; emoji: string } | null>(null);
  const burstTimerRef = useRef<number | null>(null);
  const triggerReactionBurst = useCallback((msgKey: string, emoji: string) => {
    setBurstReaction({ msgKey, emoji });
    if (burstTimerRef.current !== null) window.clearTimeout(burstTimerRef.current);
    burstTimerRef.current = window.setTimeout(() => {
      setBurstReaction(null);
      burstTimerRef.current = null;
    }, 750);
  }, []);
  const [sessionReactions, setSessionReactions] = useState<Record<string, string[]>>({});
  const [speakingMsgKey, setSpeakingMsgKey] = useState<string | null>(null);
  const [bookmarkedNotice, setBookmarkedNotice] = useState(false);

  useEffect(() => {
    const unsub = subscribeTtsState(setSpeakingMsgKey);
    return () => {
      unsub();
      stopSpeaking();
    };
  }, []);

  useEffect(() => {
    if (!activeSessionId) {
      setSessionReactions({});
      return;
    }
    let cancelled = false;
    void fetchSessionReactions(activeSessionId).then((map) => {
      if (!cancelled) setSessionReactions(map);
    });
    return () => {
      cancelled = true;
    };
  }, [activeSessionId]);

  const handleToggleReaction = useCallback(
    (msgKey: string, emoji: string) => {
      const sid = activeSessionRef.current;
      setSessionReactions((prev) => {
        const cur = prev[msgKey] || [];
        const next = cur.includes(emoji) ? cur.filter((e) => e !== emoji) : [...cur, emoji];
        const copy = { ...prev };
        if (next.length > 0) copy[msgKey] = next;
        else delete copy[msgKey];
        return copy;
      });
      if (sid) {
        void toggleSessionReaction(sid, msgKey, emoji)
          .then((updated) => setSessionReactions(updated))
          .catch(() => null);
      }
    },
    []
  );

  // Emoji reactions on bot messages go to the bot right away (hidden note); it answers how it sees fit.
  const pendingReactionNoticesRef = useRef<{ emoji: string; text: string }[]>([]);
  const reactionFlushTimerRef = useRef<number | null>(null);
  const flushReactionNotices = useCallback(() => {
    const sid = activeSessionRef.current;
    if (!sid || wsState !== "connected" || isStreamingRef.current) return;
    const items = pendingReactionNoticesRef.current.splice(0);
    if (items.length === 0) return;
    const noticeText = buildReactionNotice(items);
    lastSubmittedPromptRef.current = noticeText;
    setIsStreaming(true);
    void hermesWs
      .call("prompt.submit", {
        session_id: sid,
        profile: profile.name,
        submission_id: randomClientId("sub"),
        text: noticeText,
        ...(activeModelOverride ? { model_override: activeModelOverride } : {}),
      })
      .catch(() => {
        setIsStreaming(false);
      });
  }, [wsState, profile.name, activeModelOverride]);
  const queueReactionNotice = useCallback(
    (emoji: string, text: string) => {
      pendingReactionNoticesRef.current.push({ emoji, text });
      // a short pause bundles several quick taps into one note
      if (reactionFlushTimerRef.current) window.clearTimeout(reactionFlushTimerRef.current);
      reactionFlushTimerRef.current = window.setTimeout(() => {
        reactionFlushTimerRef.current = null;
        flushReactionNotices();
      }, 1200);
    },
    [flushReactionNotices]
  );
  useEffect(() => {
    if (!isStreaming && pendingReactionNoticesRef.current.length > 0 && !reactionFlushTimerRef.current) flushReactionNotices();
  }, [isStreaming, flushReactionNotices]);
  useEffect(() => {
    pendingReactionNoticesRef.current = [];
    return () => {
      if (reactionFlushTimerRef.current) window.clearTimeout(reactionFlushTimerRef.current);
      reactionFlushTimerRef.current = null;
    };
  }, [activeSessionId]);

  // an unchanged shipment reported again by a later routine run keeps its card only at the newest mention
  const hiddenPackageCards = useMemo(
    () => repeatedPackageCards(messages.map((m) => (m.role === "assistant" || m.role === "user" ? extractPackageCards(m.content) : []))),
    [messages]
  );

  // Map bot `[REACT: 👍]` directives onto the right message (user's message, or the bot's own reacted message)
  const botReactionsByMsgIdx = useMemo(
    () => mapBotReactionsToMessageIndices(messages, extractBotReactions, isInternalBotNoiseMessage),
    [messages]
  );

  // Stable DOM keys across cached / WS (`m-i`) / REST (`row_id`) hydration and prepended history
  const stableMessageKeys = useMemo(() => computeStableMessageKeys(messages), [messages]);

  const stopActiveDictation = useCallback(() => {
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
    setVoiceActive("idle");
  }, []);

  const cancelLongPress = useCallback(() => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressStartRef.current = null;
  }, []);

  const startLongPress = useCallback(
    (e: React.TouchEvent, msgKey: string, author: string, text: string, role: string) => {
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
        setContextMsg({ msgKey, author, text, role });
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

  // Swipe-to-Reply on any message bubble (only for touches starting past 28px so iOS edge-swipe-back never conflicts)
  const swipeReplyRef = useRef<{
    msgKey: string;
    author: string;
    text: string;
    startX: number;
    startY: number;
    locked: boolean;
    triggered: boolean;
  } | null>(null);
  const [swipeReplyState, setSwipeReplyState] = useState<{ msgKey: string; dx: number } | null>(null);

  const startBubbleSwipe = useCallback(
    (e: React.TouchEvent, msgKey: string, author: string, text: string) => {
      if (e.touches.length !== 1 || !text.trim()) return;
      const t = e.touches[0];
      if (t.clientX <= 28) return; // keep iOS left-edge back swipe untouched
      swipeReplyRef.current = {
        msgKey,
        author,
        text,
        startX: t.clientX,
        startY: t.clientY,
        locked: false,
        triggered: false,
      };
    },
    []
  );

  const moveBubbleSwipe = useCallback(
    (e: React.TouchEvent) => {
      const s = swipeReplyRef.current;
      if (!s || e.touches.length !== 1) return;
      const t = e.touches[0];
      const dx = t.clientX - s.startX;
      const dy = t.clientY - s.startY;
      if (!s.locked) {
        if (Math.abs(dy) > 14 || dx < -10) {
          swipeReplyRef.current = null;
          setSwipeReplyState(null);
          return;
        }
        if (dx > 12 && dx > Math.abs(dy) * 1.5) {
          s.locked = true;
          cancelLongPress();
        } else {
          return;
        }
      }
      const clamped = Math.max(0, Math.min(68, Math.round(dx * 0.65)));
      setSwipeReplyState({ msgKey: s.msgKey, dx: clamped });
      if (dx >= 48 && !s.triggered) {
        s.triggered = true;
        try {
          navigator.vibrate?.(10);
        } catch {
          // ignore
        }
      } else if (dx < 40 && s.triggered) {
        s.triggered = false;
      }
    },
    [cancelLongPress]
  );

  const endBubbleSwipe = useCallback(() => {
    const s = swipeReplyRef.current;
    swipeReplyRef.current = null;
    setSwipeReplyState(null);
    if (!s || !s.triggered) return;
    const clean = s.text.replace(/\s+/g, " ").trim();
    if (!clean) return;
    setReplyTo({
      author: s.author,
      excerpt: clean.length > 140 ? `${clean.slice(0, 140)}…` : clean,
    });
    requestAnimationFrame(() => textareaRef.current?.focus());
  }, []);
  const [showMediaGallery, setShowMediaGallery] = useState(false);
  const [showBotRoutines, setShowBotRoutines] = useState(false);
  const [foldLong] = useState(() => readPref("fold") === "1");
  const [inChatSearchOpen, setInChatSearchOpen] = useState(false);
  const [inChatSearchQuery, setInChatSearchQuery] = useState("");
  const [activeMatchPos, setActiveMatchPos] = useState(0);
  const [voiceActive, setVoiceActive] = useState<"idle" | "recording" | "transcribing">("idle");
  const [allQuickPrompts, setAllQuickPrompts] = useState<Record<string, QuickPromptItem[]>>({});
  const [showQuickPromptEditor, setShowQuickPromptEditor] = useState(false);
  const [newQuickLabel, setNewQuickLabel] = useState("");
  const [newQuickPrompt, setNewQuickPrompt] = useState("");

  useEffect(() => {
    let cancelled = false;
    void fetchServerUiPreferences()
      .then((prefs) => {
        if (!cancelled) setAllQuickPrompts(prefs.quickPrompts || {});
      })
      .catch(() => null);
    return () => {
      cancelled = true;
    };
  }, [profile.name]);

  const botQuickPrompts = allQuickPrompts[profile.name] || [];

  const handleSaveQuickPrompt = async (e: React.FormEvent) => {
    e.preventDefault();
    const label = newQuickLabel.trim();
    const prompt = newQuickPrompt.trim();
    if (!label || !prompt) return;
    const nextList = [...botQuickPrompts, { label, prompt }].slice(0, 8);
    const nextMap = { ...allQuickPrompts, [profile.name]: nextList };
    setAllQuickPrompts(nextMap);
    setNewQuickLabel("");
    setNewQuickPrompt("");
    setShowQuickPromptEditor(false);
    void updateServerUiPreferences({ quickPrompts: nextMap }).catch(() => null);
  };

  const handleRemoveQuickPrompt = (idx: number) => {
    const nextList = botQuickPrompts.filter((_, i) => i !== idx);
    const nextMap = { ...allQuickPrompts, [profile.name]: nextList };
    if (nextList.length === 0) delete nextMap[profile.name];
    setAllQuickPrompts(nextMap);
    void updateServerUiPreferences({ quickPrompts: nextMap }).catch(() => null);
  };

  const [chatQuickFilter, setChatQuickFilter] = useState<ChatQuickFilter>("all");
  const [pinnedMessages, setPinnedMessages] = useState<PinnedChatMessage[]>([]);
  const [activePinCursor, setActivePinCursor] = useState(0);
  const outbox = useOutbox(profile.name, isPrivateBot, activeSessionId,
    wsState === "connected" && !loadingChat && !isStreaming && !uploadingAttachments, handleSendRef);

  const pinnedKeySet = useMemo(() => new Set(pinnedMessages.map((p) => p.msgKey)), [pinnedMessages]);

  useEffect(() => {
    setPinnedMessages(loadPinnedMessages(profile.name, activeSessionId, isPrivateBot));
    setActivePinCursor(0);
    setChatQuickFilter("all");
  }, [profile.name, activeSessionId, isPrivateBot]);

  const handleTogglePinMessage = useCallback(
    (msgKey: string, text: string, author: string) => {
      setPinnedMessages((prev) => {
        const next = togglePinnedMessageList(prev, {
          msgKey,
          excerpt: plainPreview(text),
          author,
        });
        savePinnedMessages(profile.name, activeSessionRef.current, next, isPrivateBot);
        return next;
      });
    },
    [isPrivateBot, profile.name]
  );



  const inChatMatchIndices = useMemo(() => {
    const q = inChatSearchQuery.trim().toLowerCase();
    if (!inChatSearchOpen || !q) return [];
    const matches: number[] = [];
    messages.forEach((m, idx) => {
      if (m.content && m.content.toLowerCase().includes(q)) {
        matches.push(idx);
      }
    });
    return matches;
  }, [inChatSearchOpen, inChatSearchQuery, messages]);

  const activeMatchMsgIndex =
    inChatMatchIndices.length > 0
      ? inChatMatchIndices[Math.min(activeMatchPos, inChatMatchIndices.length - 1)]
      : -1;

  const jumpToSearchMatch = useCallback(
    (pos: number, list: number[]) => {
      if (list.length === 0) return;
      const wrapped = ((pos % list.length) + list.length) % list.length;
      setActiveMatchPos(wrapped);
      const targetIdx = list[wrapped];
      requestAnimationFrame(() => {
        const el = scrollRef.current?.querySelector(`[data-msg-idx="${targetIdx}"]`);
        if (el && typeof el.scrollIntoView === "function") {
          el.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      });
    },
    []
  );

  useEffect(() => {
    if (inChatMatchIndices.length > 0) {
      jumpToSearchMatch(inChatMatchIndices.length - 1, inChatMatchIndices);
    } else {
      setActiveMatchPos(0);
    }
  }, [inChatSearchQuery, inChatMatchIndices.length, jumpToSearchMatch]);

  const mountedProfileRef = useRef(profile.name);
  const isMountedRef = useRef(true);
  const handoverTimerRef = useRef<number | null>(null);
  const historyLoadSeqRef = useRef(0);
  const olderServerOffsetRef = useRef<{ sid: string; offset: number }>({ sid: "", offset: 0 });
  const createdBlobUrlsRef = useRef<Set<string>>(new Set());
  const activeModelOverrideRef = useRef(activeModelOverride);
  activeModelOverrideRef.current = activeModelOverride;

  useEffect(() => {
    mountedProfileRef.current = profile.name;
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (handoverTimerRef.current !== null) {
        window.clearTimeout(handoverTimerRef.current);
        handoverTimerRef.current = null;
      }
      handoverPendingRef.current = false;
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
      for (const url of createdBlobUrlsRef.current) {
        try {
          URL.revokeObjectURL(url);
        } catch {
          // ignore
        }
      }
      createdBlobUrlsRef.current.clear();
    };
  }, [profile.name]);

  // Free unreferenced camera/photo preview blobs as soon as persisted history replaces the optimistic bubble
  useEffect(() => {
    pruneUnusedBlobUrls(createdBlobUrlsRef.current, attachments, messages);
  }, [attachments, messages]);

  const handleToggleVoice = useCallback(async () => {
    if (voiceActive === "transcribing") return;

    if (voiceActive === "recording") {
      try {
        mediaRecRef.current?.stop();
      } catch {
        setVoiceActive("idle");
      }
      return;
    }

    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      setChatError("Audio-Aufnahme wird in diesem Browser leider nicht unterstützt.");
      return;
    }

    const startedForProfile = profile.name;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!isMountedRef.current || mountedProfileRef.current !== startedForProfile) {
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
        const asVoiceMessage = sendVoiceRef.current;
        sendVoiceRef.current = false;
        if (blob.size < 200 || !isMountedRef.current || mountedProfileRef.current !== startedForProfile) {
          if (isMountedRef.current) setVoiceActive("idle");
          return;
        }
        setVoiceActive("transcribing");
        void transcribeAudioBlob(blob, startedForProfile)
          .then(({ transcript }) => {
            if (!isMountedRef.current || mountedProfileRef.current !== startedForProfile) return;
            if (transcript && asVoiceMessage) {
              void handleSendRef.current(voiceMessageText(transcript));
            } else if (asVoiceMessage) {
              setChatError("In der Sprachnachricht war nichts zu verstehen.");
            } else if (transcript) {
              setInput((prev) => (prev.trim() ? `${prev.trim()} ${transcript}` : transcript));
              requestAnimationFrame(() => {
                if (textareaRef.current) autoResizeInput(textareaRef.current);
              });
            }
          })
          .catch((err) => {
            if (!isMountedRef.current || mountedProfileRef.current !== startedForProfile) return;
            setChatError(
              err instanceof Error
                ? err.message
                : "Spracherkennung fehlgeschlagen."
            );
          })
          .finally(() => {
            if (isMountedRef.current) setVoiceActive("idle");
          });
      };
      mediaRecRef.current = rec;
      sendVoiceRef.current = false;
      setVoiceActive("recording");
      rec.start(250);
    } catch {
      if (isMountedRef.current) {
        setChatError("Mikrofonzugriff wurde nicht erlaubt.");
        setVoiceActive("idle");
      }
    }
  }, [profile.name, voiceActive]);

  /** Ends the recording and sends it as a voice message; the reply can then be read aloud. */
  const handleSendVoiceMessage = useCallback(() => {
    if (voiceActive !== "recording" || !mediaRecRef.current) return;
    primeAudio();
    sendVoiceRef.current = true;
    try {
      mediaRecRef.current.stop();
    } catch {
      sendVoiceRef.current = false;
      setVoiceActive("idle");
    }
  }, [voiceActive]);

  activeSessionRef.current = activeSessionId;
  handleSendRef.current = handleSend;

  // An approval answer is sent on its own as soon as the chat has loaded and the live connection is up.
  useEffect(() => {
    if (!pendingAutoSendRef.current || loadingChat || wsState !== "connected") return;
    const text = pendingAutoSendRef.current;
    pendingAutoSendRef.current = null;
    void handleSendRef.current(text);
  }, [loadingChat, wsState, draftPrefill, autoSendNonce]);

  /** Long chat: the bot sums up what matters, then a new chat starts with that summary as its first message. */
  async function startNewChatWithHandover() {
    if (!activeSessionId || wsState !== "connected" || isStreaming || handoverBusy) {
      await startNewChat();
      return;
    }
    handoverPendingRef.current = true;
    setHandoverBusy(true);
    if (handoverTimerRef.current !== null) window.clearTimeout(handoverTimerRef.current);
    // no answer within 3 minutes: start the new chat anyway, just without the summary
    handoverTimerRef.current = window.setTimeout(() => {
      handoverTimerRef.current = null;
      if (!handoverPendingRef.current) return;
      handoverPendingRef.current = false;
      setHandoverSummary("");
    }, 180_000);
    await handleSend(HANDOVER_REQUEST);
  }

  useEffect(() => {
    if (handoverSummary === null) return;
    const summary = handoverSummary;
    setHandoverSummary(null);
    void (async () => {
      await startNewChat();
      if (summary) {
        pendingAutoSendRef.current = handoverMessage(summary);
        setAutoSendNonce((n) => n + 1);
      }
      setHandoverBusy(false);
    })();
    // startNewChat is a plain function of this render; only the summary triggers this
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handoverSummary]);

  const isUserTouchingRef = useRef(false);
  const userHasScrolledRef = useRef(false);
  const lastUserScrollAtRef = useRef(0);
  const scrollRafRef = useRef<number | null>(null);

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

  const applyLoadedHistory = useCallback(
    (
      computeNext: (prev: HermesChatMessage[]) => HermesChatMessage[],
      preserveAnchor = true
    ) => {
      setMessages((prev) => {
        const next = computeNext(prev);
        if (next === prev || areMessageListsEquivalent(prev, next)) {
          return prev;
        }
        // Only adjust scrollTop by height delta when content was actually prepended at the TOP
        // (e.g. older history loaded above the viewport). When new messages are appended at the
        // BOTTOM while the user is scrolled up reading, leaving scrollTop untouched keeps their
        // reading position rock-solid instead of jumping down by the new message's height.
        if (preserveAnchor && userHasScrolledRef.current) {
          const prependedOlder =
            prev.length > 0 &&
            next.length > prev.length &&
            next[0]?.content !== prev[0]?.content;
          if (prependedOlder) {
            const el = scrollRef.current;
            if (el) {
              expandScrollRef.current = { height: el.scrollHeight, top: el.scrollTop };
            }
          }
        }
        return next;
      });
    },
    [isUserActivelyScrolling]
  );

  const readingKey = !isPrivateBot && activeSessionId ? "hp.read." + profile.name + "." + activeSessionId : "";
  const readingTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(readingTimer.current), [readingKey]);
  const handleMessagesScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (userHasScrolledRef.current) {
      lastUserScrollAtRef.current = Date.now();
    }
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const near = distanceFromBottom < 140;
    if (readingKey && userHasScrolledRef.current) {
      window.clearTimeout(readingTimer.current);
      readingTimer.current = window.setTimeout(() => {
        try {
          if (near) sessionStorage.removeItem(readingKey);
          else sessionStorage.setItem(readingKey, String(distanceFromBottom));
        } catch { /* optional */ }
      }, 120);
    }
    isNearBottomRef.current = near;
    if (near) {
      setHasNewBelow(false);
    }
    if (distanceFromBottom <= 24 && !isUserTouchingRef.current) {
      userHasScrolledRef.current = false;
    }
  }, [readingKey]);

  const scrollToBottom = useCallback(
    (force = false) => {
      if (force) {
        userHasScrolledRef.current = false;
        lastUserScrollAtRef.current = 0;
        isNearBottomRef.current = true;
        expandScrollRef.current = null;
      } else if (userHasScrolledRef.current || isUserActivelyScrolling()) {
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
        setHasNewBelow(false);
      });
    },
    [isUserActivelyScrolling]
  );

  const scrollIfNearBottom = useCallback(() => {
    if (isNearBottomRef.current) {
      scrollToBottom();
    } else {
      setHasNewBelow(true);
    }
  }, [scrollToBottom]);

  // Auto-sync missed messages when returning from standby / screen lock, regaining network,
  // or while viewing a chat where cron jobs / background deliveries may append messages
  const syncGenRef = useRef(0);
  const loadSessionHistoryRef = useRef<((sid: string, title?: string) => Promise<void>) | null>(null);
  useEffect(() => {
    let resumeTimer: number | null = null;
    // The interval only asks for the chat's short stamp; the whole history (up to 1.5 MB for a long chat) is
    // downloaded again only when the stamp changed. Resume, reconnect and explicit sync requests always load it.
    const syncLatestMessages = (forceEvenIfStreaming = false, onlyIfChanged = false) => {
      if (document.visibilityState !== "visible") return;
      if (hermesWs.getState() === "disconnected") {
        hermesWs.connect();
      }
      const sid = activeSessionRef.current;
      if (!sid) return;
      if (isStreamingRef.current && !forceEvenIfStreaming) return;
      // Do not bump syncGenRef yet for `onlyIfChanged` polls: an unchanged stamp must not
      // abort an in-flight forced refresh.
      const capturedGen = onlyIfChanged ? syncGenRef.current : ++syncGenRef.current;

      const checkMainSwitch =
        forceEvenIfStreaming && !initialSessionId
          ? fetchBotChatId(profile.name, canonicalTitle).catch(() => null)
          : Promise.resolve(null);

      void checkMainSwitch
        .then((latestMainId) => {
          if (syncGenRef.current !== capturedGen || activeSessionRef.current !== sid) return null;
          if (latestMainId && latestMainId !== sid && (!mainChatId || mainChatId === sid)) {
            setMainChatId(latestMainId);
            void loadSessionHistoryRef.current?.(latestMainId, canonicalTitle);
            return null;
          }
          return fetchChatStamp(profile.name, sid)
            .catch(() => null)
            .then((stamp) => {
              if (syncGenRef.current !== capturedGen || activeSessionRef.current !== sid) return null;
              const count = stamp ? Number(stamp.split(":")[1]) : NaN;
              if (Number.isFinite(count)) {
                setStoredEntries((prev) => (prev?.sid === sid && prev.count === count ? prev : { sid, count }));
              }
              const last = lastChatStampRef.current;
              if (onlyIfChanged && stamp && last?.sid === sid && last.stamp === stamp) return null;
              const fetchGen = onlyIfChanged ? ++syncGenRef.current : capturedGen;
              return fetchSessionMessages(sid, profile.name).then((fresh) => {
                if (syncGenRef.current !== fetchGen || activeSessionRef.current !== sid) return null;
                lastChatStampRef.current = stamp ? { sid, stamp } : null;
                return fresh;
              });
            });
        })
        .then((fresh) => {
          if (!fresh || activeSessionRef.current !== sid) return;
          if (fresh.length === 0) return;
          applyLoadedHistory((prev) => {
            // messages loaded further back ("Ältere laden") are not in the newest page: keep them in front
            return keepOlderMessages(prev, fresh);
          }, true);
          if (forceEvenIfStreaming && isStreamingRef.current) {
            // Re-check live running state after standby so a frozen iOS WebSocket
            // never leaves the chat stuck on "schreibt…" after the bot already finished.
            if (hermesWs.getState() === "connected") {
              void hermesWs
                .call<{ running?: boolean; inflight?: { streaming?: boolean } | null }>(
                  "session.attach",
                  { session_id: sid, profile: profile.name }
                )
                .then((snap) => {
                  if (activeSessionRef.current === sid) {
                    setIsStreaming(Boolean(snap?.running || snap?.inflight?.streaming));
                  }
                })
                .catch(() => {
                  if (activeSessionRef.current === sid) setIsStreaming(false);
                });
            } else {
              setIsStreaming(false);
            }
          }
          onMarkBotRead?.(profile.name, { sessionId: sid, messages: fresh });
          scrollIfNearBottom();
        })
        .catch(() => {
          // Best-effort background resync
        });
    };
    const onResume = () => {
      if (document.visibilityState !== "visible") return;
      syncLatestMessages(true);
      if (resumeTimer !== null) window.clearTimeout(resumeTimer);
      resumeTimer = window.setTimeout(() => {
        resumeTimer = null;
        syncLatestMessages(true, true);
      }, 1_200);
    };
    const onKick = () => syncLatestMessages(false, true);
    const onForce = () => syncLatestMessages(true);
    window.addEventListener("hp:chat-sync", onKick);
    window.addEventListener("hp:chat-sync-force", onForce);
    document.addEventListener("visibilitychange", onResume);
    window.addEventListener("pageshow", onResume);
    window.addEventListener("online", onResume);
    let idle = 0;
    const resetIdle = () => { idle = 0; };
    window.addEventListener("pointerdown", resetIdle);
    window.addEventListener("keydown", resetIdle);
    const poll = () => {
      syncLatestMessages(false, true);
      pollTimer = window.setTimeout(poll, hermesWs.getState() === "connected" && ++idle > 5 ? 15000 : 3000);
    };
    let pollTimer = window.setTimeout(poll, 3000);
    return () => {
      if (resumeTimer !== null) window.clearTimeout(resumeTimer);
      document.removeEventListener("visibilitychange", onResume);
      window.removeEventListener("pageshow", onResume);
      window.removeEventListener("online", onResume);
      window.removeEventListener("hp:chat-sync", onKick);
      window.removeEventListener("hp:chat-sync-force", onForce);
      window.removeEventListener("pointerdown", resetIdle);
      window.removeEventListener("keydown", resetIdle);
      window.clearTimeout(pollTimer);
    };
  }, [canonicalTitle, initialSessionId, mainChatId, onMarkBotRead, profile.name, scrollIfNearBottom]);

  const scrollToBottomWithSettle = useCallback(
    (force = false) => {
      if (!force && (userHasScrolledRef.current || isUserActivelyScrolling())) {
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

  // Keep the viewport pinned to the latest message ONLY while the user is already
  // near the bottom — never fight the user when they scroll up or down during load/streaming
  const restoredPosition = useRef("");
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!readingKey || !el || loadingChat || !messages.length || restoredPosition.current === readingKey) return;
    restoredPosition.current = readingKey;
    try {
      const distance = Number(sessionStorage.getItem(readingKey));
      if (distance > 140 && el.scrollHeight > el.clientHeight) {
        userHasScrolledRef.current = true;
        isNearBottomRef.current = false;
        el.scrollTop = Math.max(0, el.scrollHeight - el.clientHeight - distance);
      }
    } catch { /* optional */ }
  }, [readingKey, loadingChat, messages.length]);

  // Pinned before the browser paints: when the cached chat is swapped for the loaded one (or new messages
  // arrive) the list never shows a frame at the old scroll position, which made opening a chat twitch.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || expandScrollRef.current || !isNearBottomRef.current || isUserActivelyScrolling()) return;
    if (userHasScrolledRef.current && !isStreaming) return;
    if (loadingChat && messages.length === 0) return;
    const targetTop = Math.max(0, el.scrollHeight - el.clientHeight);
    if (targetTop - el.scrollTop > 2) {
      el.scrollTop = targetTop;
    }
  }, [loadingChat, isStreaming, messages, storedEntries, isUserActivelyScrolling]);

  // Keep the bottom pinned smoothly when either the viewport height OR inner content height
  // changes (e.g. media/cards settling or composer bars mounting) — only when already at the
  // bottom and the user has not scrolled.
  useEffect(() => {
    const el = scrollRef.current;
    const inner = messagesInnerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    let lastClientHeight = el.clientHeight;
    let lastScrollHeight = el.scrollHeight;
    const ro = new ResizeObserver(() => {
      const nextClientHeight = el.clientHeight;
      const nextScrollHeight = el.scrollHeight;
      if (nextClientHeight === lastClientHeight && nextScrollHeight === lastScrollHeight) return;
      lastClientHeight = nextClientHeight;
      lastScrollHeight = nextScrollHeight;
      if (!isNearBottomRef.current || userHasScrolledRef.current || isUserActivelyScrolling()) return;
      const targetTop = Math.max(0, nextScrollHeight - nextClientHeight);
      if (targetTop - el.scrollTop > 2) {
        el.scrollTop = targetTop;
      }
    });
    ro.observe(el);
    if (inner) ro.observe(inner);
    return () => ro.disconnect();
  }, [isUserActivelyScrolling]);

  // Always jump to latest message when mobile keyboard opens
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

  const refreshAccountUsage = useCallback(
    async (sidOverride?: string | null) => {
      if (wsState !== "connected") return;
      const targetSid = sidOverride ?? activeSessionRef.current;
      setLoadingAccountUsage(true);
      try {
        const res = await hermesWs.call<HermesAccountUsageResponse>(
          "session.account_usage",
          {
            ...(targetSid ? { session_id: targetSid } : {}),
            profile: profile.name,
          },
          12_000
        );
        setUsage((prev) => mergeAccountUsage(prev, res));
      } catch {
        // Optional depending on active provider
      } finally {
        setLoadingAccountUsage(false);
      }
    },
    [profile.name, wsState]
  );

  // Load configured automatic fallback chain for this bot
  useEffect(() => {
    let cancelled = false;
    setUsage(EMPTY_CHAT_USAGE);
    setUsageLimitError(null);
    setActiveModelOverride(null);
    void fetchProfileFallback(profile.name)
      .then((list) => {
        if (!cancelled) setFallbacks(list);
      })
      .catch(() => {
        if (!cancelled) setFallbacks([]);
      });
    return () => {
      cancelled = true;
    };
  }, [profile.name]);

  const loadSessionHistory = useCallback(
    async (sessionId: string, titleHint?: string | null) => {
      const seq = ++historyLoadSeqRef.current;
      const sameAsShown =
        cachedShownSidRef.current === sessionId || activeSessionRef.current === sessionId;
      cachedShownSidRef.current = null;
      if (!sameAsShown) {
        userHasScrolledRef.current = false;
        lastUserScrollAtRef.current = 0;
        isNearBottomRef.current = true;
        expandScrollRef.current = null;
      }
      setLoadingChat(true);
      setChatError(null);
      setActiveSessionId(sessionId);
      setActiveTitle(titleHint?.trim() || "Unterhaltung");
      setIsStreaming(false);
      setLiveStatus(null);
      setActiveTool(null);
      setLivePage(null);
      setPendingApproval(null);
      setPendingConnection(null);
      setPendingClarify(null);
      setPendingSecret(null);
      setUsageLimitError(null);
      attachedOnWsRef.current = false;

      try {
        if (wsState === "connected") {
          // Fetch only the newest 180 DISPLAY rows via REST in parallel with a lightweight
          // `session.resume` (`omit_messages: true`) — avoids serializing and transferring the
          // entire history twice over both WebSocket and HTTP.
          const prefetchedHistory = consumePrefetchedChat(profile.name, sessionId);
          const restHistoryPromise = (
            prefetchedHistory ??
            fetchSessionMessages(sessionId, profile.name)
          ).catch(() => null);
          // Only record the server stamp when we actually fetched fresh history (not a cached prefetch),
          // otherwise a stale prefetch could freeze follow-up `onlyIfChanged` polls.
          if (!prefetchedHistory) {
            void fetchChatStamp(profile.name, sessionId)
              .then((snapStamp) => {
                if (snapStamp && activeSessionRef.current === sessionId) {
                  lastChatStampRef.current = { sid: sessionId, stamp: snapStamp };
                }
              })
              .catch(() => null);
          } else {
            lastChatStampRef.current = null;
          }
          const snapshot = await hermesWs.call<{
            session_id?: string;
            messages?: unknown[];
            running?: boolean;
            execution_generation?: number;
            inflight?: { assistant?: string; streaming?: boolean } | null;
            pending_approval?: HermesPendingApproval | null;
            prompts?: HermesPendingApproval[];
            pending_connection?: HermesConnectionRequest | null;
            usage?: Record<string, unknown> | null;
            info?: { usage?: Record<string, unknown> | null } | null;
          }>("session.resume", {
            session_id: sessionId,
            profile: profile.name,
            omit_messages: true,
          });
          if (historyLoadSeqRef.current !== seq) return;
          const resolvedSid = snapshot?.session_id || sessionId;
          if (snapshot?.session_id) {
            setActiveSessionId(snapshot.session_id);
          }
          if (typeof snapshot?.execution_generation === "number") {
            execGenerationRef.current = snapshot.execution_generation;
          }
          attachedOnWsRef.current = true;
          const restLoaded =
            resolvedSid === sessionId
              ? await restHistoryPromise
              : await fetchSessionMessages(resolvedSid, profile.name).catch(() => null);
          if (historyLoadSeqRef.current !== seq) return;
          const wsLoaded = normalizeMessages(snapshot?.messages || []);
          let loaded = restLoaded && restLoaded.length > 0 ? restLoaded : wsLoaded;
          if (snapshot?.inflight?.assistant) {
            loaded = [
              ...loaded,
              {
                id: "inflight",
                role: "assistant",
                content: snapshot.inflight.assistant,
                streaming: Boolean(snapshot.inflight.streaming || snapshot.running),
              },
            ];
          }
          applyLoadedHistory(() => loaded, sameAsShown);
          onRegisterSession?.(profile.name, resolvedSid);
          onMarkBotRead?.(profile.name, { sessionId: resolvedSid, messages: loaded });
          setIsStreaming(Boolean(snapshot?.running || snapshot?.inflight?.streaming));
          {
            const split = splitSnapshotPrompt(snapshot?.pending_approval || snapshot?.prompts?.[0] || null);
            setPendingApproval(split.approval);
            setPendingClarify(isClarifyAlreadyAnswered(resolvedSid, split.clarify) ? null : split.clarify);
          }
          setPendingConnection(snapshot?.pending_connection || null);
          const snapUsage = snapshot?.usage || snapshot?.info?.usage;
          if (snapUsage && typeof snapUsage === "object") {
            setUsage((prev) => mergeUsagePayload(prev, snapUsage));
          }
          void refreshAccountUsage(resolvedSid);
        } else {
          const prefetched = await (consumePrefetchedChat(profile.name, sessionId) ?? Promise.resolve(null));
          const loaded = prefetched ?? (await fetchSessionMessages(sessionId, profile.name));
          if (historyLoadSeqRef.current !== seq) return;
          applyLoadedHistory(() => loaded, sameAsShown);
          onRegisterSession?.(profile.name, sessionId);
          onMarkBotRead?.(profile.name, { sessionId, messages: loaded });
        }
        scrollToBottom();
      } catch (err) {
        if (historyLoadSeqRef.current !== seq) return;
        try {
          const loaded = await fetchSessionMessages(sessionId, profile.name);
          if (historyLoadSeqRef.current !== seq) return;
          setMessages(loaded);
        } catch {
          if (historyLoadSeqRef.current !== seq) return;
          setChatError(
            err instanceof Error ? err.message : "Chatverlauf konnte nicht geladen werden."
          );
        }
      } finally {
        if (historyLoadSeqRef.current === seq) {
          setLoadingChat(false);
        }
      }
    },
    [profile.name, scrollToBottom, wsState]
  );
  loadSessionHistoryRef.current = loadSessionHistory;

  const openCanonicalBotChat = useCallback(
    async (existingSessions?: HermesSessionSummary[], silentReattach = false) => {
      if (!silentReattach) {
        setLoadingChat(true);
      }
      setChatError(null);
      setPendingApproval(null);
      setPendingConnection(null);
      setPendingClarify(null);
      setPendingSecret(null);
      setUsageLimitError(null);
      attachedOnWsRef.current = false;

      try {
        // If no canonical "Bot Chat" exists yet, promote the bot's existing latest
        // interactive chat (e.g. from before Bot Mode) to "Bot Chat" first so its
        // message history stays right on screen instead of starting blank.
        const list = existingSessions ?? sessions;
        const hasCanonical = list.some((s) => (s.title || "").trim() === canonicalTitle);
        if (!hasCanonical) {
          const existing = pickPreferredBotSession(list, canonicalTitle);
          if (existing) {
            await renameSession(existing.id, canonicalTitle, profile.name).catch(() => null);
          }
        }

        const snapshot = await hermesWs.call<{
          session_id?: string;
          messages?: unknown[];
          running?: boolean;
          execution_generation?: number;
          inflight?: { assistant?: string; streaming?: boolean } | null;
          pending_approval?: HermesPendingApproval | null;
          prompts?: HermesPendingApproval[];
          pending_connection?: HermesConnectionRequest | null;
          usage?: Record<string, unknown> | null;
          info?: { usage?: Record<string, unknown> | null } | null;
        }>("session.create", {
          profile: profile.name,
          request_id: randomClientId(isPrivateBot ? "privchat" : "botchat"),
          source: "gui",
          title: canonicalTitle,
        });

        const resolvedSid = snapshot?.session_id || null;
        setActiveSessionId(resolvedSid);
        setActiveTitle(canonicalTitle);
        if (typeof snapshot?.execution_generation === "number") {
          execGenerationRef.current = snapshot.execution_generation;
        }
        attachedOnWsRef.current = Boolean(resolvedSid);

        let loaded = normalizeMessages(snapshot?.messages || []);
        if (loaded.length === 0 && resolvedSid) {
          const restLoaded = await fetchSessionMessages(resolvedSid, profile.name).catch(() => []);
          if (restLoaded.length > 0) loaded = restLoaded;
        }
        if (snapshot?.inflight?.assistant) {
          loaded.push({
            id: "inflight",
            role: "assistant",
            content: snapshot.inflight.assistant,
            streaming: Boolean(snapshot.inflight.streaming || snapshot.running),
          });
        }
        if (loaded.length > 0 || !silentReattach) {
          // A silent re-attach must never replace a fuller history with an older, shorter snapshot.
          applyLoadedHistory((prev) => (silentReattach && prev.length > loaded.length ? prev : loaded));
        }
        onRegisterSession?.(profile.name, resolvedSid);
        onMarkBotRead?.(profile.name, { sessionId: resolvedSid, messages: loaded });
        setIsStreaming(Boolean(snapshot?.running || snapshot?.inflight?.streaming));
        {
          const split = splitSnapshotPrompt(snapshot?.pending_approval || snapshot?.prompts?.[0] || null);
          setPendingApproval(split.approval);
          setPendingClarify(isClarifyAlreadyAnswered(resolvedSid, split.clarify) ? null : split.clarify);
        }
        setPendingConnection(snapshot?.pending_connection || null);
        const snapUsage = snapshot?.usage || snapshot?.info?.usage;
        if (snapUsage && typeof snapUsage === "object") {
          setUsage((prev) => mergeUsagePayload(prev, snapUsage));
        }
        void refreshAccountUsage(resolvedSid);
        if (!silentReattach) {
          scrollToBottom();
        }
      } catch (err) {
        setChatError(
          err instanceof Error ? err.message : "Bot-Chat konnte nicht geöffnet werden."
        );
      } finally {
        setLoadingChat(false);
      }
    },
    [profile.name, refreshAccountUsage, scrollToBottom, sessions]
  );

  const refreshSessionsList = useCallback(
    async (autoOpenFirst = false) => {
      const myGen = autoOpenFirst ? ++sessionLoadGenRef.current : sessionLoadGenRef.current;
      try {
        // Start loading the session list in the background — do NOT block opening the main chat
        // on `fetchSessions(30)` when we already know the target session ID (~1-5ms via botChat cache).
        const sessionsListPromise = fetchSessions(profile.name, autoOpenFirst ? 30 : 100, { excludeBackground: true });

        if (!autoOpenFirst) {
          const list = await sessionsListPromise;
          setSessions(list);
          return;
        }

        const fastMainId = initialSessionId
          ? null
          : await fetchBotChatId(profile.name, canonicalTitle).catch(() => null);
        if (sessionLoadGenRef.current !== myGen) return;
        if (fastMainId) setMainChatId(fastMainId);

        const immediateTargetId = initialSessionId || fastMainId;
        if (immediateTargetId) {
          // Hydrate session list & real title asynchronously while messages load immediately
          void sessionsListPromise
            .then((list) => {
              if (sessionLoadGenRef.current !== myGen) return;
              setSessions(list);
              const match = list.find((x) => x.id === immediateTargetId);
              const realTitle = (match?.title || "").trim();
              if (realTitle && activeSessionRef.current === immediateTargetId) {
                setActiveTitle(realTitle);
              }
              if (isPrivateBot && fastMainId) {
                const stale = list.find((x) => (x.title || "").trim() === canonicalTitle && x.id !== fastMainId);
                if (stale) {
                  const d = new Date(toTimestampMs(stale.last_active ?? stale.started_at) ?? Date.now());
                  void renameSession(
                    stale.id,
                    `Chat ${d.toLocaleString("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}`,
                    profile.name
                  ).catch(() => null);
                }
              }
            })
            .catch(() => null);
          await loadSessionHistory(
            immediateTargetId,
            initialSessionId ? initialSessionTitle || "Unterhaltung" : canonicalTitle
          );
          return;
        }

        const list = await sessionsListPromise;
        if (sessionLoadGenRef.current !== myGen) return;
        setSessions(list);
        const preferred = pickPreferredBotSession(list, canonicalTitle);
        if (preferred) {
          await loadSessionHistory(preferred.id, preferred.title || canonicalTitle);
          return;
        }
        if (wsState === "connected") {
          await openCanonicalBotChat(list, false);
          if (sessionLoadGenRef.current !== myGen) return;
          const refreshed = await fetchSessions(profile.name, 30, { excludeBackground: true }).catch(() => list);
          if (sessionLoadGenRef.current === myGen) {
            setSessions(refreshed);
          }
          return;
        }
        setActiveSessionId(null);
        setActiveTitle(canonicalTitle);
        setMessages([]);
        attachedOnWsRef.current = false;
        setLoadingChat(false);
      } catch (err) {
        if (autoOpenFirst && sessionLoadGenRef.current !== myGen) return;
        setChatError(err instanceof Error ? err.message : "Sessions konnten nicht geladen werden.");
        setLoadingChat(false);
      }
    },
    [
      canonicalTitle,
      initialSessionId,
      initialSessionTitle,
      loadSessionHistory,
      openCanonicalBotChat,
      profile.name,
      wsState,
    ]
  );

  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || event.isComposing || event.shiftKey ||
          !(event.ctrlKey || event.metaKey) || !event.altKey || event.getModifierState("AltGraph") ||
          document.querySelector('[role="dialog"]') || !window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
      switch (event.code) {
        case "KeyH":
          void refreshSessionsList(false);
          setShowSessionsSheet(true);
          break;
        case "KeyM":
          setShowMediaGallery(true);
          break;
        case "KeyF":
          setInChatSearchOpen(true);
          requestAnimationFrame(() => searchInputRef.current?.focus());
          break;
        default: return;
      }
      event.preventDefault();
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [refreshSessionsList]);

  loadingChatRef.current = loadingChat;

  // While a bot drives the shared browser, show which page it is on (polled, host + title only).
  const browserBusy = isStreaming && Boolean(activeTool && /browser|page|web|fetch|navigate/i.test(activeTool));
  useEffect(() => {
    if (!browserBusy || !browserDesktop?.available) return;
    let cancelled = false;
    const tick = () => {
      void fetchBrowserDesktop(profile.name)
        .then((info) => {
          if (!cancelled && info.page) setLivePage(info.page);
        })
        .catch(() => undefined);
    };
    tick();
    const timer = window.setInterval(tick, 3000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [browserBusy, browserDesktop?.available, profile.name]);

  useEffect(() => {
    setVisibleCount(INITIAL_VISIBLE_MESSAGES);
    olderServerOffsetRef.current = { sid: activeSessionId || "", offset: 0 };
  }, [profile.name, activeSessionId]);
  // Hermes hands a chat out in pages of up to 500 messages, the newest first: this fetches the page before the
  // oldest message shown (counting back from the newest) and puts it in front, keeping the scroll position.
  async function loadOlderFromServer() {
    const sid = activeSessionId;
    if (!sid) return;
    setOlderLoad({ sid, busy: true, done: false });
    let offset =
      olderServerOffsetRef.current.sid === sid && olderServerOffsetRef.current.offset > messages.length
        ? olderServerOffsetRef.current.offset
        : messages.length;
    try {
      for (let attempt = 0; attempt < 5; attempt++) {
        const page = await fetchOlderMessages(sid, profile.name, offset, 200);
        if (activeSessionRef.current !== sid) return;
        offset += page.returned;
        olderServerOffsetRef.current = { sid, offset };
        if (page.returned === 0) {
          setOlderLoad({ sid, busy: false, done: true });
          return;
        }
        // decided on the list as shown now; the updater below only guards against a refresh in between
        const older = olderThanShown(messages, page.messages);
        const added = older.length;
        if (added > 0) {
          setMessages((prev) => [...olderThanShown(prev, older), ...prev]);
          const el = scrollRef.current;
          if (el) expandScrollRef.current = { height: el.scrollHeight, top: el.scrollTop };
          setVisibleCount((c) => c + added);
          setOlderLoad({ sid, busy: false, done: page.returned < 200 });
          return;
        }
      }
      setOlderLoad({ sid, busy: false, done: false });
    } catch {
      setOlderLoad({ sid, busy: false, done: false });
    }
  }

  // Searching needs every message in the DOM so a hit can be scrolled to.
  // Count only actually visible bubbles (ignoring tool rows, [SILENT], and hidden cron notifications)
  // so busy routine bots like Mika never lose their visible chat window to invisible cron turns.
  const historyWindow = useMemo(createHistoryWindow, []);
  const { renderFrom, hiddenOlderCount } = useMemo(() => {
    if (inChatSearchOpen || chatQuickFilter !== "all" || messages.length === 0) {
      return { renderFrom: 0, hiddenOlderCount: 0 };
    }
    return historyWindow(messages, visibleCount);
  }, [inChatSearchOpen, chatQuickFilter, messages, visibleCount, historyWindow]);
  useLayoutEffect(() => {
    const before = expandScrollRef.current;
    const el = scrollRef.current;
    if (!before || !el) return;
    expandScrollRef.current = null;
    const delta = el.scrollHeight - before.height;
    if (delta !== 0) {
      el.scrollTop = before.top + delta;
    }
  }, [visibleCount, messages]);

  // Opened a chat that is not the bot's main chat (push link, search hit, history): offer a way back.
  const sideChatTarget = useMemo(() => {
    if (!activeSessionId || (activeTitle || "").trim() === canonicalTitle) return null;
    if (mainChatId) return mainChatId === activeSessionId ? null : { id: mainChatId };
    const main = pickPreferredBotSession(sessions, canonicalTitle);
    if (!main || main.id === activeSessionId || (main.title || "").trim() !== canonicalTitle) return null;
    return { id: main.id };
  }, [activeSessionId, activeTitle, canonicalTitle, sessions, mainChatId]);

  // The first view of a chat comes from the live snapshot; compare it with the stored history
  // right away so nothing that arrived meanwhile (routine results, teammate replies) is missing.
  useEffect(() => {
    if (loadingChat || !activeSessionId) return;
    const timers = [window.setTimeout(() => window.dispatchEvent(new Event("hp:chat-sync")), 800)];
    if (initialSessionId) {
      // Opened from a push: the live snapshot can be older than the stored chat. Re-check twice,
      // even if the chat thinks a reply is streaming.
      for (const delay of [1800, 5000]) {
        timers.push(window.setTimeout(() => window.dispatchEvent(new Event("hp:chat-sync-force")), delay));
      }
    }
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [loadingChat, activeSessionId, initialSessionId]);

  // Hand-offs to other bots: status per stored call (matched by tool call id and delivery id)
  // plus the calls seen live in this turn that the stored history does not show yet.
  const handoffStatuses = useMemo(() => resolveHandoffStatuses(messages), [messages]);
  const messageRoundList = useMemo(() => messageRounds(messages), [messages]);
  const currentRound = messageRoundList.length ? messageRoundList[messageRoundList.length - 1] : 0;
  const shownLiveHandoffs = useMemo(() => pendingLiveHandoffs(messages, liveHandoffs), [messages, liveHandoffs]);
  const lastHumanText = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) if (isHumanTurn(messages[i])) return messages[i].content;
    return "";
  }, [messages]);
  // Open targets of the current round. With a delivery id, Hermes' own read-only list of open
  // requests (`bot_delivery.list`) says per request whether it is queued, running or waiting on the
  // user. Without one (ack not seen yet, or an older gateway) profile activity is only a rough hint.
  const { activityProfiles, openDeliveryKey } = useMemo(() => {
    const names = new Set<string>();
    const ids = new Set<string>();
    const add = (targets: string[], st: HandoffStatus | undefined) => {
      for (const t of targets) {
        const key = normalizeHandle(t);
        if ((st?.targets[key] ?? "open") !== "open") continue;
        const id = st?.deliveries?.[key];
        if (id && deliveryListOk) {
          ids.add(id);
          continue;
        }
        const r = resolveHandoffTarget(t, allProfiles);
        if (r.profile && r.profile !== profile.name) names.add(r.profile);
      }
    };
    messages.forEach((m, i) => {
      if (messageRoundList[i] !== currentRound) return;
      m.handoffs?.forEach((h, hi) => add(h.targets, handoffStatuses.get(`${i}:${hi}`)));
    });
    for (const x of shownLiveHandoffs) add(x.handoff.targets, x.status);
    return { activityProfiles: Array.from(names).sort(), openDeliveryKey: Array.from(ids).sort().join(",") };
  }, [messages, messageRoundList, currentRound, handoffStatuses, shownLiveHandoffs, allProfiles, profile.name, deliveryListOk]);
  const activityProfilesKey = activityProfiles.join(",");
  useEffect(() => {
    setLiveHandoffs([]);
    setBotActivity({});
    setLiveDeliveries(NO_LIVE_DELIVERIES);
    setDeliveryListOk(true);
  }, [profile.name, activeSessionId]);
  // Stale live hints go with a new round or a lost connection; the stored history re-supplies them.
  useEffect(() => {
    setLiveHandoffs([]);
  }, [lastHumanText]);
  useEffect(() => {
    if (wsState !== "connected") {
      setLiveHandoffs([]);
      setBotActivity({});
      setLiveDeliveries(NO_LIVE_DELIVERIES);
    }
  }, [wsState]);
  // One loop for both: Hermes' request list and, where needed, the activity hint.
  useEffect(() => {
    const askList = Boolean(openDeliveryKey) && deliveryListOk && !isPrivateBot && wsState === "connected";
    const names = activityProfilesKey ? activityProfilesKey.split(",") : [];
    if (!askList) setLiveDeliveries((prev) => (prev.size ? NO_LIVE_DELIVERIES : prev));
    if (!names.length) setBotActivity((prev) => (Object.keys(prev).length ? {} : prev));
    if (!askList && !names.length) return;
    let cancelled = false;
    let inFlight = false;
    let listFailures = 0;
    const tick = () => {
      if (inFlight || document.visibilityState === "hidden") return;
      inFlight = true;
      const jobs: Promise<unknown>[] = [];
      if (askList) {
        jobs.push(
          fetchLiveDeliveries(profile.name)
            .then((map) => {
              listFailures = 0;
              if (!cancelled) setLiveDeliveries((prev) => (sameLiveDeliveries(prev, map) ? prev : map));
            })
            .catch((err) => {
              if (cancelled) return;
              // Never keep old live states after a failed read; an older gateway is asked no more.
              setLiveDeliveries((prev) => (prev.size ? NO_LIVE_DELIVERIES : prev));
              // Three failures in a row: fall back to the activity hint until the chat is reopened.
              if (isUnsupportedMethodError(err) || ++listFailures >= 3) setDeliveryListOk(false);
            })
        );
      }
      if (names.length) {
        jobs.push(
          fetchBotActivity(names)
            .then((m) => {
              if (cancelled) return;
              setBotActivity((prev) => {
                const prevKeys = Object.keys(prev);
                const nextKeys = Object.keys(m);
                if (
                  prevKeys.length === nextKeys.length &&
                  prevKeys.every(
                    (k) =>
                      m[k] &&
                      prev[k].working === m[k].working &&
                      prev[k].lastMs === m[k].lastMs &&
                      prev[k].kind === m[k].kind
                  )
                ) {
                  return prev;
                }
                return m;
              });
            })
            .catch(() => {
              // Never keep an old "active" hint after a failed check.
              if (!cancelled) setBotActivity((prev) => (Object.keys(prev).length ? {} : prev));
            })
        );
      }
      void Promise.allSettled(jobs).finally(() => {
        inFlight = false;
      });
    };
    tick();
    const timer = window.setInterval(tick, 5000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [activityProfilesKey, openDeliveryKey, deliveryListOk, isPrivateBot, wsState, profile.name]);

  // Guarantee every chat opens scrolled all the way to the newest message
  // AFTER `loadingChat` turns false and the real message DOM is mounted.
  useEffect(() => {
    if (!loadingChat && messages.length > 0) {
      scrollToBottom();
    }
  }, [loadingChat, activeSessionId, profile.name]); // eslint-disable-line react-hooks/exhaustive-deps

  const didInitialOpenRef = useRef(false);
  useEffect(() => {
    userHasScrolledRef.current = false;
    lastUserScrollAtRef.current = 0;
    isNearBottomRef.current = true;
    expandScrollRef.current = null;
    cancelPendingScrollSettle();
    if (!didInitialOpenRef.current) {
      didInitialOpenRef.current = true;
      // Already synchronously initialized `messages` and `activeTitle` from `initialCachedRef` on first mount
      if (initialCachedRef.current && initialCachedRef.current.messages.length > 0) {
        scrollToBottom();
      }
    } else {
      const cached = isPrivateBot ? null : loadCachedChat(profile.name);
      const useCached = cached && (!initialSessionId || cached.sessionId === initialSessionId);
      setMessages(useCached ? cached.messages : []);
      cachedShownSidRef.current = useCached ? cached.sessionId : null;
      if (useCached && cached.messages.length > 0) {
        if (cached.title) setActiveTitle(cached.title);
        scrollToBottom();
      }
    }
    setLoadingChat(true);
    attachedOnWsRef.current = false;
    void refreshSessionsList(true);
  }, [profile.name, initialSessionId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Remember what this chat shows, so the next open is instant (not for private bots).
  useEffect(() => {
    if (isPrivateBot || loadingChat || isStreaming || !activeSessionId) return;
    const timer = window.setTimeout(() => saveCachedChat(profile.name, activeSessionId, activeTitle, messages), 600);
    return () => window.clearTimeout(timer);
  }, [isPrivateBot, loadingChat, isStreaming, activeSessionId, activeTitle, messages, profile.name]);

  useEffect(() => {
    if (wsState !== "connected") {
      // Gateway drops WS subscriptions on disconnect/restart — force clean re-attach on reconnect
      attachedOnWsRef.current = false;
      return;
    }
    if (loadingChat || loadingChatRef.current) return;
    if (!attachedOnWsRef.current) {
      if (activeSessionId && (activeTitle !== canonicalTitle || activeSessionId === mainChatId)) {
        // Resume exactly the chat that is shown (never let a create call pick another one).
        void loadSessionHistory(activeSessionId, activeTitle);
      } else {
        void openCanonicalBotChat(undefined, messages.length > 0);
      }
    } else {
      void refreshAccountUsage(activeSessionId);
    }
  }, [wsState, loadingChat]); // eslint-disable-line react-hooks/exhaustive-deps

  // Handle server -> client requests (clarify, approval, secret, sudo, vault.*)
  useEffect(() => {
    return hermesWs.onServerRequest((req) => {
      const reqSid = typeof req.params.session_id === "string" ? req.params.session_id : null;
      if (reqSid && (!activeSessionRef.current || reqSid !== activeSessionRef.current)) {
        hermesWs.sendErrorResponse(req.id, 4404, "Session not shown");
        return;
      }
      if (req.method === "clarify" || req.method === "clarify.request") {
        if (isClarifyAlreadyAnswered(reqSid || activeSessionRef.current, req)) {
          return;
        }
        setPendingClarify(req);
        notifyIfBackgrounded({
          title: visual.label,
          body: "Rückfrage im Chat – bitte kurz auswählen.",
          bot: profile.name,
          tag: `clarify-${profile.name}`,
        });
        scrollToBottomWithSettle();
      } else if (req.method === "approval") {
        const appr: HermesPendingApproval = {
          ...(req.params as HermesPendingApproval),
          server_request_id: req.id,
        };
        const decision = evaluateApprovalPolicy(appr, loadAutoApproveSafe(), loadApprovalRules(), profile.name);
        if (decision.action === "auto_once") {
          hermesWs.sendResponse(req.id, { choice: "once" });
          const label = appr.description || appr.command || appr.tool_name || "Aktion";
          appendSystemNotice(`Automatisch freigegeben: ${String(label).slice(0, 90)}`);
        } else {
          setPendingApproval({
            ...appr,
            risk: decision.reason || appr.risk,
          });
          notifyIfBackgrounded({
            title: `${visual.label} · Freigabe nötig`,
            body: decision.reason || "Der Bot bittet um deine Freigabe.",
            bot: profile.name,
            tag: `approval-${profile.name}`,
          });
          scrollToBottomWithSettle();
        }
      } else if (SECRET_REQUEST_METHODS.has(req.method)) {
        setPendingSecret(req);
        notifyIfBackgrounded({
          title: `${visual.label} · Sichere Abfrage`,
          body:
            req.method === "vault.code"
              ? "Sicherheitscode wird gebraucht – bitte im Chat eingeben (ca. 3 Minuten Zeit)."
              : "Passwort oder API-Key wird sicher angefordert.",
          bot: profile.name,
          tag: `secret-${profile.name}`,
        });
        scrollToBottomWithSettle();
      } else {
        // Decline desktop-only window requests cleanly so the agent doesn't wait 300s
        hermesWs.sendErrorResponse(req.id, 4404, "Not supported on mobile web client");
      }
    });
  }, [scrollToBottomWithSettle]);

  useEffect(() => {
    const unsubscribe = hermesWs.onEvent((ev) => {
      const currentSid = activeSessionRef.current;
      if (ev.sessionId && (!currentSid || ev.sessionId !== currentSid)) {
        return;
      }

      if (typeof ev.payload.execution_generation === "number") {
        execGenerationRef.current = ev.payload.execution_generation;
      }

      if (ev.type === "message.start") {
        setIsStreaming(true);
        setLiveStatus(null);
        setToolSteps(0);
        setLivePage(null);
        setMessages((prev) => {
          if (prev.length > 0 && prev[prev.length - 1].streaming) return prev;
          return [
            ...prev,
            {
              id: `stream-${Date.now()}`,
              role: "assistant",
              content: "",
              reasoning: "",
              streaming: true,
              timestamp: Date.now(),
            },
          ];
        });
        scrollToBottom();
      } else if (ev.type === "message.delta") {
        const chunk = typeof ev.payload.text === "string" ? ev.payload.text : "";
        if (!chunk) return;
        setIsStreaming(true);
        setMessages((prev) => {
          const next = [...prev];
          const last = next[next.length - 1];
          if (last && last.role === "assistant" && last.streaming) {
            next[next.length - 1] = { ...last, content: last.content + chunk };
          } else {
            next.push({
              id: `stream-${Date.now()}`,
              role: "assistant",
              content: chunk,
              streaming: true,
              timestamp: Date.now(),
            });
          }
          return next;
        });
        scrollIfNearBottom();
      } else if (ev.type === "reasoning.delta" || ev.type === "thinking.delta") {
        const chunk = typeof ev.payload.text === "string" ? ev.payload.text : "";
        if (!chunk) return;
        setMessages((prev) => {
          const next = [...prev];
          const last = next[next.length - 1];
          if (last && last.role === "assistant" && last.streaming) {
            next[next.length - 1] = {
              ...last,
              reasoning: (last.reasoning || "") + chunk,
            };
          } else {
            next.push({
              id: `stream-${Date.now()}`,
              role: "assistant",
              content: "",
              reasoning: chunk,
              streaming: true,
              timestamp: Date.now(),
            });
          }
          return next;
        });
        scrollIfNearBottom();
      } else if (ev.type === "tool.start" || ev.type === "tool.progress") {
        const toolName =
          (typeof ev.payload.tool_name === "string" && ev.payload.tool_name) ||
          (typeof ev.payload.name === "string" && ev.payload.name) ||
          "Werkzeug";
        setActiveTool(toolName);
        if (ev.type === "tool.start") setToolSteps((n) => n + 1);
        if (toolName === "message_agent") {
          const p = ev.payload as Record<string, unknown>;
          const handoff = handoffFromArgs(
            p.args ?? p.arguments ?? p.input ?? p.params,
            p.tool_call_id ?? p.tool_id ?? p.call_id
          );
          if (handoff) setLiveHandoffs((prev) => addLiveHandoff(prev, handoff));
        }
      } else if (ev.type === "tool.complete" || ev.type === "tool.end") {
        setActiveTool(null);
        const p = ev.payload as Record<string, unknown>;
        const doneName = p.tool_name ?? p.name;
        if (doneName === "message_agent") {
          const callId = cleanId(p.tool_call_id ?? p.tool_id ?? p.call_id);
          // An error result without parseable JSON still means nothing reliable was sent.
          const result = p.is_error === true && typeof p.result === "string" && !p.result.trim().startsWith("{")
            ? { error: "failed" }
            : p.result;
          if (callId) setLiveHandoffs((prev) => applyLiveResult(prev, callId, result));
        }
      } else if (ev.type === "status.update") {
        if (typeof ev.payload.text === "string" && ev.payload.text) {
          setLiveStatus(ev.payload.text);
        }
      } else if (ev.type === "session.usage" || ev.type === "session.info") {
        const usageObj =
          ev.type === "session.info" && ev.payload.usage && typeof ev.payload.usage === "object"
            ? (ev.payload.usage as Record<string, unknown>)
            : ev.payload;
        setUsage((prev) => mergeUsagePayload(prev, usageObj));
      } else if (ev.type === "request.cancel") {
        // Hermes gateway sends `{ id, method, reason }` on request.cancel (older builds used `request_id`).
        const cancelledId = ev.payload.id ?? ev.payload.request_id;
        if (cancelledId !== undefined && cancelledId !== null) {
          setPendingClarify((cur) => (cur && String(cur.id) === String(cancelledId) ? null : cur));
          setPendingSecret((cur) => (cur && String(cur.id) === String(cancelledId) ? null : cur));
          setPendingApproval((cur) =>
            cur &&
            (String(cur.server_request_id) === String(cancelledId) ||
              String(cur.request_id) === String(cancelledId))
              ? null
              : cur
          );
        }
      } else if (ev.type === "message.complete") {
        setPendingClarify(null);
        const finalText = typeof ev.payload.text === "string" ? ev.payload.text : "";
        const finalReasoning =
          typeof ev.payload.reasoning === "string" ? ev.payload.reasoning : undefined;
        const errMsg = typeof ev.payload.error === "string" ? ev.payload.error : null;
        const sent=sentAt.current;
        if(sent && !isPrivateBot && sent.session===ev.sessionId && (!ev.payload.submission_id || ev.payload.submission_id===sent.id)) {
          if(!errMsg && finalText)recordReply(performance.now()-sent.start);
          sentAt.current=null;
        }

        if (ev.payload.usage && typeof ev.payload.usage === "object") {
          setUsage((prev) => mergeUsagePayload(prev, ev.payload.usage as Record<string, unknown>));
        }
        const errSurface = ev.payload.error_surface as HermesErrorSurface | undefined;
        if (errSurface?.usage_limit) {
          setUsageLimitError(errSurface.usage_limit);
        } else if (
          errSurface?.code &&
          /limit|quota|rate|429|capacity/i.test(errSurface.code)
        ) {
          setUsageLimitError({
            limit_name: "Anbieter-Limit erreicht",
            message: errMsg || "Das Kontingent dieses Anbieters wurde erreicht.",
            resets_at_ms: errSurface.resets_at ? errSurface.resets_at * 1000 : null,
          });
        } else if (!errMsg) {
          setUsageLimitError(null);
        }

        setIsStreaming(false);
        setActiveTool(null);
        setLiveStatus(null);
        setLivePage(null);
        if (handoverPendingRef.current) {
          handoverPendingRef.current = false;
          if (handoverTimerRef.current !== null) {
            window.clearTimeout(handoverTimerRef.current);
            handoverTimerRef.current = null;
          }
          setHandoverSummary(errMsg ? "" : finalText.trim());
        } else if (!errMsg && finalText.trim() && !/^(?:\[SILENT\]|NO_REPLY)$/i.test(finalText.trim())) {
          if (shouldSpeakReply(getVoiceReplySettings(profile.name), lastSentVoiceRef.current)) {
            speakReply(`reply-${Date.now()}`, stripSecretRequestTag(finalText) || finalText, profile.name);
          } else {
            playReceiveSound();
          }
        }
        lastSentVoiceRef.current = false;
        setMessages((prev) => {
          const next = [...prev];
          const last = next[next.length - 1];
          if (last && last.role === "assistant" && last.streaming) {
            next[next.length - 1] = {
              ...last,
              content: finalText || last.content,
              reasoning: finalReasoning ?? last.reasoning,
              streaming: false,
              error: errMsg,
            };
          } else if (finalText || errMsg) {
            next.push({
              id: `done-${Date.now()}`,
              role: "assistant",
              content: finalText,
              reasoning: finalReasoning,
              streaming: false,
              error: errMsg,
              timestamp: Date.now(),
            });
          }
          return next;
        });
        if (isNearBottomRef.current) {
          scrollToBottomWithSettle();
        } else {
          setHasNewBelow(true);
        }
        // Promptly replace ephemeral `stream-...` / `done-...` IDs with persisted SQLite row IDs
        // so reactions and pins placed right after a reply survive reload.
        if (!errMsg) {
          window.setTimeout(() => window.dispatchEvent(new Event("hp:chat-sync")), 450);
        }
        // Automatically detect when a bot asks for a Vault entry (card/address/shop login)
        // OR a single/multi-field .env secret form and pop up the protected card in chat.
        if (finalText) {
          const detectedVault = detectBotVaultRequest(finalText);
          const detectedVerify = detectBotVerifyRequest(finalText);
          const detectedBrowserHelp = detectBotBrowserHelp(finalText);
          if (detectedBrowserHelp) setBrowserHelp(detectedBrowserHelp.prompt);
          if (detectedVerify) {
            setPendingVerify(detectedVerify);
          } else if (detectedVault) {
            setPendingVaultForm(detectedVault);
          } else {
            const detectedForm = detectBotSecretForm(finalText);
            if (detectedForm && detectedForm.fields.length > 0) {
              setManualSecret({
                open: true,
                formTitle: detectedForm.title,
                initialKey: detectedForm.fields[0].keyName,
                promptText: detectedForm.fields[0].prompt,
                fields: detectedForm.fields.length > 1 ? detectedForm.fields : undefined,
              });
            }
          }
          if (!isPrivateBot) {
            if (shouldNotifyBackgroundReply(finalText, lastSubmittedPromptRef.current)) {
              notifyIfBackgrounded({
                title: visual.label,
                body: stripSecretRequestTag(finalText).slice(0, 180),
                bot: profile.name,
              });
            }
          }
          lastSubmittedPromptRef.current = null;
        }
        if (document.visibilityState === "visible") {
          onMarkBotRead?.(profile.name, {
            sessionId: activeSessionRef.current,
            lastActiveMs: Date.now(),
          });
        }
        void refreshAccountUsage(activeSessionRef.current);
        scrollIfNearBottom();
      } else if (ev.type === "approval.requested" || ev.type === "approval.request") {
        const appr = ev.payload as HermesPendingApproval;
        const decision = evaluateApprovalPolicy(appr, loadAutoApproveSafe(), loadApprovalRules(), profile.name);
        const sid = activeSessionRef.current;
        const promptId = appr.prompt_id || appr.request_id || appr.approval_id || appr.id;
        if (decision.action === "auto_once" && sid && promptId) {
          void hermesWs
            .call("approval.respond", {
              session_id: sid,
              profile: profile.name,
              execution_generation: appr.execution_generation ?? execGenerationRef.current,
              prompt_id: promptId,
              choice: "once",
            })
            .then(() => {
              const label = appr.description || appr.command || appr.tool_name || "Aktion";
              appendSystemNotice(`Automatisch freigegeben: ${String(label).slice(0, 90)}`);
            })
            .catch(() => {
              setPendingApproval(appr);
            });
        } else {
          setPendingApproval({
            ...appr,
            risk: decision.reason || appr.risk,
          });
          notifyIfBackgrounded({
            title: `${visual.label} · Freigabe nötig`,
            body: decision.reason || "Der Bot bittet um eine Freigabe.",
            bot: profile.name,
            tag: `approval-${profile.name}`,
          });
          scrollToBottomWithSettle();
        }
      } else if (ev.type === "clarify.request") {
        // Newer Hermes announces a bot question as an event (answered with `clarify.respond`).
        const payload = ev.payload as HermesPendingApproval & { execution_generation?: number };
        const evGen =
          typeof payload.execution_generation === "number"
            ? payload.execution_generation
            : typeof (ev as { execution_generation?: number }).execution_generation === "number"
              ? (ev as { execution_generation?: number }).execution_generation
              : undefined;
        if (typeof evGen === "number") {
          execGenerationRef.current = evGen;
        }
        const { clarify } = splitSnapshotPrompt({
          ...payload,
          ...(typeof evGen === "number" ? { execution_generation: evGen } : {}),
          kind: "clarify",
        });
        if (clarify && !isClarifyAlreadyAnswered(activeSessionRef.current, clarify)) {
          setPendingClarify(clarify);
          notifyIfBackgrounded({
            title: `${visual.label} · Rückfrage`,
            body: String(clarify.params.question || "Der Bot hat eine Frage."),
            bot: profile.name,
            tag: `clarify-${profile.name}`,
          });
          scrollToBottomWithSettle();
        }
      } else if (ev.type === "clarify.settled") {
        const settledId = String((ev.payload as { prompt_id?: unknown }).prompt_id || "");
        setPendingClarify((cur) => (cur && (!settledId || cur.params.__prompt_id === settledId) ? null : cur));
      } else if (ev.type === "approval.cancelled" || ev.type === "approval.settled") {
        setPendingApproval(null);
      } else if (ev.type === "connection.request" || ev.type === "connection.update") {
        const req = ev.payload as unknown as HermesConnectionRequest;
        if (req?.settled) {
          setPendingConnection(null);
        } else if (req?.targets) {
          setPendingConnection(req);
          scrollToBottomWithSettle();
        }
      } else if (ev.type === "error") {
        setIsStreaming(false);
        setActiveTool(null);
        if (typeof ev.payload.message === "string") {
          setChatError(ev.payload.message);
        }
      }
    });

    return unsubscribe;
  }, [refreshAccountUsage, scrollToBottom, scrollToBottomWithSettle]);

  function autoResizeInput(el: HTMLTextAreaElement | null) {
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(120, el.scrollHeight)}px`;
  }

  async function startNewChat() {
    setShowSessionsSheet(false);
    setChatError(null);
    setIsStreaming(false);
    setLiveStatus(null);
    setActiveTool(null);
    setPendingApproval(null);
    setPendingConnection(null);
    setPendingClarify(null);
    setPendingSecret(null);
    setUsageLimitError(null);
    setUsage((prev) => ({
      ...prev,
      contextTokens: null,
      contextPercent: 0,
      totalTokens: null,
    }));

    // Archive the current canonical chat cleanly (preserving 100% of its messages in Chat-Verlauf)
    // and immediately create a genuinely new canonical Bot Chat / Privater Chat with 0% context.
    const previousSid = activeSessionRef.current;
    const previousRealTitle = (sessions.find((s) => s.id === previousSid)?.title || "").trim();
    // Only a chat that really holds the canonical name has to give it up for the new one.
    if (previousSid && (previousRealTitle ? previousRealTitle === canonicalTitle : activeTitle === canonicalTitle)) {
      const stamp = new Date().toLocaleString("de-DE", {
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      });
      const archiveTitle = `Chat ${stamp}`;
      // Update both REST (?profile=...) and WS gateway title so canonical title is freed immediately
      await Promise.all([
        renameSession(previousSid, archiveTitle, profile.name).catch(() => null),
        wsState === "connected"
          ? hermesWs
              .call("session.title", {
                session_id: previousSid,
                profile: profile.name,
                title: archiveTitle,
              })
              .catch(() => null)
          : Promise.resolve(),
      ]);
    }

    if (wsState === "connected") {
      try {
        // Create untitled first so Hermes 1.0 never resolves back to an old "Bot Chat" session,
        // then atomically rotate the canonical title in SQLite via BFF so crons follow the new chat.
        const created = await hermesWs.call<{
          session_id: string;
          execution_generation?: number;
        }>("session.create", {
          profile: profile.name,
          request_id: randomClientId("fresh"),
          source: "gui",
        });
        await Promise.all([
          fetch("/api/pocket/bot-chat", {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              profile: profile.name,
              sessionId: created.session_id,
              title: canonicalTitle,
              archiveTitle: `Archiv · ${canonicalTitle} (${new Date().toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" })})`,
            }),
          }).catch(() => null),
          hermesWs
            .call("session.title", {
              session_id: created.session_id,
              profile: profile.name,
              title: canonicalTitle,
            })
            .catch(() => null),
        ]);
        setActiveSessionId(created.session_id);
        setActiveTitle(canonicalTitle);
        setMainChatId(created.session_id); // the chat the user just started is now the main chat
        onRegisterSession?.(profile.name, created.session_id);
        onMarkBotRead?.(profile.name, { sessionId: created.session_id, lastActiveMs: Date.now() });
        if (typeof created.execution_generation === "number") {
          execGenerationRef.current = created.execution_generation;
        }
        attachedOnWsRef.current = true;
        setMessages([
          {
            id: `sys-new-${Date.now()}`,
            role: "system",
            content: previousSid
              ? "Neue Session gestartet (vorheriger Chat bleibt im Verlauf gespeichert)."
              : "Neue Session gestartet.",
            timestamp: Date.now(),
          },
        ]);
        void refreshSessionsList(false);
        return;
      } catch (err) {
        setChatError(
          err instanceof Error ? err.message : "Neue Session konnte nicht erstellt werden."
        );
      }
    }

    setActiveSessionId(null);
    setActiveTitle(canonicalTitle);
    setMessages([]);
    attachedOnWsRef.current = false;
  }

  function handleAddFiles(fileList: FileList | File[] | null, forceImage = false) {
    if (!fileList || fileList.length === 0) return;
    const added: QueuedAttachment[] = [];
    const available = Math.max(0, 8 - attachments.length);
    if (fileList.length > available) {
      setChatError("Maximal 8 Anhänge. Nicht übernommen: " + (fileList.length - available));
    }
    for (const file of Array.from(fileList).slice(0, available)) {
      const isImage = forceImage || file.type.startsWith("image/");
      const previewUrl = isImage ? URL.createObjectURL(file) : undefined;
      if (previewUrl) createdBlobUrlsRef.current.add(previewUrl);
      added.push({
        id: randomClientId("att"),
        file,
        isImage,
        previewUrl,
      });
    }
    setAttachments((prev) => {
      const combined = [...prev, ...added];
      const kept = combined.slice(0, 8);
      for (const dropped of combined.slice(8)) {
        if (dropped.previewUrl) {
          URL.revokeObjectURL(dropped.previewUrl);
          createdBlobUrlsRef.current.delete(dropped.previewUrl);
        }
      }
      return kept;
    });
  }

  useEffect(() => {
    const onWindowPaste = (ev: ClipboardEvent) => {
      if (showBrowserDesktop) return;
      const target = ev.target as HTMLElement | null;
      if (target && (target === textareaRef.current || target.tagName === "INPUT" || target.tagName === "TEXTAREA")) {
        return;
      }
      const images = extractPastedImages(ev.clipboardData);
      if (images.length > 0) {
        ev.preventDefault();
        handleAddFiles(images, true);
        textareaRef.current?.focus();
      }
    };
    window.addEventListener("paste", onWindowPaste);
    return () => window.removeEventListener("paste", onWindowPaste);
  }, [showBrowserDesktop, attachments.length]);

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

  function appendSystemNotice(text: string) {
    setMessages((prev) => [
      ...prev,
      {
        id: `sys-${Date.now()}`,
        role: "system",
        content: text,
        timestamp: Date.now(),
      },
    ]);
    scrollToBottom();
  }

  async function tryHandleSlashCommand(rawText: string): Promise<boolean> {
    if (!rawText.startsWith("/")) return false;
    const [cmdRaw, ...rest] = rawText.trim().split(/\s+/);
    const cmd = cmdRaw.toLowerCase();
    const arg = rest.join(" ").trim();

    if (cmd === "/new" || cmd === "/neu") {
      await startNewChat();
      return true;
    }

    if (cmd === "/help" || cmd === "/hilfe") {
      appendSystemNotice(
        "Chat-Befehle: /model (Modell & Fallback) · /provider <Anbieter> · /limit (Verbrauch) · /secret [KEY] (Passwort/API-Key sicher speichern) · /new (neuer Chat)"
      );
      return true;
    }

    if (cmd === "/limit" || cmd === "/usage") {
      void refreshAccountUsage(activeSessionId);
      setShowLimitSheet(true);
      return true;
    }

    if (cmd === "/secret" || cmd === "/key" || cmd === "/passwort") {
      setManualSecret({ open: true, initialKey: arg });
      scrollToBottomWithSettle();
      return true;
    }

    if (cmd === "/provider" || cmd === "/anbieter") {
      setModelPickerState({ open: true, search: "", provider: arg });
      return true;
    }

    if (cmd === "/model" || cmd === "/modell") {
      if (!arg) {
        setModelPickerState({ open: true, search: "", provider: "" });
        return true;
      }

      // Support explicit provider/model syntax or fuzzy search across configured Hermes providers
      try {
        const options = await fetchModelOptions(profile.name, false);
        const providers = options.providers || [];

        if (arg.includes("/")) {
          const [provRaw, ...modelParts] = arg.split("/");
          const modelQuery = modelParts.join("/").trim();
          const matchedProv = providers.find(
            (p) =>
              p.slug.toLowerCase() === provRaw.toLowerCase() ||
              p.name.toLowerCase() === provRaw.toLowerCase()
          );
          if (matchedProv && modelQuery) {
            const exactModel =
              matchedProv.models.find((m) => m.toLowerCase() === modelQuery.toLowerCase()) ||
              modelQuery;
            const res = await updateProfileModel(profile.name, matchedProv.slug, exactModel);
            setActiveModelOverride({ provider: res.provider, model: res.model });
            appendSystemNotice(`Modell gewechselt: ${res.provider} / ${res.model}`);
            void onRefreshProfiles();
            return true;
          }
        }

        const q = arg.toLowerCase();
        const matches: Array<{ provider: string; model: string }> = [];
        for (const p of providers) {
          for (const m of p.models || []) {
            if (m.toLowerCase() === q) {
              matches.unshift({ provider: p.slug, model: m });
            } else if (m.toLowerCase().includes(q)) {
              matches.push({ provider: p.slug, model: m });
            }
          }
        }

        const exact = matches.find((m) => m.model.toLowerCase() === q);
        if (exact || matches.length === 1) {
          const target = exact || matches[0];
          const res = await updateProfileModel(profile.name, target.provider, target.model);
          setActiveModelOverride({ provider: res.provider, model: res.model });
          appendSystemNotice(`Modell gewechselt: ${res.provider} / ${res.model}`);
          void onRefreshProfiles();
          return true;
        }

        // Multiple or no exact match: open picker pre-filtered so the user picks with one tap
        setModelPickerState({ open: true, search: arg, provider: "" });
        return true;
      } catch (err) {
        setChatError(
          err instanceof Error ? err.message : "Modellwechsel fehlgeschlagen."
        );
        return true;
      }
    }

    return false;
  }

  async function handleSend(overrideText?: string, queued?: QueuedOfflineMessage) {
    stopActiveDictation();
    const isProgrammatic = overrideText !== undefined;
    const rawText = (overrideText ?? textareaRef.current?.value ?? input).trim();
    const pendingFiles = isProgrammatic ? [] : [...attachments];
    if (!rawText && pendingFiles.length === 0) return;

    const activeReply = isProgrammatic ? null : replyTo;
    const quotePrefix = activeReply
      ? `> ${activeReply.author}: ${activeReply.excerpt}\n\n`
      : "";
    const text = quotePrefix ? `${quotePrefix}${rawText}` : rawText;

    // Handle /model, /provider, /new, /help directly in chat
    if (!queued && pendingFiles.length === 0 && !activeReply && rawText.startsWith("/")) {
      const handled = await tryHandleSlashCommand(rawText);
      if (handled) {
        if (!isProgrammatic) {
          setInput("");
          saveBotDraft(profile.name, "");
          if (textareaRef.current) {
            textareaRef.current.value = "";
            textareaRef.current.style.height = "auto";
          }
        }
        return;
      }
      // Unknown slash command falls through as normal text
    }

    const entry = queued ?? {
      taskId: !isPrivateBot && !isProgrammatic && boardDraft.current?.text === rawText
        ? boardDraft.current.id : undefined,
      id: randomClientId("sub"), text, createdAt: Date.now(),
      session: activeSessionId ?? initialSessionId ?? undefined,
    };
    if (wsState !== "connected") {
      if (pendingFiles.length === 0 && text.trim()) {
        outbox.put(entry);
        setChatError(null);
        if (!isProgrammatic) {
          setInput("");
          saveBotDraft(profile.name, "");
          setReplyTo(null);
          if (textareaRef.current) {
            textareaRef.current.value = "";
            textareaRef.current.style.height = "auto";
          }
        }
        scrollToBottom(true);
        return;
      }
      setChatError("Keine Live-Verbindung zum Hermes-Gateway. Dateien können erst online gesendet werden.");
      return;
    }

    setChatError(null);
    playSendSound();
    lastSentVoiceRef.current = isVoiceMessage(rawText);
    lastSubmittedPromptRef.current = rawText;
    if (shouldSpeakReply(getVoiceReplySettings(profile.name), lastSentVoiceRef.current)) primeAudio();
    if (!isProgrammatic) {
      setInput("");
      saveBotDraft(profile.name, "");
      setReplyTo(null);
      setAttachments([]);
      if (textareaRef.current) {
        textareaRef.current.value = "";
        textareaRef.current.style.height = "auto";
      }
      // Guard against late iOS keyboard dictation commits arriving right after send
      window.setTimeout(() => {
        setInput((cur) => (cur.trim() === rawText ? "" : cur));
        if (textareaRef.current && textareaRef.current.value.trim() === rawText) {
          textareaRef.current.value = "";
          textareaRef.current.style.height = "auto";
        }
      }, 90);
    }

    let sid = activeSessionId;
    const optimisticId = `u-${entry.id}`;
    let appendedOptimistic = false;
    try {
      if (!sid) {
        const hasCanonical = sessions.some((s) => (s.title || "").trim() === canonicalTitle);
        const created = await hermesWs.call<{
          session_id: string;
          stored_session_id?: string;
          execution_generation?: number;
        }>("session.create", {
          profile: profile.name,
          request_id: randomClientId("req"),
          source: "gui",
          ...(!hasCanonical ? { title: canonicalTitle } : {}),
        });
        sid = created.session_id;
        if (typeof created.execution_generation === "number") {
          execGenerationRef.current = created.execution_generation;
        }
        attachedOnWsRef.current = true;
        setActiveSessionId(sid);
        setMainChatId(sid);
        onRegisterSession?.(profile.name, sid);
        setActiveTitle(
          !hasCanonical ? canonicalTitle : (text || pendingFiles[0]?.file.name || "Chat").slice(0, 48)
        );
        void refreshSessionsList(false);
      } else if (!attachedOnWsRef.current) {
        const resumed = await hermesWs.call<{
          session_id?: string;
          execution_generation?: number;
        }>("session.resume", {
          session_id: sid,
          profile: profile.name,
          omit_messages: true,
        });
        if (resumed?.session_id) sid = resumed.session_id;
        if (typeof resumed?.execution_generation === "number") {
          execGenerationRef.current = resumed.execution_generation;
        }
        attachedOnWsRef.current = true;
      }

      // Stage any selected images and files natively in Hermes before prompt.submit
      const imageAttachments: Array<{ path: string; mime: string }> = [];
      const fileRefs: string[] = [];

      if (pendingFiles.length > 0) {
        setUploadingAttachments(true);
        for (const item of pendingFiles) {
          if (item.isImage) {
            const dataUrl = await prepareChatImageDataUrl(item.file, 1600);
            const staged = await hermesWs.call<{ path?: string; mime?: string }>(
              "image.attach_bytes",
              {
                session_id: sid,
                profile: profile.name,
                content_base64: dataUrl,
                filename: item.file.name || "photo.jpg",
              },
              30_000
            );
            if (staged?.path) {
              imageAttachments.push({
                path: staged.path,
                mime: staged.mime || "image/jpeg",
              });
            }
          } else {
            const uploaded = await uploadChatFile(item.file, profile.name);
            const attached = await hermesWs.call<{ ref_text?: string; path?: string }>(
              "file.attach",
              {
                session_id: sid,
                profile: profile.name,
                ...(uploaded.staged_upload
                  ? { staged_upload: uploaded.staged_upload }
                  : { path: uploaded.path }),
                name: item.file.name,
              },
              30_000
            );
            if (attached?.ref_text) {
              fileRefs.push(attached.ref_text);
            } else if (uploaded.path) {
              fileRefs.push(`[Datei: ${item.file.name} (${uploaded.path})]`);
            }
          }
        }
        setUploadingAttachments(false);
      }

      const combinedText = [
        ...fileRefs,
        text || (imageAttachments.length > 0 ? "Bitte schau dir dieses Bild an." : ""),
      ]
        .filter(Boolean)
        .join("\n\n");

      setMessages((prev) => [
        ...prev,
        {
          id: optimisticId,
          role: "user",
          content: text,
          timestamp: Date.now(),
          attachments: pendingFiles.map((a) => ({
            name: a.file.name,
            isImage: a.isImage,
            previewUrl: a.previewUrl,
          })),
        },
      ]);
      appendedOptimistic = true;
      setDelivery({id: optimisticId, confirmed: false});
      setIsStreaming(true);
      scrollToBottom(true);

      const start = performance.now();
      if(!isPrivateBot && sid)sentAt.current=isStreaming?null:{session:sid,start,id:entry.id};
      await hermesWs.call("prompt.submit", {
        session_id: sid,
        profile: profile.name,
        submission_id: entry.id,
        text: combinedText,
        ...(imageAttachments.length > 0 ? { attachments: imageAttachments } : {}),
        ...(activeModelOverride ? { model_override: activeModelOverride } : {}),
      }).then(()=>{if(!isPrivateBot)recordDelivery(performance.now()-start,true);},err=>{
        if(sentAt.current?.id===entry.id)sentAt.current=null;
        if(!isPrivateBot)recordDelivery(performance.now()-start,false);
        throw err;
      });
      setDelivery(current => current?.id === optimisticId ? {...current, confirmed: true} : current);
      if (queued) outbox.remove(entry.id);
      if(entry.taskId && sid && !isPrivateBot){
        boardDraft.current=null;
        trackTask(entry.taskId,profile.name,sid,entry.id);
      }
    } catch (err) {
      setUploadingAttachments(false);
      setIsStreaming(false);
      if (appendedOptimistic) {
        setMessages((prev) => prev.filter((m) => m.id !== optimisticId));
      }
      const unconfirmed = err instanceof UnconfirmedSubmission;
      if (pendingFiles.length === 0 && text.trim() && (queued || unconfirmed || isTransientNetworkError(err))) {
        outbox.put(failedAttempt({...entry, unconfirmed, session: sid ?? entry.session}, isTransientNetworkError(err)));
        setChatError(null);
        return;
      }
      setInput(text);
      if (pendingFiles.length > 0) setAttachments(pendingFiles);
      setChatError(unconfirmed ? "Versand nicht bestätigt. Bitte vor erneutem Senden den Verlauf prüfen." : err instanceof Error ? err.message : "Nachricht konnte nicht gesendet werden.");
    }
  }
  handleSendRef.current = handleSend;

  async function handleInterrupt() {
    if (!activeSessionId || wsState !== "connected") return;
    try {
      await hermesWs.call("session.interrupt", {
        session_id: activeSessionId,
        profile: profile.name,
        execution_generation: execGenerationRef.current,
      });
      setIsStreaming(false);
      setActiveTool(null);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : "Konnte Antwort nicht stoppen.");
    }
  }

  async function handleApprovalDecision(choice: "once" | "session" | "always" | "deny") {
    if (!pendingApproval) return;
    if (pendingApproval.server_request_id !== undefined) {
      hermesWs.sendResponse(pendingApproval.server_request_id, { choice });
      setPendingApproval(null);
      return;
    }
    if (!activeSessionId) return;
    const promptId =
      pendingApproval.prompt_id ||
      pendingApproval.request_id ||
      pendingApproval.approval_id ||
      pendingApproval.id;
    try {
      await hermesWs.call("approval.respond", {
        session_id: activeSessionId,
        profile: profile.name,
        execution_generation:
          pendingApproval.execution_generation ?? execGenerationRef.current,
        prompt_id: promptId,
        choice,
      });
      setPendingApproval(null);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : "Freigabe konnte nicht übermittelt werden.");
    }
  }

  function handleClarifySubmit(
    answers: Record<string, string | null>,
    outcome: "submitted" | "cancelled"
  ) {
    if (!pendingClarify) return;
    if (pendingClarify.params.__snapshot === true) {
      const text = Object.values(answers)
        .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
        .join(", ");
      const promptId = typeof pendingClarify.params.__prompt_id === "string" ? pendingClarify.params.__prompt_id : "";
      const sid = activeSessionRef.current;
      if (promptId && sid) {
        // Answer exactly the open question; a plain chat message would leave the bot waiting and the
        // question would come back on every reload.
        const generation =
          typeof pendingClarify.params.__generation === "number" ? pendingClarify.params.__generation : execGenerationRef.current;
        const asked = pendingClarify;
        const answeredKey = markClarifyAnswered(sid, asked);
        const answerText = outcome === "submitted" ? text : "";
        setPendingClarify(null);

        void (async () => {
          try {
            await hermesWs.call("clarify.respond", {
              // Include `profile` so Hermes routes the answer to named-profile sibling authorities
              // (Hermes strips `profile` via `_PROFILE_IMPLICIT` before strict param validation).
              session_id: sid,
              profile: profile.name,
              execution_generation: generation,
              prompt_id: promptId,
              answer: answerText,
            });
            setIsStreaming(true);
            return;
          } catch (firstErr) {
            // If the user explicitly clicked X (cancel), always keep the card dismissed.
            if (outcome === "cancelled") return;
            // Refresh live generation/prompt_id via session.resume and retry once automatically.
            try {
              const snap = await hermesWs.call<{
                execution_generation?: number;
                pending_approval?: HermesPendingApproval | null;
                prompts?: HermesPendingApproval[];
              }>("session.resume", { session_id: sid, profile: profile.name });
              const freshGen =
                typeof snap?.execution_generation === "number" ? snap.execution_generation : generation;
              execGenerationRef.current = freshGen;
              const livePrompt = snap?.pending_approval || snap?.prompts?.[0] || null;
              const freshPromptId = livePrompt?.kind === "clarify" && livePrompt.prompt_id ? livePrompt.prompt_id : promptId;
              if (livePrompt?.kind === "clarify") {
                await hermesWs.call("clarify.respond", {
                  session_id: sid,
                  profile: profile.name,
                  execution_generation: freshGen,
                  prompt_id: freshPromptId,
                  answer: answerText,
                });
                setIsStreaming(true);
                return;
              }
              // Prompt is already closed on Hermes: if user picked an answer, send it as a normal reply.
              if (answerText) {
                setIsStreaming(true);
                await hermesWs.call("prompt.submit", {
                  session_id: sid,
                  profile: profile.name,
                  submission_id: randomClientId("sub"),
                  text: answerText,
                  ...(activeModelOverride ? { model_override: activeModelOverride } : {}),
                });
              }
              return;
            } catch {
              setIsStreaming(false);
              if (answeredKey) answeredClarifyKeys.delete(answeredKey);
              setPendingClarify(asked);
              setChatError(
                firstErr instanceof Error ? firstErr.message : "Antwort konnte nicht übermittelt werden."
              );
            }
          }
        })();
        return;
      }
      // No prompt id (older Hermes): a typed reply ends the open question at once.
      markClarifyAnswered(sid, pendingClarify);
      setPendingClarify(null);
      if (outcome === "submitted" && text && sid && wsState === "connected") {
        setIsStreaming(true);
        void hermesWs
          .call("prompt.submit", {
            session_id: sid,
            profile: profile.name,
            submission_id: randomClientId("sub"),
            text,
            ...(activeModelOverride ? { model_override: activeModelOverride } : {}),
          })
          .catch(() => setIsStreaming(false));
      }
      return;
    }
    markClarifyAnswered(activeSessionRef.current, pendingClarify);
    if (outcome === "cancelled") {
      hermesWs.sendResponse(pendingClarify.id, { outcome: "cancelled" });
    } else {
      hermesWs.sendResponse(pendingClarify.id, { answers, outcome: "submitted" });
      setIsStreaming(true);
    }
    setPendingClarify(null);
  }

  function handleSecretSubmit(value: string) {
    if (!pendingSecret) return;
    hermesWs.sendResponse(pendingSecret.id, { value });
    setPendingSecret(null);
    appendSystemNotice("Sichere Eingabe verschlüsselt an den Bot übermittelt.");
  }

  function handleSecretCancel() {
    if (!pendingSecret) return;
    hermesWs.sendResponse(pendingSecret.id, { value: "" });
    setPendingSecret(null);
  }

  async function handleQuickSwitchToFallback() {
    const target = fallbacks[0] || RECOMMENDED_ANTHROPIC_FALLBACK;
    setSwitchingFallback(true);
    try {
      const res = await updateProfileModel(profile.name, target.provider, target.model);
      setActiveModelOverride({ provider: res.provider, model: res.model });
      setUsageLimitError(null);
      appendSystemNotice(`Auf Fallback gewechselt: ${res.provider} / ${res.model}`);
      void onRefreshProfiles();
    } catch (err) {
      setChatError(
        err instanceof Error ? err.message : "Wechsel auf Anthropic-Fallback fehlgeschlagen."
      );
    } finally {
      setSwitchingFallback(false);
    }
  }

  async function handleConfirmDeleteSession() {
    if (!sessionToDelete) return;
    setDeletingSession(true);
    try {
      await deleteSession(sessionToDelete.id, profile.name);
      forgetSession(archiveScope, sessionToDelete.id);
      const next = sessions.filter((s) => s.id !== sessionToDelete.id);
      setSessions(next);
      if (activeSessionId === sessionToDelete.id) {
        if (next.length > 0) {
          await loadSessionHistory(next[0].id, next[0].title);
        } else {
          await startNewChat();
        }
      }
      setSessionToDelete(null);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : "Chat konnte nicht gelöscht werden.");
    } finally {
      setDeletingSession(false);
    }
  }

  const teammates = useMemo(() => {
    if (isPrivateBot) return [];
    return allProfiles
      .filter((p) => p.name !== profile.name)
      .map((p) => {
        const vis = getBotVisual(p);
        return {
          name: p.name,
          label: vis.label,
          handle: getBotHandle(p.name, allProfileNames),
        };
      });
  }, [allProfileNames, allProfiles, isPrivateBot, profile.name]);

  const limitSummary = useMemo(() => getPrimaryLimitSummary(usage), [usage]);
  const primaryFallback = fallbacks[0] || RECOMMENDED_ANTHROPIC_FALLBACK;
  const hasAnthropicFallback = fallbacks.some((f) =>
    f.provider.toLowerCase().includes("anthropic")
  );
  const currentActiveModel =
    activeModelOverride?.model || usage.model || profile.model || "Standard";
  const currentActiveProvider =
    activeModelOverride?.provider || usage.provider || profile.provider || null;

  function buyFromLink(item: { title: string; href: string; price: string | null }) {
    let shop = "";
    try {
      shop = new URL(item.href).hostname.replace(/^www\./i, "");
    } catch {
      shop = "dem Shop";
    }
    handleBuyDeal({ shop, title: item.title.replace(/\*\*|__/g, ""), price: item.price || "dem angezeigten Preis", url: item.href });
  }

  const newestAnswerIdx = useMemo(() => {
    for (let idx = messages.length - 1; idx >= 0; idx--) {
      const m = messages[idx];
      if (m.role === "assistant" && !m.streaming && m.content.trim()) return idx;
    }
    return -1;
  }, [messages]);

  function handleBuyDeal(picked: DetectedDealCard) {
      const sid = activeSessionRef.current;
      if (!sid || wsState !== "connected" || isStreaming) return;
      const buyText = picked.url
        ? `Bitte bestelle ${picked.title} bei ${picked.shop} für ${picked.price} (${picked.url}) und bereite alles bis zur finalen Bestellübersicht vor.`
        : `Bitte bestelle ${picked.title} bei ${picked.shop} für ${picked.price} und bereite alles bis zur finalen Bestellübersicht vor.`;
      const optimisticBuyId = `u-buy-${Date.now()}`;
      setMessages((prev) => [
        ...prev,
        {
          id: optimisticBuyId,
          role: "user",
          content: buyText,
          timestamp: Date.now(),
        },
      ]);
      setIsStreaming(true);
      setChatError(null);
      scrollToBottomWithSettle(true);
      const modelOverride = activeModelOverrideRef.current;
      void hermesWs
        .call("prompt.submit", {
          session_id: sid,
          profile: profile.name,
          submission_id: randomClientId("sub"),
          text: buyText,
          ...(modelOverride ? { model_override: modelOverride } : {}),
        })
        .catch((err) => {
          setIsStreaming(false);
          setMessages((prev) => prev.filter((m) => m.id !== optimisticBuyId));
          setChatError(err instanceof Error ? err.message : "Bestellanfrage konnte nicht gesendet werden.");
        });
  }

  return (
    <div
      className="chat-screen"
      onDragEnter={(e) => {
        if (!e.dataTransfer?.types?.includes("Files")) return;
        e.preventDefault();
        dragDepthRef.current += 1;
        setIsDragOver(true);
      }}
      onDragOver={(e) => {
        if (!e.dataTransfer?.types?.includes("Files")) return;
        e.preventDefault();
      }}
      onDragLeave={() => {
        dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
        if (dragDepthRef.current === 0) setIsDragOver(false);
      }}
      onDrop={(e) => {
        dragDepthRef.current = 0;
        setIsDragOver(false);
        const files = e.dataTransfer?.files;
        if (files && files.length > 0) {
          e.preventDefault();
          handleAddFiles(files, false);
          textareaRef.current?.focus();
        }
      }}
      onTouchStart={(e) => {
        if (hideBackButton || e.touches.length !== 1) return;
        const t = e.touches[0];
        if (t.clientX <= 28) {
          swipeStartRef.current = { x: t.clientX, y: t.clientY };
        } else {
          swipeStartRef.current = null;
        }
      }}
      onTouchEnd={(e) => {
        const start = swipeStartRef.current;
        swipeStartRef.current = null;
        if (!start || hideBackButton || e.changedTouches.length !== 1) return;
        const t = e.changedTouches[0];
        const dx = t.clientX - start.x;
        const dy = Math.abs(t.clientY - start.y);
        if (dx > 72 && dx > dy * 1.6) {
          onBack();
        }
      }}
    >
      <ChatBackground />
      <ChatHeaderBar
        visual={visual}
        avatarUrl={avatarUrl}
        isPrivateBot={isPrivateBot}
        hideBackButton={Boolean(hideBackButton)}
        otherUnreadCount={otherUnreadCount}
        working={isStreaming || Boolean(ownActivity[profile.name]?.working)}
        workKind={isStreaming ? "user" : ownActivity[profile.name]?.kind}
        onBack={onBack}
        onOpenAvatarLightbox={() => setShowAvatarLightbox(true)}
        onOpenBotSettings={onOpenBotSettings}
        onOpenOptions={() => {
          setActionsMode("all");
          setShowActionsSheet(true);
        }}
        inChatSearchOpen={inChatSearchOpen}
        inChatSearchQuery={inChatSearchQuery}
        searchInputRef={searchInputRef}
        inChatMatchIndices={inChatMatchIndices}
        activeMatchPos={activeMatchPos}
        chatQuickFilter={chatQuickFilter}
        pinnedMessages={pinnedMessages}
        activePinCursor={activePinCursor}
        onSearchQueryChange={setInChatSearchQuery}
        onJumpToMatch={(pos) => jumpToSearchMatch(pos, inChatMatchIndices)}
        onCloseSearch={() => {
          setInChatSearchOpen(false);
          setInChatSearchQuery("");
          setChatQuickFilter("all");
        }}
        onFilterChange={setChatQuickFilter}
        onJumpToPin={(currentPin) => {
          const targetIdx = stableMessageKeys.findIndex((k) => k === currentPin.msgKey);
          if (targetIdx >= 0) {
            setVisibleCount((c) => Math.max(c, messages.length));
            requestAnimationFrame(() => {
              const el = scrollRef.current?.querySelector(`[data-msg-idx="${targetIdx}"]`);
              if (el && typeof el.scrollIntoView === "function") {
                el.scrollIntoView({ behavior: "smooth", block: "center" });
              }
            });
          }
          if (pinnedMessages.length > 1) {
            setActivePinCursor((n) => (n + 1) % pinnedMessages.length);
          }
        }}
        onUnpin={(currentPin) =>
          handleTogglePinMessage(currentPin.msgKey, currentPin.excerpt, currentPin.author)
        }
      />

      <div
        ref={scrollRef}
        className="chat-messages"
        onScroll={handleMessagesScroll}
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
        <div ref={messagesInnerRef} className="chat-messages-inner">
        {renderFrom === 0 &&
          !inChatSearchOpen &&
          !loadingChat &&
          activeSessionId &&
          messages.length >= 50 &&
          storedEntries?.sid === activeSessionId &&
          storedEntries.count > messages.length &&
          !(olderLoad?.sid === activeSessionId && olderLoad.done) && (
            <button
              type="button"
              className="btn sm"
              style={{ alignSelf: "center", margin: "6px 0" }}
              disabled={olderLoad?.sid === activeSessionId && olderLoad.busy}
              onClick={() => void loadOlderFromServer()}
            >
              {olderLoad?.sid === activeSessionId && olderLoad.busy ? "Lade ältere Nachrichten…" : "Ältere Nachrichten vom Server laden"}
            </button>
          )}
        {hiddenOlderCount > 0 && messages.length > 0 && !loadingChat && (
          <button
            type="button"
            className="btn sm"
            style={{ alignSelf: "center", margin: "6px 0" }}
            onClick={() => {
              const el = scrollRef.current;
              if (el) expandScrollRef.current = { height: el.scrollHeight, top: el.scrollTop };
              setVisibleCount((c) => c + VISIBLE_MESSAGES_STEP);
            }}
          >
            Ältere Nachrichten anzeigen ({hiddenOlderCount})
          </button>
        )}
        {sideChatTarget && (
          <div className="notice" style={{ alignItems: "center" }}>
            <span style={{ flex: 1 }}>
              Das ist ein Nebenchat{activeTitle ? ` („${activeTitle}“)` : ""}. Dein Hauptchat mit {visual.label} ist ein anderer.
            </span>
            <button
              type="button"
              className="btn sm primary"
              onClick={() => void loadSessionHistory(sideChatTarget.id, canonicalTitle)}
            >
              Hauptchat öffnen
            </button>
          </div>
        )}
        {wsState !== "connected" && (
          <div className="notice warn">
            <AlertCircle size={17} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>
              Verbindung: {wsState === "connecting" ? "wird aufgebaut…" : "getrennt – verbinde neu…"}
            </span>
          </div>
        )}

        {chatError && (
          <div className="notice err">
            <AlertCircle size={17} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{chatError}</span>
          </div>
        )}

        {loadingChat && messages.length === 0 ? (
          <div className="empty-state" style={{ background: "transparent", border: "none" }}>
            <p>Lade Verlauf…</p>
          </div>
        ) : messages.length === 0 ? (
          <div className="empty-state" style={{ marginTop: 32, background: "transparent", border: "none" }}>
            <div style={{ display: "flex", justifyContent: "center", marginBottom: 14 }}>
              <BotAvatar visual={visual} imageUrl={avatarUrl} size="lg" />
            </div>
            <h3>{visual.label}</h3>
            <p>{profile.description || `Schreibe eine Nachricht an ${visual.label}.`}</p>
          </div>
        ) : (
          messages.slice(renderFrom).map((msg, offset) => {
            const i = renderFrom + offset;
            const all = messages;
            // The quick buttons sit under the newest answer only; every message has them on a long press.
            const isNewestAnswer = i === newestAnswerIdx;
            const curMs = toTimestampMs(msg.timestamp);
            const prevMs = i > 0 ? toTimestampMs(messages[i - 1].timestamp) : null;
            const showDivider =
              curMs !== null && (prevMs === null || curMs - prevMs > 10 * 60 * 1000);

            if (msg.role === "tool") return null;
            if (
              chatQuickFilter !== "all" &&
              !matchesChatQuickFilter(msg, chatQuickFilter, pinnedKeySet, stableMessageKeys[i])
            ) {
              return null;
            }

            const handoffCards =
              msg.role === "assistant" && msg.handoffs?.length
                ? msg.handoffs.map((h, hi) => (
                    <HandoffCard
                      key={`ho-${stableMessageKeys[i]}-${hi}`}
                      fromLabel={visual.label}
                      handoff={h}
                      status={overlayLiveDeliveries(handoffStatuses.get(`${i}:${hi}`), liveDeliveries)}
                      profiles={allProfiles}
                      live={messageRoundList[i] === currentRound}
                      stale={
                        messageRoundList[i] < currentRound &&
                        Date.now() - (toTimestampMs(msg.timestamp) ?? Date.now()) > HANDOFF_STALE_MS
                      }
                      activity={botActivity}
                      onOpenBot={onOpenBot}
                    />
                  ))
                : null;
            if (handoffCards && !msg.streaming && !msg.content.trim() && !msg.error) {
              return <React.Fragment key={stableMessageKeys[i]}>{handoffCards}</React.Fragment>;
            }

            const isSilentAck =
              msg.role === "assistant" &&
              !msg.streaming &&
              !msg.error &&
              /^(?:\[SILENT\]|\[?NO_REPLY\]?)$/i.test(msg.content.trim());
            if (isSilentAck) return null;

            // Internal cronjob handovers (`[Cronjob "..." output — scheduled job, not the user...]`)
            // are hidden once the bot has produced a finished reply (either [SILENT]/NO_REPLY or a
            // real summary, unless the raw handover holds a [POCKET_PAGE:...] card the reply omitted).
            const isRawCronInput =
              msg.role === "user" &&
              !msg.streaming &&
              /^\[Cronjob\s+"[^"]+"\s+output\b/i.test(msg.content.trim());
            if (isRawCronInput) {
              let nextAssistant: typeof msg | undefined;
              for (let k = i + 1; k < all.length; k += 1) {
                const cand = all[k];
                if (cand.role === "user") break;
                if (cand.role === "assistant" && (cand.streaming || cand.content.trim())) {
                  nextAssistant = cand;
                  break;
                }
              }
              if (nextAssistant && !nextAssistant.streaming && !nextAssistant.error) {
                const nextTrim = nextAssistant.content.trim();
                const isNextSilent = /^(?:\[SILENT\]|\[?NO_REPLY\]?)$/i.test(nextTrim);
                const rawHasUnrepeatedPage =
                  extractPocketPages(msg.content).length > 0 &&
                  extractPocketPages(nextAssistant.content).length === 0;
                if (isNextSilent || (nextTrim.length > 0 && !rawHasUnrepeatedPage)) {
                  return null;
                }
              }
            }

            if (!msg.streaming && isContextCompactionMessage(msg.content)) return null;

            const isInternalNoise =
              !msg.streaming &&
              !msg.error &&
              isInternalBotNoiseMessage(msg) &&
              extractPocketPages(msg.content).length === 0 &&
              extractPackageCards(msg.content).length === 0;
            if (isInternalNoise) return null;

            const isEmptyAssistant =
              msg.role === "assistant" &&
              !msg.streaming &&
              !msg.content.trim() &&
              !msg.error &&
              (!msg.attachments || msg.attachments.length === 0);
            if (isEmptyAssistant) return null;

            const isReactionOnlyAssistant =
              msg.role === "assistant" &&
              !msg.streaming &&
              !msg.error &&
              extractBotReactions(msg.content).length > 0 &&
              !stripSecretRequestTag(msg.content).trim() &&
              extractPocketPages(msg.content).length === 0 &&
              extractPackageCards(msg.content).length === 0;
            if (isReactionOnlyAssistant) return null;

            const msgKey = String(msg.id ?? `idx-${i}`);
            const myEmojis = sessionReactions[msgKey] || [];
            const botEmojis = botReactionsByMsgIdx[i] || [];
            const allEmojis = Array.from(new Set([...myEmojis, ...botEmojis]));
            const cronParsed = parseCronjobResponseMessage(msg.content);
            let inheritedCronJobName: string | null = null;
            if (!cronParsed && msg.role === "assistant") {
              for (let k = i - 1; k >= 0; k -= 1) {
                const prev = all[k];
                if (prev.role === "user") {
                  if (/^\[Cronjob\s+"[^"]+"\s+output\b/i.test(prev.content.trim())) {
                    inheritedCronJobName = parseCronjobResponseMessage(prev.content)?.jobName || null;
                  }
                  break;
                }
                if (prev.role === "assistant" && prev.content.trim()) break;
              }
            }
            const routineBadgeName = cronParsed?.jobName || inheritedCronJobName;
            const effectiveRole: "user" | "assistant" | "system" = cronParsed
              ? "assistant"
              : msg.role;
            const displayRawContent = cronParsed ? cronParsed.body : msg.content;
            const isLatestMessage = i === messages.length - 1;
            const inlineChoiceCard =
              effectiveRole === "assistant" && !msg.streaming && !msg.error && isLatestMessage
                ? extractInlineChoiceCard(msg.content, true)
                : null;

            return (
              <React.Fragment key={stableMessageKeys[i]}>
                {showDivider && (
                  <div className="chat-time-divider">
                    {formatChatDividerTime(msg.timestamp)}
                  </div>
                )}
                {handoffCards}
                <div
                  data-msg-idx={i}
                  className={`msg-row ${effectiveRole}${activeMatchMsgIndex === i ? " chat-msg-match-highlight" : ""}`}
                >
                  {msg.role === "assistant" && msg.streaming && (
                    <div className="msg-author">
                      <span className="pulse-dot" />
                      <span>
                        {visual.label}{" "}
                        {activeTool
                          ? (() => {
                              const t = activeTool.toLowerCase();
                              if (t.includes("search") || t.includes("web") || t.includes("fetch")) return "sucht im Web…";
                              if (t.includes("browser") || t.includes("page")) return "liest Webseite…";
                              if (t.includes("image") || t.includes("codex") || t.includes("draw")) return "erstellt Bild…";
                              if (t.includes("mail") || t.includes("gmail") || t.includes("imap")) return "prüft E-Mails…";
                              if (t.includes("message_agent") || t.includes("dm")) return "fragt Teamkollegen…";
                              if (t.includes("cron")) return "prüft Routine…";
                              if (t.includes("write") || t.includes("patch") || t.includes("edit")) return "bearbeitet Datei…";
                              if (t.includes("terminal") || t.includes("exec") || t.includes("bash")) return "führt Befehl aus…";
                              return "arbeitet…";
                            })()
                          : liveStatus || "schreibt…"}
                      </span>
                    </div>
                  )}
                  <div
                    className={`msg-bubble${swipeReplyState?.msgKey === msgKey ? " is-swiping" : ""}`}
                    style={
                      swipeReplyState?.msgKey === msgKey
                        ? { transform: `translateX(${swipeReplyState.dx}px)` }
                        : undefined
                    }
                    onTouchStart={(e) => {
                      if (msg.streaming || !msg.content.trim()) return;
                      const clean = stripSecretRequestTag(msg.content) || msg.content;
                      const authorLabel = msg.role === "user" ? "Du" : visual.label;
                      startLongPress(e, msgKey, authorLabel, clean, msg.role);
                      startBubbleSwipe(e, msgKey, authorLabel, clean);
                    }}
                    onTouchMove={(e) => {
                      moveLongPress(e);
                      moveBubbleSwipe(e);
                    }}
                    onTouchEnd={() => {
                      cancelLongPress();
                      endBubbleSwipe();
                    }}
                    onTouchCancel={() => {
                      cancelLongPress();
                      endBubbleSwipe();
                    }}
                    onContextMenu={(e) => {
                      if (msg.streaming || !msg.content.trim()) return;
                      e.preventDefault();
                      const clean = stripSecretRequestTag(msg.content) || msg.content;
                      setContextMsg({
                        msgKey,
                        author: msg.role === "user" ? "Du" : visual.label,
                        text: clean,
                        role: msg.role,
                      });
                    }}
                  >
                    {swipeReplyState?.msgKey === msgKey && swipeReplyState.dx > 8 && (
                      <span
                        className={`msg-swipe-reply-icon${swipeReplyState.dx >= 31 ? " ready" : ""}`}
                        aria-hidden="true"
                      >
                        <Reply size={14} />
                      </span>
                    )}
                    {msg.attachments && msg.attachments.length > 0 && (
                      <div className="msg-attachments">
                        {msg.attachments.map((att, attIdx) =>
                          att.isImage && att.previewUrl ? (
                            <img
                              key={attIdx}
                              src={att.previewUrl}
                              alt={att.name}
                              className="msg-attachment-img"
                            />
                          ) : (
                            <span key={attIdx} className="msg-attachment-file">
                              <FileText size={14} />
                              {att.name}
                            </span>
                          )
                        )}
                      </div>
                    )}
                    {routineBadgeName && (
                      <div
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 5,
                          fontSize: "0.72rem",
                          fontWeight: 600,
                          color: "#c7d2fe",
                          background: "rgba(165, 180, 252, 0.12)",
                          border: "1px solid rgba(165, 180, 252, 0.24)",
                          borderRadius: 999,
                          padding: "2px 8px",
                          marginBottom: 8,
                        }}
                      >
                        <CalendarClock size={12} />
                        <span>Routine · {routineBadgeName}</span>
                      </div>
                    )}
                    {displayRawContent ? (
                      <>
                        {stripSecretRequestTag(displayRawContent) &&
                          (() => {
                            const proseText = stripSecretRequestTag(displayRawContent);
                            const dealList = msg.role === "assistant" ? extractProductDeals(msg.content) : [];
                            if (dealList.length === 0 || !containsLinkCardList(proseText)) {
                              if (foldLong && msg.role === "assistant" && !msg.streaming && !msg.error &&
                                  !inChatSearchOpen && proseText.length > 1500 && !dealList.length) {
                                return (
                                  <details className="long-answer">
                                    <summary>
                                      <span>{proseText.slice(0, 180).trim()}…</span>
                                      <strong>Antwort anzeigen</strong><b>Antwort einklappen</b>
                                    </summary>
                                    <SafeMarkdown text={proseText} onBuyLink={buyFromLink}
                                      buyDisabled={isStreaming || wsState !== "connected"} />
                                  </details>
                                );
                              }
                              return (
                                <SafeMarkdown
                                  text={proseText}
                                  onBuyLink={msg.role === "assistant" ? buyFromLink : undefined}
                                  buyDisabled={isStreaming || wsState !== "connected"}
                                />
                              );
                            }
                            // the bot's purchase suggestion stands first, the other results swipe after it
                            return (
                              <SafeMarkdown
                                text={proseText}
                                onBuyLink={buyFromLink}
                                buyDisabled={isStreaming || wsState !== "connected"}
                                leadingHrefs={dealList.map((d) => d.url).filter((u): u is string => Boolean(u))}
                                leadingCards={dealList.map((deal, dIdx) => (
                                  <ProductDealCard
                                    key={`lead-${deal.shop}-${dIdx}`}
                                    deal={deal}
                                    badge="Mein Vorschlag"
                                    disabled={isStreaming || wsState !== "connected"}
                                    onBuy={handleBuyDeal}
                                  />
                                ))}
                              />
                            );
                          })()}
                        {(msg.role === "assistant" || msg.role === "user") &&
                          extractPocketPages(msg.content).map((page) => (
                            <PocketPageCard
                              key={page.id}
                              page={page}
                              onOpen={setOpenPocketPage}
                            />
                          ))}
                        {(msg.role === "assistant" || msg.role === "user") &&
                          extractPackageCards(msg.content).map((pkg, pIdx) =>
                            hiddenPackageCards.has(`${i}:${pIdx}`) ? null : (
                              <PackageTrackingCard
                                key={`${pkg.shop}-${pkg.trackingNumber || pkg.orderNumber || pIdx}`}
                                pkg={pkg}
                              />
                            )
                          )}
                        {msg.role === "assistant" &&
                          extractSummaryCards(msg.content).map((sm, sIdx) => (
                            <SummaryCard key={`sum-${sIdx}`} summary={sm} />
                          ))}
                        {(msg.role === "assistant" || msg.role === "user") &&
                          extractChecklists(msg.content).map((cl) => (
                            <InteractiveChecklistCard
                              key={cl.id}
                              checklist={cl}
                              onSendStatus={(summary) => {
                                setInput(summary);
                                requestAnimationFrame(() => {
                                  if (textareaRef.current) {
                                    textareaRef.current.focus();
                                    autoResizeInput(textareaRef.current);
                                  }
                                });
                              }}
                            />
                          ))}
                        {msg.role === "assistant" &&
                          (() => {
                            const deals = extractProductDeals(msg.content);
                            if (deals.length === 0) return null;
                            // already shown first inside the result cards
                            if (containsLinkCardList(stripSecretRequestTag(displayRawContent))) return null;
                            return (
                              <div
                                className={`deal-carousel ${deals.length === 1 ? "single" : ""}`}
                                aria-label="Gefundene Angebote"
                              >
                                {deals.map((deal, dIdx) => (
                                  <ProductDealCard
                                    key={`${deal.shop}-${deal.title}-${dIdx}`}
                                    deal={deal}
                                    disabled={isStreaming || wsState !== "connected"}
                                    onBuy={handleBuyDeal}
                                  />
                                ))}
                              </div>
                            );
                          })()}
                      </>
                    ) : msg.streaming ? (
                      <span style={{ color: "var(--text-muted)" }}>…</span>
                    ) : null}
                    {msg.error && (
                      <div style={{ marginTop: 8, color: "var(--status-err)", fontSize: "0.82rem" }}>
                        Fehler: {msg.error}
                      </div>
                    )}
                  </div>
                  {inlineChoiceCard && (
                    <InlineChoiceCard
                      card={inlineChoiceCard}
                      botLabel={visual.label}
                      disabled={isStreaming || wsState !== "connected"}
                      onReply={(answer) => {
                        const sid = activeSessionRef.current;
                        if (!sid || wsState !== "connected" || isStreaming) return;
                        setMessages((prev) => [
                          ...prev,
                          {
                            id: `u-choice-${Date.now()}`,
                            role: "user",
                            content: answer,
                            timestamp: Date.now(),
                          },
                        ]);
                        setIsStreaming(true);
                        scrollToBottomWithSettle(true);
                        void hermesWs
                          .call("prompt.submit", {
                            session_id: sid,
                            profile: profile.name,
                            submission_id: randomClientId("sub"),
                            text: answer,
                            ...(activeModelOverride ? { model_override: activeModelOverride } : {}),
                          })
                          .catch((err) => {
                            setIsStreaming(false);
                            setChatError(
                              err instanceof Error
                                ? err.message
                                : "Antwort konnte nicht gesendet werden."
                            );
                          });
                      }}
                    />
                  )}
                  {!msg.streaming && msg.timestamp && (
                    <div className="msg-time">
                      {formatShortTime(msg.timestamp)}
                      {msg.role === "user" && delivery && delivery.id === msg.id && (
                        <span role="status">{delivery.confirmed ? " · Gesendet" : " · Wird gesendet…"}</span>
                      )}
                    </div>
                  )}
                  {allEmojis.length > 0 && (
                    <div className="msg-reactions-row" aria-label="Reaktionen">
                      {allEmojis.map((emoji) => (
                        <button
                          key={emoji}
                          type="button"
                          className={`msg-reaction-pill${myEmojis.includes(emoji) ? " mine" : ""}${burstReaction?.msgKey === msgKey && burstReaction.emoji === emoji ? " just-burst" : ""}`}
                          onClick={() => handleToggleReaction(msgKey, emoji)}
                        >
                          <span>{emoji}</span>
                        </button>
                      ))}
                    </div>
                  )}
                  {msg.role === "assistant" && !msg.streaming && msg.content.trim() && (isNewestAnswer || speakingMsgKey === msgKey) && (
                    <div className="msg-actions-row compact">
                      <button
                        type="button"
                        className="msg-action-btn"
                        aria-label="Auf Nachricht antworten"
                          title="Auf Nachricht antworten"
                        onClick={() => {
                          const clean = (stripSecretRequestTag(msg.content) || msg.content)
                            .replace(/\s+/g, " ")
                            .trim();
                          setReplyTo({
                            author: visual.label,
                            excerpt: clean.length > 140 ? `${clean.slice(0, 140)}…` : clean,
                          });
                          requestAnimationFrame(() => textareaRef.current?.focus());
                        }}
                      >
                        <Reply size={15} />
                      </button>
                      {isTtsSupported() && (
                        <button
                          type="button"
                          className={`msg-action-btn${speakingMsgKey === msgKey ? " active" : ""}`}
                          aria-label={speakingMsgKey === msgKey ? "Vorlesen stoppen" : "Nachricht vorlesen"}
                          title={speakingMsgKey === msgKey ? "Vorlesen stoppen" : "Vorlesen"}
                          onClick={() => toggleSpeakText(msgKey, stripSecretRequestTag(msg.content) || msg.content, { bot: profile.name })}
                        >
                          {speakingMsgKey === msgKey ? <Square size={13} /> : <Volume2 size={15} />}
                        </button>
                      )}
                      <button
                        type="button"
                        className="msg-action-btn"
                        aria-label="Nachricht kopieren"
                          title="Nachricht kopieren"
                        onClick={() => {
                          const clean = stripSecretRequestTag(msg.content) || msg.content;
                          const key = String(msg.id ?? i);
                          void navigator.clipboard?.writeText(clean).then(() => {
                            setCopiedMsgKey(key);
                            window.setTimeout(() => {
                              setCopiedMsgKey((cur) => (cur === key ? null : cur));
                            }, 1600);
                          });
                        }}
                      >
                        {copiedMsgKey === String(msg.id ?? i) ? (
                          <Check size={15} />
                        ) : (
                          <Copy size={15} />
                        )}
                      </button>
                      {typeof navigator !== "undefined" && typeof navigator.share === "function" && (
                        <button
                          type="button"
                          className="msg-action-btn"
                          aria-label="Nachricht teilen"
                          title="Nachricht teilen"
                          onClick={() => {
                            const clean = stripSecretRequestTag(msg.content) || msg.content;
                            void navigator
                              .share({ title: visual.label, text: clean })
                              .catch(() => undefined);
                          }}
                        >
                          <Share2 size={15} />
                        </button>
                      )}
                      {!isPrivateBot && teammates.length > 0 && onForwardToBot && (
                        <button
                          type="button"
                          className="msg-action-btn"
                          aria-label="An anderen Bot weiterleiten"
                          title="An anderen Bot weiterleiten"
                          onClick={() => {
                            const clean = msg.content.trim();
                            setForwardText(`Weitergeleitet von ${visual.label}:\n\n${clean}`);
                          }}
                        >
                          <Forward size={15} />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </React.Fragment>
            );
          })
        )}

        {shownLiveHandoffs.map((x, hi) => (
          <HandoffCard
            key={`live-ho-${x.handoff.callId ?? hi}`}
            fromLabel={visual.label}
            handoff={x.handoff}
            status={overlayLiveDeliveries(x.status, liveDeliveries)}
            profiles={allProfiles}
            live
            activity={botActivity}
            onOpenBot={onOpenBot}
          />
        ))}

        {(activeTool || liveStatus) && (
          <div className="live-strip" role="status" aria-live="polite">
            <span className="pulse-dot" />
            <span className="live-strip-main">
              {toolSteps > 0 && <strong>Schritt {toolSteps}</strong>}
              <span>{activeTool ? toolActivityLabel(activeTool) : liveStatus}</span>
            </span>
            {livePage && (
              <span className="live-strip-page" title={livePage.title}>
                {livePage.host}
                {livePage.title ? ` · ${livePage.title}` : ""}
              </span>
            )}
          </div>
        )}

        {pendingConnection && activeSessionId && pendingConnection.targets.length > 0 && (
          <InChatConnectionCard
            profileName={profile.name}
            sessionId={activeSessionId}
            request={pendingConnection}
            onUpdated={setPendingConnection}
          />
        )}

        {pendingClarify && (
          <ClarifyPromptCard
            key={String(pendingClarify.id ?? pendingClarify.params?.prompt_id ?? "clarify")}
            request={pendingClarify}
            botLabel={visual.label}
            onSubmit={handleClarifySubmit}
          />
        )}

        {pendingApproval && (
          <ApprovalPromptCard
            key={String(pendingApproval.server_request_id ?? pendingApproval.prompt_id ?? pendingApproval.command ?? "approval")}
            approval={pendingApproval}
            botLabel={visual.label}
            onDecide={handleApprovalDecision}
            onRememberRule={async (match) => {
              const existing = loadApprovalRules();
              const already = existing.some(
                (r) =>
                  r.action === "allow" &&
                  r.match.toLowerCase() === match.toLowerCase() &&
                  (r.profile || "") === profile.name
              );
              if (already) return;
              const next = [
                ...existing,
                {
                  id: `rule-${Date.now()}`,
                  match,
                  action: "allow" as const,
                  profile: profile.name,
                },
              ];
              saveApprovalRules(next);
              await updateServerUiPreferences({ approvalRules: next }).catch(() => null);
            }}
          />
        )}

        <OfflineQueueStack
          items={outbox.items}
          connected={wsState === "connected" && !loadingChat && !isStreaming && !uploadingAttachments}
          busy={outbox.busy}
          session={activeSessionId}
          volatile={outbox.volatile}
          onRetry={outbox.retry}
          onRemove={outbox.remove}
        />

        {pendingSecret && (
          <SecretPromptCard
            key={String(pendingSecret.id ?? pendingSecret.method ?? "secret")}
            request={pendingSecret}
            botLabel={visual.label}
            onSubmit={handleSecretSubmit}
            onCancel={handleSecretCancel}
          />
        )}

        {browserHelp && browserDesktop?.available && browserDesktop.path && (
          <div className="prompt-card" role="region" aria-label="Hilfe im Browser nötig">
            <div className="prompt-card-header">
              <div className="prompt-card-badge">
                <Monitor size={15} />
                <span>Hilfe im Browser nötig</span>
              </div>
            </div>
            <p style={{ margin: "6px 0 10px", fontSize: "0.85rem", lineHeight: 1.45 }}>{browserHelp}</p>
            <div style={{ display: "flex", gap: 8 }}>
              <button
                type="button"
                className="btn primary"
                onClick={() => {
                  setBrowserHelp(null);
                  setShowBrowserDesktop(true);
                }}
              >
                <Monitor size={16} /> Browser öffnen
              </button>
              <button type="button" className="btn" onClick={() => setBrowserHelp(null)}>
                Später
              </button>
            </div>
          </div>
        )}

        {pendingVerify && (
          <VerifyCard
            key={`${pendingVerify.kind}:${pendingVerify.prompt}`}
            botLabel={visual.label}
            request={pendingVerify}
            onSubmit={(text) => {
              setPendingVerify(null);
              const sid = activeSessionRef.current;
              if (sid && wsState === "connected") {
                setIsStreaming(true);
                void hermesWs
                  .call("prompt.submit", {
                    session_id: sid,
                    profile: profile.name,
                    submission_id: randomClientId("sub"),
                    text,
                    ...(activeModelOverride ? { model_override: activeModelOverride } : {}),
                  })
                  .catch(() => {
                    setIsStreaming(false);
                  });
              }
            }}
            onClose={() => setPendingVerify(null)}
          />
        )}
        {pendingVaultForm && (
          <VaultFormCard
            key={`${pendingVaultForm.kind}:${pendingVaultForm.prompt}:${pendingVaultForm.origin ?? ""}`}
            profileName={profile.name}
            botLabel={visual.label}
            allPublicProfileNames={allProfileNames}
            isPrivateBot={isPrivateBot}
            request={pendingVaultForm}
            onSaved={(safeLabel, kind) => {
              setPendingVaultForm(null);
              const kindName =
                kind === "payment"
                  ? "Zahlungskarte"
                  : kind === "address"
                    ? "Lieferadresse"
                    : "Shop-Login";
              appendSystemNotice(
                `Tresor · ${kindName} (${safeLabel}) verschlüsselt gespeichert – ${visual.label} macht weiter…`
              );
              const sid = activeSessionRef.current;
              if (sid && wsState === "connected") {
                const handoffText =
                  `Ich habe ${kindName} (${safeLabel}) soeben verschlüsselt im Hermes-Tresor gespeichert. ` +
                  `Bitte rufe \`browser_vault\` mit \`action="list"\` auf, fülle das Formular direkt per \`browser_vault(action="fill")\` aus und mache weiter.`;
                setIsStreaming(true);
                void hermesWs
                  .call("prompt.submit", {
                    session_id: sid,
                    profile: profile.name,
                    submission_id: randomClientId("sub"),
                    text: handoffText,
                    ...(activeModelOverride ? { model_override: activeModelOverride } : {}),
                  })
                  .catch(() => {
                    setIsStreaming(false);
                  });
              }
            }}
            onClose={() => setPendingVaultForm(null)}
          />
        )}

        {manualSecret.open && (
          <ManualSecretCard
            key={
              manualSecret.fields?.map((f) => f.keyName).join(",") ||
              manualSecret.initialKey ||
              "manual-secret"
            }
            profileName={profile.name}
            botLabel={visual.label}
            formTitle={manualSecret.formTitle}
            initialKey={manualSecret.initialKey}
            promptText={manualSecret.promptText}
            fields={manualSecret.fields}
            onSaved={(savedKeys, envPathHint) => {
              setManualSecret({ open: false, initialKey: "" });
              const envPath =
                envPathHint ||
                (profile.name === "default"
                  ? "~/.hermes/.env"
                  : `~/.hermes/profiles/${profile.name}/.env`);
              const keysSummary = savedKeys.join(", ");
              appendSystemNotice(
                savedKeys.length > 1
                  ? `Gesichertes Formular (${keysSummary}) in ${envPath} gespeichert – ${visual.label} wird informiert…`
                  : `Schlüssel „${keysSummary}“ sicher in ${envPath} gespeichert – ${visual.label} wird informiert…`
              );
              // Automatically notify the bot of the exact variable names & .env path (NEVER secret values!)
              const sid = activeSessionRef.current;
              if (sid && wsState === "connected") {
                const formattedKeys = savedKeys.map((k) => `\`${k}\``).join(", ");
                const handoffText =
                  savedKeys.length > 1
                    ? `Ich habe das gesicherte Formular soeben vollständig in deiner Profil-.env hinterlegt ` +
                      `(Schlüssel: ${formattedKeys}, Datei: \`${envPath}\`, auch als Umgebungsvariablen freigegeben). ` +
                      `Bitte lies die benötigten Werte direkt aus \`${envPath}\` bzw. der Umgebung aus und mache direkt weiter – gib sensible Werte dabei niemals im Chat aus.`
                    : `Ich habe den geheimen Wert für ${formattedKeys} soeben sicher in deiner Profil-.env hinterlegt ` +
                      `(Schlüssel: ${formattedKeys}, Datei: \`${envPath}\`, auch für \`$${savedKeys[0]}\` freigegeben). ` +
                      `Bitte lies ${formattedKeys} direkt aus \`${envPath}\` bzw. der Umgebungsvariable aus und mache direkt weiter – gib den Klartextwert dabei niemals im Chat aus.`;
                setIsStreaming(true);
                void hermesWs
                  .call("prompt.submit", {
                    session_id: sid,
                    profile: profile.name,
                    submission_id: randomClientId("sub"),
                    text: handoffText,
                    ...(activeModelOverride ? { model_override: activeModelOverride } : {}),
                  })
                  .catch(() => {
                    setIsStreaming(false);
                  });
              }
            }}
            onClose={() => setManualSecret({ open: false, initialKey: "" })}
          />
        )}

        {usageLimitError && (
          <UsageLimitCard
            limitError={usageLimitError}
            fallbackTarget={primaryFallback}
            switching={switchingFallback}
            onSwitchToFallback={() => void handleQuickSwitchToFallback()}
            onOpenModelPicker={() => setModelPickerState({ open: true, search: "", provider: "" })}
            onDismiss={() => setUsageLimitError(null)}
          />
        )}
        </div>
      </div>

      <div className="composer-wrap">
        {speakingMsgKey && (
          <div className="new-msg-scroll-wrap">
            <button
              type="button"
              className="new-msg-scroll-pill"
              onClick={stopSpeaking}
            >
              <Volume2 size={14} />
              <span>Vorlesen stoppen</span>
            </button>
          </div>
        )}
        {bookmarkedNotice && (
          <div className="new-msg-scroll-wrap">
            <div className="new-msg-scroll-pill">
              <Bookmark size={14} />
              <span>Nachricht gemerkt</span>
            </div>
          </div>
        )}
        {hasNewBelow && (
          <div className="new-msg-scroll-wrap">
            <button
              type="button"
              className="new-msg-scroll-pill"
              onClick={() => scrollToBottom(true)}
            >
              <ArrowDown size={14} />
              <span>Neue Nachricht</span>
            </button>
          </div>
        )}
        {handoverBusy && (
          <div className="long-chat-hint" role="status">
            <span className="long-chat-hint-text">{visual.label} fasst zusammen, dann startet der neue Chat…</span>
          </div>
        )}
        {activeSessionId &&
          !handoverBusy &&
          dismissedLongChatSid !== activeSessionId &&
          !isStreaming &&
          shouldShowLongChatHint({
            isPrivateBot,
            autoHandoverEnabled,
            contextPercent: usage.contextPercent,
            loadedMessages: messages.length,
            storedEntries: storedEntries?.sid === activeSessionId ? storedEntries.count : null,
          }) && (
            <div className="long-chat-hint" role="note">
              <span
                className="long-chat-hint-text"
                title="Antworten werden langsamer und teurer. Der neue Chat bekommt eine Zusammenfassung, der alte bleibt im Verlauf."
              >
                Langer Chat – wird langsamer
              </span>
              <button type="button" className="long-chat-hint-btn" onClick={() => void startNewChatWithHandover()}>
                Neu mit Übergabe
              </button>
              <button
                type="button"
                className="icon-btn ghost"
                aria-label="Hinweis ausblenden"
                onClick={() => setDismissedLongChatSid(activeSessionId)}
              >
                <X size={14} />
              </button>
            </div>
          )}
        <ChatLiveStatusBar
          botLabel={visual.label}
          isStreaming={isStreaming}
          activeTool={activeTool}
          liveStatus={liveStatus}
          toolSteps={toolSteps}
          canInterrupt={wsState === "connected"}
          onInterrupt={() => void handleInterrupt()}
        />
        {(() => {
          // Used up but the fallback keeps the chat running: a note, not an alarm.
          const usedUp = limitSummary.mode === "remaining" && limitSummary.remainingPercent === 0;
          const coveredByFallback = usedUp && hasAnthropicFallback;
          const severity = coveredByFallback && limitSummary.severity === "critical" ? "warn" : limitSummary.severity;
          return (
        <button
          type="button"
          className={`chat-limit-bar ${severity === "normal" ? "" : severity}`}
          onClick={() => {
            void refreshAccountUsage(activeSessionId);
            setShowLimitSheet(true);
          }}
        >
          <span className="chat-limit-left">
            <Gauge size={13} style={{ flexShrink: 0 }} />
            <span className="chat-limit-text">
              {coveredByFallback
                ? `${formatCompactWindowLabel(limitSummary.label)} 0% · Fallback`
                : limitSummary.mode === "remaining" && limitSummary.remainingPercent !== null
                ? `${formatCompactWindowLabel(limitSummary.label)} ${limitSummary.remainingPercent}%`
                : limitSummary.mode === "context" && limitSummary.usedPercent !== null
                  ? `Kontext ${limitSummary.usedPercent}%`
                  : `${currentActiveModel}`}
            </span>
            {limitSummary.barPercent !== null && !coveredByFallback && (
              <span className="chat-limit-meter" aria-hidden="true">
                <span
                  className={`chat-limit-meter-fill ${severity === "normal" ? "" : severity}`}
                  style={{ width: `${limitSummary.barPercent}%` }}
                />
              </span>
            )}
          </span>
          <span className="chat-limit-right">
            {usage.contextPercent !== null && limitSummary.mode !== "context" && (
              <span>Kontext {usage.contextPercent}%</span>
            )}
            {hasAnthropicFallback && !coveredByFallback && (
              <span className="chat-limit-fallback-dot" title="Anthropic-Fallback aktiv">
                <ShieldCheck size={11} />
                Fallback
              </span>
            )}
            <ChevronRight size={13} />
          </span>
        </button>
          );
        })()}

        {attachments.length > 0 && !input.trim() && (
          <div className="quick-prompts-bar" aria-label="Vorschläge für den Anhang">
            {attachmentSuggestions(attachments.some((a) => a.isImage)).map((sg) => (
              <button
                key={sg.label}
                type="button"
                className="quick-prompt-chip"
                onClick={() => {
                  setInput(sg.prompt);
                  requestAnimationFrame(() => {
                    if (textareaRef.current) {
                      textareaRef.current.focus();
                      autoResizeInput(textareaRef.current);
                    }
                  });
                }}
              >
                {sg.label}
              </button>
            ))}
          </div>
        )}

        {isDragOver && (
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            inset: 12,
            zIndex: 80,
            borderRadius: 20,
            border: "2px dashed var(--accent-send)",
            background: "rgba(9, 11, 16, 0.84)",
            backdropFilter: "blur(6px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            pointerEvents: "none",
            fontWeight: 700,
            fontSize: "1rem",
            color: "var(--text-primary)",
          }}
        >
          📎 Bild oder Datei hier ablegen
        </div>
      )}

      {wsState !== "connected" && (
        <div
          role="status"
          style={{
            alignSelf: "center",
            margin: "2px auto 6px",
            padding: "4px 12px",
            borderRadius: 999,
            fontSize: "0.75rem",
            fontWeight: 600,
            color: "var(--text-secondary)",
            background: "rgba(255, 255, 255, 0.06)",
            border: "1px solid rgba(255, 255, 255, 0.08)",
          }}
        >
          {wsState === "connecting" ? "Verbinde wieder…" : "Warte auf Verbindung…"}
        </div>
      )}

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

        {!isStreaming && (botQuickPrompts.length > 0 || !input.trim()) && (
          <div className="quick-prompts-bar" aria-label="Schnell-Aktionen">
            {botQuickPrompts.map((qp, idx) => (
              <button
                key={`${qp.label}-${idx}`}
                type="button"
                className="quick-prompt-chip"
                onClick={() => {
                  setInput(qp.prompt);
                  requestAnimationFrame(() => {
                    if (textareaRef.current) {
                      textareaRef.current.focus();
                      autoResizeInput(textareaRef.current);
                    }
                  });
                }}
              >
                {qp.label}
              </button>
            ))}
            <button
              type="button"
              className="quick-prompt-chip"
              aria-label="Schnell-Aktion hinzufügen"
              onClick={() => setShowQuickPromptEditor(true)}
            >
              <Plus size={12} /> {botQuickPrompts.length === 0 ? "Schnell-Aktion" : ""}
            </button>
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

        <div className="composer-box">
          <button
            type="button"
            className="composer-plus-btn"
            aria-label="Foto, Datei oder Browser senden"
            onClick={() => {
              setActionsMode("attach");
              setShowActionsSheet(true);
            }}
          >
            <Plus size={19} />
          </button>
          <textarea
            ref={textareaRef}
            className="composer-input"
            rows={1}
            enterKeyHint="enter"
            value={input}
            onFocus={() => scrollToBottomWithSettle(true)}
            onChange={(e) => {
              setInput(e.target.value);
              autoResizeInput(e.target);
            }}
            onKeyDown={(e) => {
              if (shouldSubmitComposerOnKeyDown(e)) {
                e.preventDefault();
                if (!uploadingAttachments) void handleSend();
              }
            }}
            onPaste={(e) => {
              const images = extractPastedImages(e.clipboardData);
              if (images.length > 0) {
                const plainText = e.clipboardData?.getData("text/plain") || "";
                if (!plainText.trim()) e.preventDefault();
                handleAddFiles(images, true);
              }
            }}
            placeholder={
              voiceActive === "recording"
                ? "Sprich… ↑ Sprachnachricht · 🎤 als Text"
                : voiceActive === "transcribing"
                  ? "Transkribiere…"
                  : uploadingAttachments
                    ? "Lade Anhang hoch…"
                    : `${visual.label} fragen`
            }
          />
          <button
            type="button"
            className={`composer-mic-btn${voiceActive === "recording" ? " recording" : ""}`}
            disabled={voiceActive === "transcribing"}
            aria-label={voiceActive === "recording" ? "Aufnahme als Text einfügen" : "Spracheingabe starten"}
            onClick={() => void handleToggleVoice()}
          >
            <Mic size={17} />
          </button>
          {voiceActive === "recording" ? (
            <button
              type="button"
              className="send-btn voice"
              aria-label="Als Sprachnachricht senden"
              disabled={wsState !== "connected"}
              onClick={handleSendVoiceMessage}
            >
              <ArrowUp size={18} strokeWidth={2.5} />
            </button>
          ) : isStreaming && !input.trim() && attachments.length === 0 ? (
            <button
              type="button"
              className="send-btn stop"
              aria-label="Antwort stoppen"
              onClick={() => void handleInterrupt()}
            >
              <Square size={14} fill="currentColor" />
            </button>
          ) : (
            <button
              type="button"
              className="send-btn"
              aria-label="Nachricht senden"
              disabled={
                uploadingAttachments ||
                (!input.trim() && attachments.length === 0) ||
                wsState !== "connected"
              }
              onClick={() => void handleSend()}
            >
              <ArrowUp size={18} strokeWidth={2.5} />
            </button>
          )}
        </div>
      </div>

      <PocketPageViewer
        page={openPocketPage}
        onClose={() => setOpenPocketPage(null)}
      />

      {showMediaGallery && (
        <Suspense fallback={null}>
          <BotMediaGallerySheet
            open={showMediaGallery}
            profileName={profile.name}
            botLabel={visual.label}
            onClose={() => setShowMediaGallery(false)}
          />
        </Suspense>
      )}

      {showBotRoutines && (
        <Suspense fallback={null}>
          <BotRoutinesSheet
            open={showBotRoutines}
            profileName={profile.name}
            botLabel={visual.label}
            onClose={() => setShowBotRoutines(false)}
          />
        </Suspense>
      )}

      <FloatingMessageMenu
        open={Boolean(contextMsg)}
        onClose={() => setContextMsg(null)}
        author={contextMsg?.author || ""}
        text={contextMsg?.text || ""}
        isOwn={contextMsg?.role === "user"}
        activeReactions={contextMsg ? sessionReactions[contextMsg.msgKey] || [] : []}
        onPickReaction={
          contextMsg
            ? (emoji, wasActive) => {
                handleToggleReaction(contextMsg.msgKey, emoji);
                if (!wasActive) {
                  triggerReactionBurst(contextMsg.msgKey, emoji);
                  if (contextMsg.role === "assistant") queueReactionNotice(emoji, contextMsg.text);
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
                  key: "edit",
                  icon: <Reply size={18} />,
                  label: contextMsg.role === "user" ? "Bearbeiten & erneut senden" : "Als Entwurf übernehmen",
                  onClick: () => {
                    setInput(cur => [cur, contextMsg.text].filter(Boolean).join("\n"));
                    setContextMsg(null);
                    requestAnimationFrame(() => textareaRef.current?.focus());
                  },
                },
                {
                  key: "branch",
                  icon: <MessageSquarePlus size={18} />,
                  label: "Neuer Chat mit Zitat",
                  onClick: async () => {
                    if (isStreaming || wsState !== "connected" || input.trim() || attachments.length) {
                      setContextMsg(null);
                      setChatError("Für einen Abzweig bitte online gehen, die Antwort abwarten und den Entwurf abschließen.");
                      return;
                    }
                    setContextMsg(null);
                    try {
                      const created = await hermesWs.call<{session_id:string}>("session.create", {
                        profile: profile.name, request_id: randomClientId("req"), source: "gui",
                        title: "Abzweig · " + new Date().toLocaleString("de-DE")
                      });
                      await loadSessionHistory(created.session_id, "Abzweig");
                      setInput("Ausgangsnachricht:\n> " + contextMsg.text.replace(/\n/g, "\n> ") + "\n\n");
                      void refreshSessionsList(false);
                    } catch { setChatError("Abzweig konnte nicht angelegt werden."); }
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
                {
                  key: "pin",
                  icon: <Pin size={18} />,
                  label: pinnedKeySet.has(contextMsg.msgKey) ? "Pin lösen" : "Anpinnen",
                  active: pinnedKeySet.has(contextMsg.msgKey),
                  onClick: () => {
                    handleTogglePinMessage(contextMsg.msgKey, contextMsg.text, contextMsg.author);
                    setContextMsg(null);
                  },
                },
                ...(isTtsSupported()
                  ? [
                      {
                        key: "speak",
                        icon: speakingMsgKey === contextMsg.msgKey ? <Square size={16} /> : <Volume2 size={18} />,
                        label: speakingMsgKey === contextMsg.msgKey ? "Stopp" : "Vorlesen",
                        active: speakingMsgKey === contextMsg.msgKey,
                        onClick: () => {
                          toggleSpeakText(contextMsg.msgKey, contextMsg.text, { bot: profile.name });
                          setContextMsg(null);
                        },
                      },
                    ]
                  : []),
                ...(!isPrivateBot
                  ? [
                      {
                        key: "bookmark",
                        icon: <Bookmark size={18} />,
                        label: "Merken",
                        onClick: () => {
                          const txt = contextMsg.text;
                          const auth = contextMsg.author;
                          setContextMsg(null);
                          void saveBookmark({
                            bot: profile.name,
                            author: auth,
                            text: txt,
                            sessionId: activeSessionRef.current || undefined,
                          })
                            .then(() => {
                              setBookmarkedNotice(true);
                              window.setTimeout(() => setBookmarkedNotice(false), 2000);
                            })
                            .catch(() => {});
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
                ...(!isPrivateBot && teammates.length > 0 && onForwardToBot
                  ? [
                      {
                        key: "forward",
                        icon: <Forward size={18} />,
                        label: "Weiterleiten",
                        onClick: () => {
                          const txt = contextMsg.text;
                          const auth = contextMsg.author;
                          setContextMsg(null);
                          setForwardText(`Weitergeleitet von ${auth}:\n\n${txt}`);
                        },
                      },
                    ]
                  : []),
              ]
            : []
        }
      />

      <Sheet open={showQuickPromptEditor} onClose={() => setShowQuickPromptEditor(false)}>
        <div className="sheet-header">
          <h2 className="sheet-title">Schnell-Aktionen · {visual.label}</h2>
          <button
            type="button"
            className="icon-btn ghost"
            aria-label="Schließen"
            onClick={() => setShowQuickPromptEditor(false)}
          >
            <X size={20} />
          </button>
        </div>

        {botQuickPrompts.length > 0 && (
          <div className="card-stack" style={{ marginBottom: 14 }}>
            {botQuickPrompts.map((qp, idx) => (
              <div
                key={`${qp.label}-${idx}`}
                className="card"
                style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px" }}
              >
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: "0.86rem" }}>{qp.label}</div>
                  <div
                    style={{
                      fontSize: "0.76rem",
                      color: "var(--text-muted)",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {qp.prompt}
                  </div>
                </div>
                <button
                  type="button"
                  className="icon-btn ghost"
                  aria-label={`${qp.label} entfernen`}
                  onClick={() => handleRemoveQuickPrompt(idx)}
                >
                  <Trash2 size={15} />
                </button>
              </div>
            ))}
          </div>
        )}

        <form onSubmit={handleSaveQuickPrompt}>
          <div className="field">
            <label htmlFor="qp-label">Button-Titel (kurz)</label>
            <input
              id="qp-label"
              className="input"
              value={newQuickLabel}
              onChange={(e) => setNewQuickLabel(e.target.value)}
              placeholder="z. B. Tages-Update, Einkaufsliste, Server-Check"
            />
          </div>
          <div className="field">
            <label htmlFor="qp-prompt">Nachricht an {visual.label}</label>
            <textarea
              id="qp-prompt"
              className="textarea"
              value={newQuickPrompt}
              onChange={(e) => setNewQuickPrompt(e.target.value)}
              placeholder="Welche Aufgabe soll beim Antippen eingefügt werden?"
            />
          </div>
          <button
            type="submit"
            className="btn primary full"
            disabled={!newQuickLabel.trim() || !newQuickPrompt.trim()}
          >
            Schnell-Aktion speichern
          </button>
        </form>
      </Sheet>

      <input
        ref={imagePickerRef}
        type="file"
        accept="image/*"
        multiple
        style={{ display: "none" }}
        onChange={(e) => {
          handleAddFiles(e.target.files, true);
          e.target.value = "";
        }}
      />
      <input
        ref={filePickerRef}
        type="file"
        multiple
        style={{ display: "none" }}
        onChange={(e) => {
          handleAddFiles(e.target.files, false);
          e.target.value = "";
        }}
      />

      {showBrowserDesktop && browserDesktop?.available && browserDesktop.path && (
        <Suspense fallback={null}>
          <BrowserDesktopView
          id={browserDesktop.id || ""}
          path={browserDesktop.path}
          botLabel={visual.label}
          deskLabel={browserDesktop.label}
          avatar={<BotAvatar visual={visual} imageUrl={avatarUrl} size="sm" />}
          onClose={() => setShowBrowserDesktop(false)}
          initiallyRecording={browserDesktop.recording === true}
          onDone={() => {
            setShowBrowserDesktop(false);
            void handleSend(
              "Ich bin im Browser fertig (Anmeldung oder Schritt erledigt). Schau dir den aktuellen Stand im Browser an und mach genau dort weiter, wo du aufgehört hast."
            );
          }}
          onTeach={(name, steps) => {
            setShowBrowserDesktop(false);
            // Keep the taught task as a one-tap quick action for this bot.
            const label = `▶ ${name.trim().slice(0, 22)}`;
            if (!botQuickPrompts.some((q) => q.label === label)) {
              const nextList = [
                ...botQuickPrompts,
                { label, prompt: `Führe den gelernten Ablauf „${name.trim()}“ jetzt aus.` },
              ].slice(-8);
              const nextMap = { ...allQuickPrompts, [profile.name]: nextList };
              setAllQuickPrompts(nextMap);
              void updateServerUiPreferences({ quickPrompts: nextMap }).catch(() => null);
            }
            void handleSend(
              `Ich habe dir im Browser eine Aufgabe vorgemacht: „${name}“.

Aufgezeichnete Schritte (Passwörter, Codes und Zahlungsdaten wurden bewusst NICHT aufgezeichnet):
${steps}

Bitte lege daraus einen wiederverwendbaren Skill an: kurze Schritt-für-Schritt-Anleitung, Seitenelemente nur als Hinweis (bei geänderter Seite neu orientieren), geheime Eingaben immer über browser_vault oder Rückfrage. Teste den Ablauf einmal, wenn er harmlos ist, und sag mir danach, wie ich ihn auslösen kann.`
            );
          }}
        />
        </Suspense>
      )}

      <Sheet open={showActionsSheet} onClose={() => setShowActionsSheet(false)}>
        <div className="sheet-header">
          <h2 className="sheet-title">{actionsMode === "attach" ? "Senden" : visual.label}</h2>
          <button
            type="button"
            className="icon-btn ghost"
            aria-label="Schließen"
            onClick={() => setShowActionsSheet(false)}
          >
            <X size={20} />
          </button>
        </div>

        {(() => {
          const sendTiles: Tile[] = [
            { key: "photo", icon: <ImageIcon size={20} />, label: "Foto", run: () => imagePickerRef.current?.click() },
            { key: "file", icon: <Paperclip size={20} />, label: "Datei / PDF", run: () => filePickerRef.current?.click() },
            ...(browserDesktop?.available && browserDesktop.path
              ? [
                  {
                    key: "browser",
                    icon: <Monitor size={20} />,
                    label: "Browser live",
                    sub:
                      browserDesktop.online === false
                        ? "nicht erreichbar"
                        : typeof browserDesktop.tabs === "number"
                          ? `${browserDesktop.tabs} Tab${browserDesktop.tabs === 1 ? "" : "s"}`
                          : browserDesktop.label || undefined,
                    run: () => setShowBrowserDesktop(true),
                  },
                ]
              : []),
            {
              key: "secret",
              icon: <KeyRound size={20} />,
              label: "Geheimnis",
              sub: "sicher",
              run: () => {
                setManualSecret({ open: true, initialKey: "" });
                scrollToBottomWithSettle(true);
              },
            },
          ];
          const chatTiles: Tile[] = [
            { key: "reload", icon: <RefreshCw size={20} />, label: "Verlauf neu laden", run: () => { window.dispatchEvent(new Event("hp:chat-sync-force")); } },
            { key: "new", icon: <MessageSquarePlus size={20} />, label: "Neuer Chat", run: () => void startNewChat() },
            ...(activeSessionId && messages.length > 4
              ? [{ key: "handover", icon: <ClipboardList size={20} />, label: "Neu mit Übergabe", run: () => void startNewChatWithHandover() }]
              : []),
            {
              key: "search",
              icon: <Search size={20} />,
              label: "Suchen",
              run: () => {
                setInChatSearchOpen(true);
                requestAnimationFrame(() => searchInputRef.current?.focus());
              },
            },
            {
              key: "history",
              icon: <History size={20} />,
              label: "Verlauf",
              sub: sessions.length > 1 ? `${sessions.length} Chats` : undefined,
              run: () => {
                void refreshSessionsList(false);
                setShowSessionsSheet(true);
              },
            },
            { key: "media", icon: <ImageIcon size={20} />, label: "Medien", run: () => setShowMediaGallery(true) },
          ];
          const botTiles: Tile[] = [
            {
              key: "model",
              icon: <Cpu size={20} />,
              label: "Modell",
              sub: String(currentActiveModel),
              run: () => setModelPickerState({ open: true, search: "", provider: "" }),
            },
            {
              key: "limit",
              icon: <Gauge size={20} />,
              label: "Limit",
              run: () => {
                void refreshAccountUsage(activeSessionId);
                setShowLimitSheet(true);
              },
            },
            { key: "routines", icon: <CalendarClock size={20} />, label: "Routinen", run: () => setShowBotRoutines(true) },
            ...(onOpenConnectors
              ? [{ key: "connectors", icon: <Plug size={20} />, label: "Verbindungen", run: () => onOpenConnectors() }]
              : []),
            { key: "settings", icon: <Settings2 size={20} />, label: "Bot-Einstellungen", run: () => onOpenBotSettings() },
          ];
          return showActionsSheet ? (
            <ChatActions mode={actionsMode} send={sendTiles} chat={chatTiles} bot={botTiles}
              teammates={teammates} close={()=>setShowActionsSheet(false)}
              onMention={(label)=>{
                setInput(prev=>prev.trim() ? `${prev.trim()} ${label} ` : `Frag ${label}: `);
                requestAnimationFrame(()=>textareaRef.current?.focus());
              }}/>
          ) : null;
        })()}
      </Sheet>

      <Sheet open={showSessionsSheet} onClose={() => setShowSessionsSheet(false)}>
        <div className="sheet-header">
          <h2 className="sheet-title">Chats mit {visual.label}</h2>
          <button
            type="button"
            className="icon-btn ghost"
            aria-label="Schließen"
            onClick={() => setShowSessionsSheet(false)}
          >
            <X size={20} />
          </button>
        </div>

        <button
          type="button"
          className="btn primary full"
          style={{ marginBottom: 12 }}
          onClick={() => void startNewChat()}
        >
          <MessageSquarePlus size={17} /> Neuen Chat starten
        </button>

        {showSessionsSheet && (
          <ChatHistory
            key={archiveScope || profile.name}
            scope={archiveScope}
            sessions={sessions}
            canonicalTitle={canonicalTitle}
            activeId={activeSessionId}
            onOpen={s => {
              setShowSessionsSheet(false);
              void loadSessionHistory(s.id, s.title);
            }}
            onDelete={setSessionToDelete}
          />
        )}
      </Sheet>

      {showLimitSheet && (
        <Suspense fallback={null}>
          <LimitSheet
            open={showLimitSheet}
            botLabel={visual.label}
            usage={usage}
            activeProvider={currentActiveProvider}
            activeModel={currentActiveModel}
            fallbacks={fallbacks}
            loading={loadingAccountUsage}
            onRefresh={() => void refreshAccountUsage(activeSessionId)}
            onOpenModelPicker={() => setModelPickerState({ open: true, search: "", provider: "" })}
            onClose={() => setShowLimitSheet(false)}
          />
        </Suspense>
      )}

      {modelPickerState.open && (
        <Suspense fallback={null}>
          <ModelPickerSheet
            open={modelPickerState.open}
            profileName={profile.name}
            botLabel={visual.label}
            profileDescription={profile.description}
            allProfileNames={allProfileNames}
            allProfiles={allProfiles}
            currentProvider={activeModelOverride?.provider || profile.provider}
            currentModel={activeModelOverride?.model || profile.model}
            initialSearch={modelPickerState.search}
            initialProvider={modelPickerState.provider}
            onSwitched={(prov, mod) => {
              setActiveModelOverride({ provider: prov, model: mod });
              appendSystemNotice(`Modell gewechselt: ${prov} / ${mod}`);
              void onRefreshProfiles();
            }}
            onFallbackChanged={(nextFallbacks) => {
              setFallbacks(nextFallbacks);
            }}
            onClose={() => setModelPickerState((s) => ({ ...s, open: false }))}
          />
        </Suspense>
      )}

      <Sheet open={Boolean(forwardText)} onClose={() => setForwardText(null)}>
        <div className="sheet-header">
          <h2 className="sheet-title">An Bot weiterleiten</h2>
          <button
            type="button"
            className="icon-btn ghost"
            aria-label="Schließen"
            onClick={() => setForwardText(null)}
          >
            <X size={20} />
          </button>
        </div>
        <p style={{ margin: "0 0 12px", fontSize: "0.82rem", color: "var(--text-secondary)" }}>
          Wähle einen Bot – die Nachricht wird in dessen Eingabefeld übernommen, damit du vor dem
          Senden noch etwas ergänzen kannst.
        </p>
        <div className="card-stack">
          {teammates.map((tm) => (
            <button
              key={tm.name}
              type="button"
              className="btn full"
              style={{ justifyContent: "space-between" }}
              onClick={() => {
                if (forwardText && onForwardToBot) {
                  onForwardToBot(tm.name, forwardText);
                }
                setForwardText(null);
              }}
            >
              <span>{tm.label}</span>
              <Forward size={15} style={{ color: "var(--accent-send)" }} />
            </button>
          ))}
        </div>
      </Sheet>

      <ConfirmSheet
        open={Boolean(sessionToDelete)}
        title="Chat wirklich löschen?"
        description={`Die Unterhaltung „${sessionToDelete?.title || sessionToDelete?.id || ""}“ wird dauerhaft aus Hermes entfernt.`}
        confirmLabel="Löschen"
        danger
        busy={deletingSession}
        onCancel={() => setSessionToDelete(null)}
        onConfirm={() => void handleConfirmDeleteSession()}
      />

      {showAvatarLightbox &&
        createPortal(
          <div
            className="avatar-lightbox-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label={`Profilbild von ${visual.label}`}
            onClick={() => setShowAvatarLightbox(false)}
          >
            <div
              className="avatar-lightbox-content"
              onClick={(e) => e.stopPropagation()}
            >
              {avatarUrl ? (
                <img
                  src={avatarUrl}
                  alt={visual.label}
                  className="avatar-lightbox-photo"
                />
              ) : (
                <div
                  className="avatar-lightbox-photo"
                  style={{
                    background: visual.gradient,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontSize: "4rem",
                    fontWeight: 800,
                    color: "#090b10",
                  }}
                >
                  {visual.initials}
                </div>
              )}

              <div>
                <div style={{ fontSize: "1.2rem", fontWeight: 700, display: "inline-flex", alignItems: "center", gap: 6 }}>
                  {isPrivateBot && <Lock size={15} style={{ color: "var(--status-ok)" }} />}
                  <span>{visual.label}</span>
                </div>
                {profile.description && (
                  <p style={{ margin: "6px 0 0", fontSize: "0.85rem", color: "var(--text-secondary)", lineHeight: 1.45 }}>
                    {profile.description}
                  </p>
                )}
              </div>

              <div style={{ display: "flex", gap: 10 }}>
                <button
                  type="button"
                  className="btn sm"
                  onClick={() => {
                    setShowAvatarLightbox(false);
                    onOpenBotSettings();
                  }}
                >
                  <Settings2 size={14} /> Bot bearbeiten
                </button>
                <button
                  type="button"
                  className="btn sm primary"
                  onClick={() => setShowAvatarLightbox(false)}
                >
                  Schließen
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};

