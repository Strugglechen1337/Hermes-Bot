import { accountKey } from "../shared/board";
import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Bell,
  BellOff,
  Bookmark,
  CalendarClock,
  Check,
  ChevronLeft,
  Copy,
  Cpu,
  CreditCard,
  FileText,
  BarChart3,
  FolderOpen,
  LayoutGrid,
  ListChecks,
  Package,
  Lock,
  LogOut,
  Plug,
  Plus,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  User,
  Users,
  Volume2,
  WifiOff,
  X,
} from "lucide-react";
import type {
  HermesAuthUser,
  HermesChatMessage,
  HermesProfile,
  HermesRoom,
  HermesSessionSummary,
  HermesStatusResponse,
} from "../shared/types";
import { BotAvatar } from "./components/BotAvatar";
import { BotsView } from "./components/BotsView";
import { LoginView } from "./components/LoginView";
import { Sheet } from "./components/Sheet";

const AiProvidersSheet = lazy(() =>
  import("./components/AiProvidersSheet").then((m) => ({ default: m.AiProvidersSheet }))
);
const ConnectorsView = lazy(() =>
  import("./components/ConnectorsView").then((m) => ({ default: m.ConnectorsView }))
);
const FeedView = lazy(() =>
  import("./components/FeedView").then((m) => ({ default: m.FeedView }))
);
const CredentialVaultSheet = lazy(() =>
  import("./components/CredentialVaultSheet").then((m) => ({ default: m.CredentialVaultSheet }))
);
const GroupsView = lazy(() =>
  import("./components/GroupsView").then((m) => ({ default: m.GroupsView }))
);
const BookmarksSheet = lazy(() =>
  import("./components/BookmarksSheet").then((m) => ({ default: m.BookmarksSheet }))
);
const ChatThemesSheet = lazy(() =>
  import("./components/ChatThemesSheet").then((m) => ({ default: m.ChatThemesSheet }))
);
const UsageSheet = lazy(() =>
  import("./components/UsageSheet").then((m) => ({ default: m.UsageSheet }))
);
const PackagesSheet = lazy(() =>
  import("./components/PackagesSheet").then((m) => ({ default: m.PackagesSheet }))
);
const WorkBoard = lazy(() => import("./components/WorkBoard").then(m=>({default:m.WorkBoard})));
const TodayOptions = lazy(() => import("./components/TodayOptions").then(m=>({default:m.TodayOptions})));
const AlertOptions = lazy(() => import("./components/TodayOptions").then(m=>({default:m.AlertOptions})));
const SharedFilesSheet = lazy(() =>
  import("./components/SharedFilesSheet").then((m) => ({ default: m.SharedFilesSheet }))
);
const PagesArchiveSheet = lazy(() =>
  import("./components/PagesArchiveSheet").then((m) => ({ default: m.PagesArchiveSheet }))
);
const PrivateVaultSheet = lazy(() =>
  import("./components/PrivateVaultSheet").then((m) => ({ default: m.PrivateVaultSheet }))
);
const RoutinesView = lazy(() =>
  import("./components/RoutinesView").then((m) => ({ default: m.RoutinesView }))
);
import {
  loadApprovalRules,
  loadAutoApproveSafe,
  saveApprovalRules,
  saveAutoApproveSafe,
  type ApprovalRule,
} from "./lib/approvalPolicy";
import { fetchBotAvatar, loadCachedAvatars, saveCachedAvatars } from "./lib/avatarStore";
import { clearChatCache } from "./lib/chatCache";
import { clearAllDrafts } from "./lib/draftStore";
import { getBotVisual } from "./lib/botTheme";
import { toTimestampMs } from "./lib/format";
import {
  fetchAppUpdateStatus,
  fetchCurrentUser,
  fetchProfiles,
  fetchServerUiPreferences,
  type ServerUiPreferences,
  fetchChatTail,
  looksLikeGroupRoomMessages,
  fetchSessions,
  fetchBotChatSummary,
  fetchBotChatSummaries,
  fetchFeed,
  fetchShortcutConfig,
  fetchStatus,
  logout,
  rotateShortcutTokenApi,
  updateProfilePrivacy,
  updateServerUiPreferences,
  type AppUpdateStatus,
} from "./lib/hermesApi";
import { hermesWs, type WsConnectionState } from "./lib/hermesWs";
import { getPocketUiMeta } from "./lib/botPinStore";
import { startFreshSessionsForAll } from "./lib/freshSessions";
import { fetchSelfCheck, type SelfCheckItem } from "./lib/hermesApi";
import { SettingsSection } from "./components/SettingsSection";
import { BotsLogoIcon } from "./components/BotsLogoIcon";
import { UiGroup, UiRow, UiRowExtra } from "./components/UiList";
import { CHAT_BG_ID } from "./components/ChatBackground";
import { useGroupAvatars } from "./lib/groupAvatars";
import { runBackupNow, type BackupStatusDto } from "./lib/hermesApi";
import {
  decideApproval,
  fetchApprovalHistory,
  fetchApprovals,
  fetchAutoHandoverStatus,
  fetchModelOptions,
  setAutoHandoverEnabled,
  updateProfileModel,
  type ApprovalDto,
  type AutoHandoverStatusDto,
} from "./lib/hermesApi";
import {
  buildSmartOptimizationDiff,
  detectBotModelUpgrades,
  loadSmartModelStrategy,
  saveSmartModelStrategy,
  SMART_MODEL_STRATEGIES,
  type BotModelUpgrade,
  type SmartModelStrategy,
} from "./lib/smartModelRouting";
import { approvalReplyText, pendingApprovals } from "./lib/approvals";
import { ApprovalCard } from "./components/ApprovalCard";
import { clearPrefetchedChats } from "./lib/chatPrefetch";
import { stopSpeaking } from "./lib/tts";
import { installSoundUnlock, loadSoundPrefs, playReceiveSound, saveSoundPrefs, type SoundPrefs } from "./lib/sounds";
import {
  getStoredVaultPinHash,
  hasVaultPin,
  hydrateVaultPinHash,
  isProfilePrivate,
  loadLocalPrivateProfiles,
  PRIVATE_CHAT_TITLE,
  saveLocalPrivateProfiles,
} from "./lib/privateVault";
import { BOT_CHAT_TITLE } from "./lib/botCollaboration";
import {
  clearBotNotifications,
  clearGroupNotifications,
  disablePushNotifications,
  enablePushNotifications,
  fetchPushPreferences,
  fetchPushStatus,
  sendTestPushNotification,
  startPushPresenceHeartbeat,
  syncPushSubscription,
  updatePushPreferences,
  type PushPreferences,
  type PushStatusInfo,
} from "./lib/pushClient";
import {
  buildReadCursorFromSession,
  detectGroupUnread,
  detectUnreadAssistantMessages,
  extractSessionMetrics,
  formatBadgeCount,
  formatUnreadPreview,
  hasSessionNewActivity,
  isContextCompactionMessage,
  isSilentBotAck,
  loadBotReadCursors,
  loadGroupReadCursors,
  pickSessionForUnreadCheck,
  saveBotReadCursors,
  saveGroupReadCursors,
  type BotReadCursor,
  type BotUnreadInfo,
  type GroupReadCursor,
  type GroupUnreadInfo,
} from "./lib/unreadStore";
import { useVisualViewport } from "./lib/useVisualViewport";

import { Sun as TodayIcon } from "lucide-react";
import {configureBoard,watchBoard} from "./lib/boardSync";
import {finishTask} from "./lib/taskBoard";
import {setBrowserOpenFor} from "./lib/browserOpenRequest";
import {loadBotDraft, saveBotDraft} from "./lib/draftStore";
import {quiet, readPref} from "./lib/localOptions";
const Today = lazy(() => import("./components/Today").then(m=>({default:m.Today})));

type TabKey = "today" | "bots" | "feed" | "groups" | "routines" | "connectors";

const TAB_TITLES: Record<TabKey, string> = {
  today: "Heute",
  bots: "Bots",
  feed: "Feed",
  groups: "Gruppen",
  routines: "Routinen",
  connectors: "Connectoren",
};

export const App: React.FC = () => {
  useVisualViewport();

  const [booting, setBooting] = useState(true);
  const [status, setStatus] = useState<HermesStatusResponse | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [user, setUser] = useState<HermesAuthUser | null>(null);
  useEffect(() => { configureBoard(user); }, [user]);
  useEffect(watchBoard, []);
  const [wsState, setWsState] = useState<WsConnectionState>("disconnected");

  const [tab, setTab] = useState<TabKey>(()=>readPref("landing")==="bots"?"bots":"today");
  const [feedUnreadCount, setFeedUnreadCount] = useState(0);
  const [requestedBotName, setSelectedBotName] = useState<string | null>(null);
  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(null);
  const [createBotTrigger, setCreateBotTrigger] = useState(0);
  const [createPrivateMode, setCreatePrivateMode] = useState(false);

  // Hidden & isolated Private Bot Vault state
  const [localPrivateProfiles, setLocalPrivateProfiles] = useState<string[]>(() =>
    loadLocalPrivateProfiles()
  );
  const [showVaultSheet, setShowVaultSheet] = useState(false);
  const [vaultUnlocked, setVaultUnlocked] = useState(false);

  /** Server preferences (with the vault PIN) have arrived. Until then nobody knows whether a PIN is set. */
  const [prefsReady, setPrefsReady] = useState(false);

  const [profiles, setProfiles] = useState<HermesProfile[]>([]);
  const privateProfiles = useMemo(
    () => profiles.filter((p) => isProfilePrivate(p, localPrivateProfiles)),
    [profiles, localPrivateProfiles]
  );
  const publicProfiles = useMemo(
    () => profiles.filter((p) => !isProfilePrivate(p, localPrivateProfiles)),
    [profiles, localPrivateProfiles]
  );
  const privateProfileNames = useMemo(
    () => privateProfiles.map((p) => p.name),
    [privateProfiles]
  );
  // One gate for every way into a private chat (link, push, bookmark, search, task): without the PIN the bot
  // counts as not opened, and the vault asks for it.
  const lockedBotName =
    requestedBotName && !vaultUnlocked && privateProfileNames.includes(requestedBotName) && (!prefsReady || hasVaultPin())
      ? requestedBotName
      : null;
  const selectedBotName = lockedBotName ? null : requestedBotName;
  const [avatars, setAvatars] = useState<Record<string, string>>(() => loadCachedAvatars());
  const [hiddenProfiles, setHiddenProfiles] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem("hermes-pocket.hiddenProfiles");
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
    } catch {
      return [];
    }
  });
  const [profilesLoading, setProfilesLoading] = useState(false);
  const [profilesError, setProfilesError] = useState<string | null>(null);

  const [showAccountSheet, setShowAccountSheet] = useState(false);
  const [showHubMenu, setShowHubMenu] = useState(false);
  const [showCredentialVault, setShowCredentialVault] = useState(false);
  const [showPagesArchive, setShowPagesArchive] = useState(false);
  const [showBookmarks, setShowBookmarks] = useState(false);
  const [showSharedFiles, setShowSharedFiles] = useState(false);
  const [searchTransfer, setSearchTransfer] = useState("");
  const [showTasks, setShowTasks] = useState(false);
  const [boardSearch, setBoardSearch] = useState("");
  const [routineSearch, setRoutineSearch] = useState("");
  useEffect(() => {
    if (tab !== "routines") setRoutineSearch("");
    if (tab !== "bots") setSearchTransfer("");
  }, [tab]);
  useEffect(() => { if (!showTasks) setBoardSearch(""); }, [showTasks]);
  const [showPackages, setShowPackages] = useState(false);
  const [showUsage, setShowUsage] = useState(false);
  const [showBgGen, setShowBgGen] = useState(false);
  const chatBgIds = useMemo(() => (user ? [CHAT_BG_ID] : []), [user]);
  const chatBgVersion = useGroupAvatars(chatBgIds)[CHAT_BG_ID];
  const [hidePushPreview, setHidePushPreview] = useState(false);
  const [backupInfo, setBackupInfo] = useState<BackupStatusDto | null>(null);
  const [backupBusy, setBackupBusy] = useState(false);
  const [showAiProviders, setShowAiProviders] = useState(false);
  const [shortcutConfig, setShortcutConfig] = useState<{ token: string; endpoint: string } | null>(null);
  const [shortcutCopied, setShortcutCopied] = useState(false);
  const [updateStatus, setUpdateStatus] = useState<AppUpdateStatus | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [draftPrefill, setDraftPrefill] = useState<{
    botName: string;
    text: string;
    id: number;
    taskId?:string;
    /** Send right away once the chat is ready (an approval answer), instead of only filling the field. */
    autoSend?: boolean;
  } | null>(null);
  const [approvals, setApprovals] = useState<ApprovalDto[]>([]);
  const [approvalBusy, setApprovalBusy] = useState(false);
  const [approvalError, setApprovalError] = useState<string | null>(null);
  const [pushTargetSession, setPushTargetSession] = useState<{
    botName: string;
    sessionId: string | null;
    title?: string | null;
    nonce: number;
  } | null>(null);
  const [isWideLayout, setIsWideLayout] = useState<boolean>(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(min-width: 740px), (horizontal-viewport-segments: 2)").matches
      : false
  );

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(min-width: 740px), (horizontal-viewport-segments: 2)");
    const syncWide = () => setIsWideLayout(mq.matches || window.innerWidth >= 740);
    const onChange = (ev: MediaQueryListEvent) => setIsWideLayout(ev.matches || window.innerWidth >= 740);
    syncWide();
    mq.addEventListener("change", onChange);
    window.addEventListener("resize", syncWide);
    window.addEventListener("orientationchange", syncWide);
    document.addEventListener("visibilitychange", syncWide);
    window.addEventListener("pageshow", syncWide);
    return () => {
      mq.removeEventListener("change", onChange);
      window.removeEventListener("resize", syncWide);
      window.removeEventListener("orientationchange", syncWide);
      document.removeEventListener("visibilitychange", syncWide);
      window.removeEventListener("pageshow", syncWide);
    };
  }, []);
  const [loggingOut, setLoggingOut] = useState(false);
  const [pushStatus, setPushStatus] = useState<PushStatusInfo | null>(null);
  const [pushPreferences, setPushPreferences] = useState<PushPreferences>({
    globalEnabled: true,
    disabledBots: [],
  });
  const [pushBusy, setPushBusy] = useState(false);
  const [pushFeedback, setPushFeedback] = useState<string | null>(null);
  const [soundPrefs, setSoundPrefs] = useState<SoundPrefs>(() => loadSoundPrefs());
  useEffect(() => {
    installSoundUnlock();
  }, []);
  useEffect(() => {
    const openAi = () => setShowAiProviders(true);
    const openAccount = () => setShowAccountSheet(true);
    window.addEventListener("hp:open-ai", openAi);
    window.addEventListener("hp:open-account", openAccount);
    return () => {
      window.removeEventListener("hp:open-ai", openAi);
      window.removeEventListener("hp:open-account", openAccount);
    };
  }, []);
  const [checkBusy, setCheckBusy] = useState(false);
  const [checkResult, setCheckResult] = useState<SelfCheckItem[] | null>(null);
  const [freshBusy, setFreshBusy] = useState(false);
  const [freshFeedback, setFreshFeedback] = useState<string | null>(null);
  const [autoApproveSafe, setAutoApproveSafe] = useState<boolean>(() => loadAutoApproveSafe());
  const [approvalRules, setApprovalRules] = useState<ApprovalRule[]>(() => loadApprovalRules());
  const [ruleText, setRuleText] = useState("");
  const [ruleAction, setRuleAction] = useState<ApprovalRule["action"]>("allow");
  const [ruleProfile, setRuleProfile] = useState("");
  const [approvalHistory, setApprovalHistory] = useState<ApprovalDto[]>([]);
  const [autoHandoverStatus, setAutoHandoverStatus] = useState<AutoHandoverStatusDto | null>(null);
  const [autoUpgradeModels, setAutoUpgradeModels] = useState<boolean>(() => {
    try {
      return localStorage.getItem("hp.autoUpgradeModels") === "1";
    } catch {
      return false;
    }
  });
  const [cachedModelProviders, setCachedModelProviders] = useState<import("../shared/types").HermesModelOptionProvider[]>([]);
  const [smartModelStrategy, setSmartModelStrategy] = useState<SmartModelStrategy>(() => loadSmartModelStrategy());
  const [applyingModelUpgrades, setApplyingModelUpgrades] = useState(false);
  const [modelUpgradeNote, setModelUpgradeNote] = useState<string | null>(null);
  const modelCheckRanRef = useRef(false);
  const updateApprovalRules = (next: ApprovalRule[]) => {
    setApprovalRules(next);
    saveApprovalRules(next);
    void updateServerUiPreferences({ approvalRules: next }).catch(() => null);
  };

  // Live unread / new-bot-message tracking across all bots and groups
  const [recentByProfile, setRecentByProfile] = useState<Record<string, HermesSessionSummary>>({});
  const [unreadByBot, setUnreadByBot] = useState<Record<string, BotUnreadInfo>>({});
  const [unreadByGroup, setUnreadByGroup] = useState<Record<string, GroupUnreadInfo>>({});
  const [newMsgToast, setNewMsgToast] = useState<{
    id: number;
    botName: string;
    botLabel: string;
    preview: string;
  } | null>(null);

  const botReadCursorsRef = useRef<Record<string, BotReadCursor>>(loadBotReadCursors());
  const groupReadCursorsRef = useRef<Record<string, GroupReadCursor>>(loadGroupReadCursors());
  const sessionToProfileRef = useRef<Map<string, string>>(new Map());
  // bot-list poll: round counter, last session list per bot, and the main-chat state last checked for unread
  const pollRoundRef = useRef(0);
  const sessionListCacheRef = useRef<Map<string, HermesSessionSummary[]>>(new Map());
  const checkedStateRef = useRef<Map<string, string>>(new Map());
  const pollInitializedRef = useRef(false);
  const pollInFlightRef = useRef(false);
  const toastTimerRef = useRef<number | null>(null);

  const tabRef = useRef<TabKey>(tab);
  const selectedBotNameRef = useRef<string | null>(selectedBotName);
  const pollBotSessionsRef = useRef<((allowToast: boolean) => Promise<void>) | null>(null);
  const syncGroupUnreadsRef = useRef<(() => Promise<void>) | null>(null);
  const selectedRoomIdRef = useRef<string | null>(selectedRoomId);
  const profilesRef = useRef<HermesProfile[]>(profiles);
  const hiddenProfilesRef = useRef<string[]>(hiddenProfiles);
  const recentByProfileRef = useRef<Record<string, HermesSessionSummary>>(recentByProfile);
  const unreadByBotRef = useRef<Record<string, BotUnreadInfo>>(unreadByBot);

  tabRef.current = tab;
  selectedBotNameRef.current = selectedBotName;
  selectedRoomIdRef.current = selectedRoomId;
  profilesRef.current = profiles;
  hiddenProfilesRef.current = hiddenProfiles;
  recentByProfileRef.current = recentByProfile;
  unreadByBotRef.current = unreadByBot;

  const closeAllOverlays = useCallback(() => {
    setShowAccountSheet(false);
    setShowHubMenu(false);
    setShowCredentialVault(false);
    setShowPagesArchive(false);
    setShowBookmarks(false);
    setShowSharedFiles(false);
    setShowTasks(false);
    setShowPackages(false);
    setShowUsage(false);
    setShowBgGen(false);
    setShowAiProviders(false);
    setShowVaultSheet(false);
  }, []);

  // A locked private bot was asked for: open the vault. Closing it without the PIN drops the request.
  useEffect(() => {
    if (lockedBotName && hasVaultPin()) setShowVaultSheet(true);
  }, [lockedBotName, prefsReady]);
  const vaultWasOpenRef = useRef(false);
  useEffect(() => {
    const closed = vaultWasOpenRef.current && !showVaultSheet;
    vaultWasOpenRef.current = showVaultSheet;
    if (!closed || !lockedBotName) return;
    setSelectedBotName(null);
    setPushTargetSession(null);
    setDraftPrefill(null);
  }, [lockedBotName, showVaultSheet]);

  // Desktop keyboard shortcuts: Ctrl/Cmd+K opens the command palette; Esc closes open overlays/menus
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        closeAllOverlays();
        setTab("today");
        const focus = () => document.getElementById("today-search")?.focus();
        window.setTimeout(focus,80);
        window.setTimeout(focus,350);
        return;
      }
      if (event.key === "Escape") {
        const hasOverlay =
          showHubMenu ||
          showAccountSheet ||
          showCredentialVault ||
          showPagesArchive ||
          showBookmarks ||
          showSharedFiles ||
          showTasks ||
          showPackages ||
          showUsage ||
          showBgGen ||
          showAiProviders ||
          showVaultSheet;
        if (hasOverlay) {
          event.preventDefault();
          closeAllOverlays();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    closeAllOverlays,
    showAccountSheet,
    showAiProviders,
    showBgGen,
    showBookmarks,
    showCredentialVault,
    showHubMenu,
    showPackages,
    showPagesArchive,
    showSharedFiles,
    showTasks,
    showUsage,
    showVaultSheet,
  ]);

  const dismissNewMsgToast = useCallback(() => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setNewMsgToast(null);
  }, []);

  const batch = useRef({timer:0,count:0});
  useEffect(()=>()=>window.clearTimeout(batch.current.timer),[]);
  const showNewMsgToast = useCallback(
    (botName: string, preview: string) => {
      const prof = profilesRef.current.find((p) => p.name === botName);
      if (!prof) return;
      if (isProfilePrivate(prof, loadLocalPrivateProfiles())) return;
      if (hiddenProfilesRef.current.includes(botName)) return;
      const mode = readPref("alerts");
      if (quiet(mode,new Date().getHours())) return;
      if (mode==="bundle") {
        batch.current.count++;
        if (!batch.current.timer) batch.current.timer=window.setTimeout(()=>{
          const count=batch.current.count;
          batch.current={timer:0,count:0};
          if(readPref("alerts")!=="bundle")return;
          dismissNewMsgToast();
          setNewMsgToast({id:Date.now(),botName:"",botLabel:"Posteingang",preview:count===1?"Eine neue Nachricht":count+" neue Nachrichten"});
          toastTimerRef.current=window.setTimeout(dismissNewMsgToast,6000);
        },60000);
        return;
      }
      const label = getBotVisual(prof).label;
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      playReceiveSound();
      setNewMsgToast({
        id: Date.now(),
        botName,
        botLabel: label,
        preview: formatUnreadPreview(preview, 96),
      });
      toastTimerRef.current = window.setTimeout(() => {
        setNewMsgToast(null);
        toastTimerRef.current = null;
      }, 5500);
    },
    []
  );

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const registerBotSession = useCallback((profileName: string, sessionId: string | null) => {
    if (profileName && sessionId) {
      sessionToProfileRef.current.set(sessionId, profileName);
    }
  }, []);

  const markBotRead = useCallback(
    (
      profileName: string,
      info?: {
        sessionId?: string | null;
        lastActiveMs?: number;
        messageCount?: number;
        messages?: HermesChatMessage[];
      }
    ) => {
      if (!profileName) return;
      if (info?.sessionId) {
        sessionToProfileRef.current.set(info.sessionId, profileName);
      }
      setUnreadByBot((prev) => {
        if (!prev[profileName]) return prev;
        const next = { ...prev };
        delete next[profileName];
        return next;
      });
      setNewMsgToast((cur) => (cur && cur.botName === profileName ? null : cur));
      void clearBotNotifications(profileName);

      const existing = botReadCursorsRef.current[profileName];
      const recent = recentByProfileRef.current[profileName];
      const recentMetrics = recent ? extractSessionMetrics(recent) : null;
      let latestMs = Math.max(
        existing?.lastActiveMs ?? 0,
        recentMetrics?.lastActiveMs ?? 0,
        info?.lastActiveMs ?? 0
      );
      if (info?.messages && info.messages.length > 0) {
        for (const m of info.messages) {
          const ts = toTimestampMs(m.timestamp);
          if (ts !== null && ts > latestMs) latestMs = ts;
        }
      }
      const msgTurnCount = info?.messages
        ? info.messages.filter((m) => m.role === "user" || m.role === "assistant").length
        : 0;
      const nextSessionId = info?.sessionId || recentMetrics?.sessionId || existing?.sessionId || "";
      const sameSession = !existing?.sessionId || existing.sessionId === nextSessionId;
      const nextCount = Math.max(
        sameSession ? existing?.messageCount ?? 0 : 0,
        sameSession ? recentMetrics?.messageCount ?? 0 : 0,
        info?.messageCount ?? 0,
        msgTurnCount
      );

      botReadCursorsRef.current = {
        ...botReadCursorsRef.current,
        [profileName]: {
          sessionId: nextSessionId,
          lastActiveMs: latestMs,
          messageCount: nextCount,
          readAtMs: Date.now(),
        },
      };
      saveBotReadCursors(botReadCursorsRef.current);
    },
    []
  );

  const markGroupRead = useCallback((roomId: string, latestSeq?: number, updatedAtMs?: number) => {
    if (!roomId) return;
    setUnreadByGroup((prev) => {
      if (!prev[roomId]) return prev;
      const next = { ...prev };
      delete next[roomId];
      return next;
    });
    const existing = groupReadCursorsRef.current[roomId];
    const nextSeq = Math.max(existing?.latestSeq ?? 0, latestSeq ?? 0);
    const nextUpdated = Math.max(existing?.updatedAtMs ?? 0, updatedAtMs ?? Date.now());
    groupReadCursorsRef.current = {
      ...groupReadCursorsRef.current,
      [roomId]: { latestSeq: nextSeq, updatedAtMs: nextUpdated },
    };
    saveGroupReadCursors(groupReadCursorsRef.current);
    void clearGroupNotifications(roomId);
  }, []);

  const markBotUnread = useCallback(
    (
      profileName: string,
      opts: {
        preview?: string;
        timestampMs?: number;
        sessionId?: string;
        count?: number;
        increment?: boolean;
        source: "ws" | "poll" | "push";
        allowToast?: boolean;
      }
    ) => {
      if (!profileName) return;
      const isViewingBot =
        tabRef.current === "bots" &&
        selectedBotNameRef.current === profileName &&
        document.visibilityState === "visible";
      if (isViewingBot) return;

      const ts = opts.timestampMs ?? Date.now();
      // Never pop up a misleading "just arrived" toast for older messages discovered after
      // rejoining Tailscale / returning from offline — keep their unread badge & real timestamp instead.
      const isFreshForToast = opts.source === "ws" || Date.now() - ts <= 3 * 60_000;
      // Evaluate shouldToast synchronously from unreadByBotRef (React 18 defers setState updaters)
      const prevEntry = unreadByBotRef.current[profileName];
      const expectedNextCount = opts.increment
        ? (prevEntry?.count ?? 0) + (opts.count ?? 1)
        : Math.max(prevEntry?.count ?? 0, opts.count ?? 1);
      const shouldToast = Boolean(
        opts.allowToast &&
          isFreshForToast &&
          (!prevEntry || ts > prevEntry.latestTimestampMs + 500 || expectedNextCount > prevEntry.count)
      );

      setUnreadByBot((prev) => {
        const cur = prev[profileName];
        const nextCount = opts.increment
          ? (cur?.count ?? 0) + (opts.count ?? 1)
          : Math.max(cur?.count ?? 0, opts.count ?? 1);
        const updated = {
          ...prev,
          [profileName]: {
            count: Math.max(1, nextCount),
            latestTimestampMs: Math.max(cur?.latestTimestampMs ?? 0, ts),
            preview: opts.preview || cur?.preview || "Neue Nachricht",
            sessionId: opts.sessionId || cur?.sessionId,
            source: opts.source,
          },
        };
        unreadByBotRef.current = updated;
        return updated;
      });

      if (shouldToast) {
        showNewMsgToast(profileName, opts.preview || "Neue Nachricht");
      }
    },
    [showNewMsgToast]
  );

  // Open specific bot when launched or tapped from a Push Notification,
  // or immediately flag unread when Service Worker receives a push for a bot
  useEffect(() => {
    const clearPendingPushNav = async () => {
      if (typeof caches === "undefined") return;
      try {
        const cache = await caches.open("hp-push-nav");
        await cache.delete("/__pending_push_nav");
      } catch {
        // ignore
      }
    };

    let pushFollowUpTimer: number | null = null;
    const kickActiveChatSync = (withFollowUp = false) => {
      window.dispatchEvent(new Event("hp:chat-sync-force"));
      if (withFollowUp) {
        if (pushFollowUpTimer !== null) window.clearTimeout(pushFollowUpTimer);
        pushFollowUpTimer = window.setTimeout(() => {
          pushFollowUpTimer = null;
          window.dispatchEvent(new Event("hp:chat-sync-force"));
          void pollBotSessionsRef.current?.(false);
        }, 2_000);
      }
    };

    const openBotFromPush = (botName: string, sessionId?: string | null) => {
      const clean = botName.trim();
      if (!clean) return;
      clearPrefetchedChats();
      closeAllOverlays();
      setTab("bots");
      setSelectedBotName(clean);
      setPushTargetSession({
        botName: clean,
        sessionId: sessionId?.trim() || null,
        nonce: Date.now(),
      });
      markBotRead(clean);
      kickActiveChatSync(true);
      window.setTimeout(() => kickActiveChatSync(true), 250);
      void pollBotSessionsRef.current?.(false);
    };

    const openRoomFromPush = (roomId: string) => {
      const clean = roomId.trim();
      if (!clean) return;
      closeAllOverlays();
      setTab("groups");
      setSelectedRoomId(clean);
      markGroupRead(clean);
    };

    const consumePendingPushNav = async () => {
      if (typeof caches === "undefined") return;
      try {
        const cache = await caches.open("hp-push-nav");
        const res = await cache.match("/__pending_push_nav");
        if (!res) return;
        await cache.delete("/__pending_push_nav");
        const payload = (await res.json()) as {
          bot?: string;
          session?: string;
          room?: string;
          ts?: number;
        } | null;
        if (payload && typeof payload.ts === "number" && Date.now() - payload.ts < 60_000) {
          if (payload.room) {
            openRoomFromPush(payload.room);
          } else if (payload.bot) {
            openBotFromPush(payload.bot, payload.session);
          }
        }
      } catch {
        // ignore
      }
    };

    const params = new URLSearchParams(window.location.search);
    const botParam = params.get("bot")?.trim();
    const sessionParam = params.get("session")?.trim();
    const roomParam = params.get("room")?.trim();
    if (roomParam) {
      openRoomFromPush(roomParam);
      void clearPendingPushNav();
      window.history.replaceState({}, "", window.location.pathname);
    } else if (botParam) {
      openBotFromPush(botParam, sessionParam);
      void clearPendingPushNav();
      const promptParam = params.get("prompt");
      if (promptParam && promptParam.trim()) {
        setDraftPrefill({ botName: botParam, text: promptParam.trim(), id: Date.now() });
      }
      window.history.replaceState({}, "", window.location.pathname);
    } else {
      void consumePendingPushNav();
    }

    const onVisibilityOrFocus = () => {
      if (document.visibilityState === "visible") {
        clearPrefetchedChats();
        void consumePendingPushNav();
      }
    };

    const onSwMessage = (ev: MessageEvent) => {
      const data = ev.data as {
        type?: string;
        bot?: string;
        session?: string;
        room?: string;
        body?: string;
        title?: string;
      } | null;
      if (data?.type === "hp:open-room" && data.room) {
        openRoomFromPush(data.room);
        void clearPendingPushNav();
      } else if (data?.type === "hp:open-bot" && data.bot) {
        openBotFromPush(data.bot, data.session);
        void clearPendingPushNav();
      } else if (data?.type === "hp:bot-message" && (data.bot || data.room)) {
        clearPrefetchedChats();
        if (data.bot) {
          // Immediately sync open chat & bot list so the actual message lands right alongside the push
          kickActiveChatSync(true);
          void pollBotSessionsRef.current?.(false);
          markBotUnread(data.bot, {
            preview: data.body || data.title || "Neue Nachricht",
            timestampMs: Date.now(),
            increment: true,
            source: "push",
            allowToast: document.visibilityState === "visible",
          });
        }
        if (data.room) {
          void syncGroupUnreadsRef.current?.();
        }
      }
    };
    navigator.serviceWorker?.addEventListener("message", onSwMessage);
    document.addEventListener("visibilitychange", onVisibilityOrFocus);
    window.addEventListener("focus", onVisibilityOrFocus);
    return () => {
      if (pushFollowUpTimer !== null) window.clearTimeout(pushFollowUpTimer);
      navigator.serviceWorker?.removeEventListener("message", onSwMessage);
      document.removeEventListener("visibilitychange", onVisibilityOrFocus);
      window.removeEventListener("focus", onVisibilityOrFocus);
    };
  }, [markBotRead, markBotUnread]);

  useEffect(() => {
    if (showAccountSheet) {
      setPushFeedback(null);
      void fetchPushStatus().then((st) => {
        setPushStatus(st);
        setPushPreferences(st.preferences);
      });
      void fetchApprovalHistory()
        .then(setApprovalHistory)
        .catch(() => undefined);
      void fetchAutoHandoverStatus()
        .then(setAutoHandoverStatus)
        .catch(() => undefined);
      setCheckBusy(true);
      void fetchSelfCheck()
        .then((r) => setCheckResult(r.checks))
        .catch(() => undefined)
        .finally(() => setCheckBusy(false));
    }
  }, [showAccountSheet]);

  const applyDetectedModelUpgrades = useCallback(async (upgrades: BotModelUpgrade[]) => {
    if (upgrades.length === 0) return;
    setApplyingModelUpgrades(true);
    setModelUpgradeNote(null);
    let updated = 0;
    for (const u of upgrades) {
      try {
        await updateProfileModel(u.profileName, u.recommendation.provider, u.recommendation.model);
        updated += 1;
      } catch {
        // Keep failed bot in profiles so memoized diffs still show it
      }
    }
    setApplyingModelUpgrades(false);
    if (updated > 0) {
      setModelUpgradeNote(`${updated} Bot${updated === 1 ? "" : "s"} auf neue Modelle aktualisiert.`);
      void fetchProfiles().then(setProfiles).catch(() => undefined);
    }
  }, []);

  const smartOptimizationDiff = useMemo(
    () => buildSmartOptimizationDiff(publicProfiles, cachedModelProviders, smartModelStrategy),
    [publicProfiles, cachedModelProviders, smartModelStrategy]
  );

  const modelUpgrades = useMemo(
    () => detectBotModelUpgrades(publicProfiles, cachedModelProviders, smartModelStrategy),
    [publicProfiles, cachedModelProviders, smartModelStrategy]
  );

  useEffect(() => {
    if (booting || profiles.length === 0 || modelCheckRanRef.current) return;
    modelCheckRanRef.current = true;
    void fetchModelOptions()
      .then((opts) => {
        const provs = opts.providers || [];
        setCachedModelProviders(provs);
        const upgrades = detectBotModelUpgrades(publicProfiles, provs, smartModelStrategy);
        if (autoUpgradeModels && upgrades.length > 0) {
          void applyDetectedModelUpgrades(upgrades);
        }
      })
      .catch(() => undefined);
  }, [applyDetectedModelUpgrades, autoUpgradeModels, booting, profiles, publicProfiles, smartModelStrategy]);

  const handleToggleGlobalPush = useCallback(async (nextEnabled: boolean) => {
    setPushPreferences((prev) => ({ ...prev, globalEnabled: nextEnabled }));
    try {
      const updated = await updatePushPreferences({ globalEnabled: nextEnabled });
      setPushPreferences(updated);
      setPushFeedback(
        nextEnabled
          ? "Push für alle öffentlichen Bots aktiviert."
          : "Push für alle Bots pausiert."
      );
    } catch (err) {
      setPushFeedback(err instanceof Error ? err.message : "Push-Einstellung fehlgeschlagen.");
      void fetchPushPreferences().then(setPushPreferences);
    }
  }, []);

  const handleToggleBotPush = useCallback(async (botName: string, nextEnabled: boolean) => {
    setPushPreferences((prev) => ({
      ...prev,
      disabledBots: nextEnabled
        ? prev.disabledBots.filter((b) => b !== botName)
        : Array.from(new Set([...prev.disabledBots, botName])),
    }));
    try {
      const updated = await updatePushPreferences({ bot: botName, enabled: nextEnabled });
      setPushPreferences(updated);
    } catch {
      void fetchPushPreferences().then(setPushPreferences);
    }
  }, []);

  async function handleTogglePush() {
    setPushBusy(true);
    setPushFeedback(null);
    try {
      if (pushStatus?.subscribed) {
        await disablePushNotifications();
        setPushFeedback("Push-Benachrichtigungen auf diesem Gerät deaktiviert.");
      } else {
        const res = await enablePushNotifications();
        if (!res.ok) {
          setPushFeedback(res.error || "Push konnte nicht aktiviert werden.");
        } else {
          setPushFeedback("Push-Benachrichtigungen sind jetzt aktiv!");
        }
      }
      setPushStatus(await fetchPushStatus());
    } finally {
      setPushBusy(false);
    }
  }

  async function handleTestPush() {
    setPushBusy(true);
    setPushFeedback(null);
    try {
      const res = await sendTestPushNotification();
      setPushFeedback(
        res.sent > 0
          ? "Test-Nachricht gesendet! Sollte gleich auf deinem iPhone erscheinen."
          : res.failed > 0
            ? `Push-Zustellung fehlgeschlagen (${res.lastError || "unbekannter Fehler"}). Bitte Push einmal deaktivieren und neu aktivieren.`
            : "Kein aktives Gerät gefunden – bitte Push erst aktivieren."
      );
    } catch (err) {
      setPushFeedback(err instanceof Error ? err.message : "Test-Push fehlgeschlagen.");
    } finally {
      setPushBusy(false);
    }
  }

  const loadProfiles = useCallback(async (prefetched?: Promise<HermesProfile[]>) => {
    setProfilesLoading(true);
    setProfilesError(null);
    try {
      const list = await (prefetched ?? fetchProfiles());
      setProfiles(list);
    } catch (err) {
      setProfilesError(
        err instanceof Error ? err.message : "Hermes-Profile konnten nicht geladen werden."
      );
    } finally {
      setProfilesLoading(false);
    }
  }, []);

  // Load native Hermes avatars once WebSocket is connected and profiles are known
  useEffect(() => {
    if (wsState !== "connected" || profiles.length === 0) return;
    let cancelled = false;
    void (async () => {
      const results = await Promise.all(
        profiles.map(async (p) => [p.name, await fetchBotAvatar(p.name)] as const)
      );
      if (cancelled) return;
      setAvatars((prev) => {
        const merged: Record<string, string> = { ...prev };
        let changed = false;
        for (const [name, dataUrl] of results) {
          if (dataUrl && merged[name] !== dataUrl) {
            merged[name] = dataUrl;
            changed = true;
          }
        }
        if (changed) saveCachedAvatars(merged);
        return changed ? merged : prev;
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [profiles, wsState]);

  const handleAvatarChange = useCallback((profileName: string, dataUrl: string | null) => {
    setAvatars((prev) => {
      const next = { ...prev };
      if (dataUrl) {
        next[profileName] = dataUrl;
      } else {
        delete next[profileName];
      }
      saveCachedAvatars(next);
      return next;
    });
  }, []);

  const consumeCreateTrigger = useCallback(() => {
    setCreateBotTrigger(0);
    setCreatePrivateMode(false);
  }, []);

  const handleSelectBot = useCallback(
    (name: string | null) => {
      setCreateBotTrigger(0);
      setCreatePrivateMode(false);
      setPushTargetSession(null);
      setSelectedBotName(name);
      if (name) {
        markBotRead(name);
      }
    },
    [markBotRead]
  );

  const handleForwardToBot = useCallback(
    (targetBotName: string, text: string, taskId?:string) => {
      if(taskId && loadBotDraft(targetBotName) && !confirm("Vorhandenen Entwurf durch die Aufgabe ersetzen?")) return;
      setPushTargetSession(null);
      setTab("bots");
      setSelectedBotName(targetBotName);
      markBotRead(targetBotName);
      setDraftPrefill({ botName: targetBotName, text, taskId, id: Date.now() });
    },
    [markBotRead]
  );

  useEffect(() => {
    if (!user) return;
    const pollFeedBadge = () => {
      if (document.visibilityState !== "visible") return;
      void fetchFeed()
        .then((res) => setFeedUnreadCount(res.unreadCount))
        .catch(() => undefined);
    };
    pollFeedBadge();
    const timer = window.setInterval(pollFeedBadge, 60_000);
    document.addEventListener("visibilitychange", pollFeedBadge);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", pollFeedBadge);
    };
  }, [user]);

  // Approvals: loaded on start (once authenticated), when the app comes back to the front and every 30 s.
  const loadApprovals = useCallback(() => {
    void fetchApprovals()
      .then(setApprovals)
      .catch(() => undefined);
  }, []);
  useEffect(() => {
    if (!user) return;
    loadApprovals();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") loadApprovals();
    }, 30_000);
    const onVisible = () => {
      if (document.visibilityState === "visible") loadApprovals();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [loadApprovals, user]);

  // Private bots never show up outside their vault, and before the bot list is there nobody knows which they are.
  const openApprovals =
    profiles.length > 0 ? pendingApprovals(approvals).filter((a) => !privateProfileNames.includes(a.bot)) : [];
  const [reviewId,setReviewId] = useState("");
  const currentApproval = openApprovals.find(a=>a.id===reviewId) ?? (tab==="today" ? null : openApprovals[0] ?? null);

  const handleDecideApproval = useCallback(
    async (approval: ApprovalDto, decision: "approve" | "decline") => {
      setApprovalBusy(true);
      setApprovalError(null);
      try {
        const decided = await decideApproval(approval.id, decision);
        setApprovals((prev) => prev.map((a) => (a.id === decided.id ? decided : a)));
        // the answer goes into the bot's own chat as the user's message
        setTab("bots");
        setSelectedBotName(approval.bot);
        markBotRead(approval.bot);
        setDraftPrefill({ botName: approval.bot, text: approvalReplyText(approval, decision), id: Date.now(), autoSend: true });
      } catch (err) {
        setApprovalError(err instanceof Error ? err.message : "Entscheidung konnte nicht gespeichert werden.");
        loadApprovals();
      } finally {
        setApprovalBusy(false);
      }
    },
    [loadApprovals, markBotRead]
  );

  const handleSelectRoom = useCallback(
    (roomId: string | null) => {
      setSelectedRoomId(roomId);
      if (roomId) {
        markGroupRead(roomId);
      }
    },
    [markGroupRead]
  );

  // Browser / Android back closes an open chat instead of leaving the app (which reloaded it): opening a chat
  // adds one history entry, back takes it away again. Closing with the app's own arrow removes the entry too,
  // so they never pile up.
  const chatOpen = Boolean(selectedBotName) || Boolean(selectedRoomId);
  const chatHistoryRef = useRef({ pushed: false, popping: false });
  useEffect(() => {
    const h = chatHistoryRef.current;
    if (chatOpen && !h.pushed) {
      window.history.pushState({ hpChat: true }, "");
      h.pushed = true;
    } else if (!chatOpen && h.pushed) {
      h.pushed = false;
      if (h.popping) h.popping = false;
      else if ((window.history.state as { hpChat?: boolean } | null)?.hpChat) window.history.back();
    }
  }, [chatOpen]);
  useEffect(() => {
    const onPop = () => {
      const h = chatHistoryRef.current;
      if (!h.pushed) return;
      h.popping = true;
      setSelectedBotName(null);
      setSelectedRoomId(null);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const visibleProfiles = useMemo(
    () => publicProfiles.filter(p => !hiddenProfiles.includes(p.name)),
    [publicProfiles, hiddenProfiles],
  );



  useEffect(() => {
    for (const profile of privateProfiles) saveBotDraft(profile.name, "");
  }, [privateProfiles]);

  const markAllBotsRead = useCallback(() => {
    const unreadNames = Object.keys(unreadByBotRef.current);
    for (const name of unreadNames) {
      if (privateProfileNames.includes(name)) continue;
      markBotRead(name);
    }
  }, [markBotRead, privateProfileNames]);

  // Automatically re-lock private vault when app goes to background
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden" && hasVaultPin()) {
        setVaultUnlocked(false);
        if (selectedBotName && privateProfileNames.includes(selectedBotName)) {
          setSelectedBotName(null);
        }
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [privateProfileNames, selectedBotName]);

  // Keep server-side push watcher informed about foreground vs. backgrounded/locked PWA state
  // and silently refresh/re-sync the device's PushSubscription + Service Worker on login.
  useEffect(() => {
    if (!user) return;
    void syncPushSubscription();
    return startPushPresenceHeartbeat();
  }, [user]);

  const handleToggleBotPrivate = useCallback(
    async (profile: HermesProfile, makePrivate: boolean) => {
      if (profile.is_default || profile.name === "default") return;
      const saveMarker = () =>
        hermesWs.call("profiles.configure", {
          name: profile.name,
          // chief/pinned live in the same block and must survive
          ui_meta: { "hermes-pocket": { ...getPocketUiMeta(profile), private: makePrivate } },
        });
      if (!makePrivate) {
        // The marker on the server wins, so making a bot visible only works when it can be changed there.
        if (wsState !== "connected") {
          throw new Error("Keine Live-Verbindung. Bitte gleich noch einmal versuchen.");
        }
        await saveMarker();
      }
      // Real Hermes isolation: disable/enable bot_mode_protocol in profile config.yaml
      await updateProfilePrivacy(profile.name, makePrivate);
      // The marker in profile.yaml is only the second lock here: config.yaml already isolates the bot.
      if (makePrivate && wsState === "connected") await saveMarker().catch(() => null);
      // Mirror locally for instant UI update
      setLocalPrivateProfiles((prev) => {
        const next = makePrivate
          ? Array.from(new Set([...prev, profile.name]))
          : prev.filter((n) => n !== profile.name);
        saveLocalPrivateProfiles(next);
        return next;
      });
      if (makePrivate && selectedBotName === profile.name && !vaultUnlocked) {
        setSelectedBotName(null);
      }
      await loadProfiles();
    },
    [loadProfiles, selectedBotName, vaultUnlocked, wsState]
  );

  const handleToggleHideProfile = useCallback((profileName: string) => {
    setHiddenProfiles((prev) => {
      const next = prev.includes(profileName)
        ? prev.filter((n) => n !== profileName)
        : [...prev, profileName];
      try {
        localStorage.setItem("hermes-pocket.hiddenProfiles", JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      void updateServerUiPreferences({ hiddenProfiles: next }).catch(() => null);
      return next;
    });
  }, []);

  const prefsRunRef = useRef(0);
  const loadServerPrefs = useCallback(async () => {
    const run = ++prefsRunRef.current;
    let srvPrefs: ServerUiPreferences | null = null;
    while (!srvPrefs) {
      srvPrefs = await fetchServerUiPreferences().catch(() => null);
      if (prefsRunRef.current !== run) return;
      if (!srvPrefs) {
        await new Promise((resolve) => window.setTimeout(resolve, 5_000));
        if (prefsRunRef.current !== run) return;
      }
    }
    setHidePushPreview(srvPrefs.hidePushPreview === true);
    if (srvPrefs.updatedAt > 0) {
      // The server copy is shared by all devices and wins, also when something was removed there.
      setApprovalRules(srvPrefs.approvalRules);
      saveApprovalRules(srvPrefs.approvalRules);
      setHiddenProfiles(srvPrefs.hiddenProfiles);
      try {
        localStorage.setItem("hermes-pocket.hiddenProfiles", JSON.stringify(srvPrefs.hiddenProfiles));
      } catch {
        // ignore
      }
      const pinIsNew = Boolean(srvPrefs.vaultPinHash) && srvPrefs.vaultPinHash !== getStoredVaultPinHash();
      hydrateVaultPinHash(srvPrefs.vaultPinHash);
      if (pinIsNew) setVaultUnlocked(false);
    } else {
      // Nothing was ever saved on the server: hand over what this device knows, once.
      const patch: Parameters<typeof updateServerUiPreferences>[0] = {};
      const localRules = loadApprovalRules();
      if (localRules.length > 0) patch.approvalRules = localRules;
      try {
        const parsed: unknown = JSON.parse(localStorage.getItem("hermes-pocket.hiddenProfiles") || "[]");
        if (Array.isArray(parsed) && parsed.length > 0) patch.hiddenProfiles = parsed as string[];
      } catch {
        // ignore
      }
      const localHash = getStoredVaultPinHash();
      if (localHash) patch.vaultPinHash = localHash;
      if (Object.keys(patch).length > 0) void updateServerUiPreferences(patch).catch(() => null);
    }
    setPrefsReady(true);
  }, []);

  /** Signed out (by the user or because the login ran out): nothing personal stays open for the next login. */
  const lockSession = useCallback(() => {
    prefsRunRef.current++;
    setPrefsReady(false);
    setVaultUnlocked(false);
    closeAllOverlays();
    setShortcutConfig(null);
    setApprovals([]);
    setApprovalHistory([]);
    setDraftPrefill(null);
    setPushTargetSession(null);
    setFeedUnreadCount(0);
    sessionListCacheRef.current.clear();
    checkedStateRef.current.clear();
    pollRoundRef.current = 0;
  }, [closeAllOverlays]);

  const bootstrap = useCallback(async () => {
    setBooting(true);
    setStatusError(null);
    try {
      // The bot list is asked for at the same time and only used once the session turned out to be valid;
      // waiting for the status first made every start about 0.15 s slower.
      const profilesEarly = fetchProfiles();
      profilesEarly.catch(() => null);
      const [srvStatus, me] = await Promise.all([fetchStatus(), fetchCurrentUser()]);
      setStatus(srvStatus);
      setUser(me);
      if (me || !srvStatus.auth_required) {
        hermesWs.connect();
        await loadProfiles(profilesEarly);
        void fetchPushPreferences().then(setPushPreferences);
        void fetchAutoHandoverStatus()
          .then(setAutoHandoverStatus)
          .catch(() => undefined);
        void loadServerPrefs();
      } else {
        hermesWs.disconnect();
      }
    } catch (err) {
      setStatusError(
        err instanceof Error
          ? err.message
          : "Hermes-Server ist aktuell nicht erreichbar."
      );
      setUser(null);
      hermesWs.disconnect();
    } finally {
      setBooting(false);
    }
  }, [loadProfiles, loadServerPrefs]);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  useEffect(() => {
    return hermesWs.onStateChange((next) => {
      setWsState(next);
      if (next === "unauthorized") {
        setUser(null);
        lockSession();
      }
    });
  }, [lockSession]);

  // Poll Hermes sessions for all profiles to detect proactive/background bot replies
  const pollBotSessions = useCallback(
    async (allowToast: boolean) => {
      const currentProfiles = profilesRef.current;
      if (currentProfiles.length === 0 || pollInFlightRef.current) return;
      pollInFlightRef.current = true;
      try {

      const privateList = loadLocalPrivateProfiles();
      // The session lists only feed the session→bot map (and the fallback when the store has no main chat):
      // refreshed every fourth round (about once a minute), the cheap main-chat summary every round.
      const refreshLists = pollRoundRef.current % 4 === 0;
      pollRoundRef.current += 1;
      // all main chats in one request; one request per bot only when the batch failed
      const batch = await fetchBotChatSummaries(
        currentProfiles.map((p) => ({ name: p.name, isPrivate: isProfilePrivate(p, privateList) }))
      ).catch(() => null);
      const entries = await Promise.all(
        currentProfiles.map(async (p) => {
          const isPriv = isProfilePrivate(p, privateList);
          const main = batch
            ? batch[p.name] ?? null
            : await fetchBotChatSummary(p.name, isPriv ? PRIVATE_CHAT_TITLE : BOT_CHAT_TITLE).catch(() => null);
          let list = sessionListCacheRef.current.get(p.name) ?? null;
          if (refreshLists || !main || !list) {
            list = await fetchSessions(p.name, 8, { excludeBackground: true }).catch(() => list);
            if (list) sessionListCacheRef.current.set(p.name, list);
          }
          return [p, list, main] as const;
        })
      );

      let cursorsDirty = false;
      const nextRecent: Record<string, HermesSessionSummary> = {};
      const RESEED_KEY = "hp.unread.mainChatReseed.v1";
      let needsMainChatReseed = false;
      try {
        needsMainChatReseed = localStorage.getItem(RESEED_KEY) !== "1";
      } catch {
        // storage blocked: no reseed
      }

      for (const [profile, list, main] of entries) {
        if (!list && !main) continue;
        for (const s of list || []) {
          if (s.id) sessionToProfileRef.current.set(s.id, profile.name);
        }
        if (main?.id) sessionToProfileRef.current.set(main.id, profile.name);
        const isPriv = isProfilePrivate(profile, privateList);
        // The main chat as the chat view opens it (the list can rank an old chat above it).
        const picked = main ? null : pickSessionForUnreadCheck(list || [], isPriv);
        // the list API's `preview` is the chat's FIRST message, not the newest: never shown as such
        const primary = main ?? (picked ? { ...picked, preview: null } : null);
        if (!primary) continue;
        nextRecent[profile.name] = primary;

        const isViewingNow =
          tabRef.current === "bots" &&
          selectedBotNameRef.current === profile.name &&
          document.visibilityState === "visible";

        const existingCursor = botReadCursorsRef.current[profile.name];

        // Once after v4.18: the badge now follows the real main chat. A read mark kept for the old,
        // wrongly picked chat would count that whole chat as new, so it starts again from "all read".
        if (needsMainChatReseed && existingCursor && existingCursor.sessionId !== primary.id) {
          const seeded = buildReadCursorFromSession(primary);
          if (seeded) {
            botReadCursorsRef.current[profile.name] = seeded;
            cursorsDirty = true;
          }
          continue;
        }

        if (isViewingNow) {
          const updated = buildReadCursorFromSession(primary);
          if (updated) {
            botReadCursorsRef.current[profile.name] = {
              sessionId: updated.sessionId || existingCursor?.sessionId || "",
              lastActiveMs: Math.max(existingCursor?.lastActiveMs ?? 0, updated.lastActiveMs),
              messageCount: Math.max(
                existingCursor?.sessionId === updated.sessionId ? existingCursor.messageCount : 0,
                updated.messageCount
              ),
              readAtMs: Date.now(),
            };
            cursorsDirty = true;
          }
          continue;
        }

        if (!existingCursor) {
          // First-time baseline seed — avoid false unread badges for existing history
          const seeded = buildReadCursorFromSession(primary);
          if (seeded) {
            botReadCursorsRef.current[profile.name] = seeded;
            cursorsDirty = true;
          }
          continue;
        }

        // The same state already checked (e.g. the newest row is an internal note, not a bot answer): the cursor
        // stays put, so without this the whole history was downloaded again every round.
        const stateKey = `${primary.id}:${primary.last_active ?? ""}:${primary.message_count ?? ""}`;
        if (hasSessionNewActivity(primary, existingCursor) && checkedStateRef.current.get(profile.name) !== stateKey) {
          try {
            const msgs = await fetchChatTail(profile.name, primary.id);
            checkedStateRef.current.set(profile.name, stateKey);
            const metrics = extractSessionMetrics(primary);
            const detected = detectUnreadAssistantMessages(
              msgs,
              existingCursor,
              metrics.lastActiveMs || Date.now(),
              primary.id
            );
            if (detected) {
              markBotUnread(profile.name, {
                count: detected.count,
                preview: detected.preview,
                timestampMs: detected.latestTimestampMs,
                sessionId: primary.id,
                source: "poll",
                allowToast,
              });
            }
          } catch {
            // Skip transient fetch errors
          }
        }
      }

      if (Object.keys(nextRecent).length > 0) {
        setRecentByProfile((prev) => {
          let changed = false;
          for (const [k, v] of Object.entries(nextRecent)) {
            const cur = prev[k];
            if (
              !cur ||
              cur.id !== v.id ||
              cur.title !== v.title ||
              cur.last_active !== v.last_active ||
              cur.message_count !== v.message_count ||
              cur.preview !== v.preview
            ) {
              changed = true;
              break;
            }
          }
          return changed ? { ...prev, ...nextRecent } : prev;
        });
      }
      if (cursorsDirty) {
        saveBotReadCursors(botReadCursorsRef.current);
      }
      if (needsMainChatReseed && entries.some(([, , main]) => Boolean(main))) {
        try {
          localStorage.setItem(RESEED_KEY, "1");
        } catch {
          // ignore
        }
      }
      } finally {
        pollInFlightRef.current = false;
      }
    },
    [markBotUnread]
  );

  // Sync group rooms to detect unread bot/group messages
  const syncGroupUnreads = useCallback(async () => {
    if (hermesWs.getState() !== "connected") return;
    try {
      const listRes = await hermesWs.call<{ rooms?: HermesRoom[] }>("groups.list", {
        include_disbanded: false,
        limit: 50,
      });
      const rooms = Array.isArray(listRes?.rooms) ? listRes.rooms : [];
      let cursorsDirty = false;
      const nextUnread: Record<string, GroupUnreadInfo> = {};

      for (const room of rooms) {
        const latestSeq = typeof room.latest_seq === "number" ? room.latest_seq : 0;
        const updatedMs = toTimestampMs(room.updated_at) ?? Date.now();
        const isOpen =
          tabRef.current === "groups" &&
          selectedRoomIdRef.current === room.room_id &&
          document.visibilityState === "visible";

        const existing = groupReadCursorsRef.current[room.room_id];
        if (isOpen || !existing) {
          groupReadCursorsRef.current[room.room_id] = {
            latestSeq: Math.max(existing?.latestSeq ?? 0, latestSeq),
            updatedAtMs: Math.max(existing?.updatedAtMs ?? 0, updatedMs),
          };
          cursorsDirty = true;
          continue;
        }

        const detected = detectGroupUnread(room, existing);
        if (detected) {
          nextUnread[room.room_id] = detected;
        }
      }

      if (cursorsDirty) {
        saveGroupReadCursors(groupReadCursorsRef.current);
      }
      setUnreadByGroup(nextUnread);
    } catch {
      // Optional when groups unavailable
    }
  }, []);

  // Poll on profiles load, every 15s while visible, on tab focus, and on WS reconnect
  pollBotSessionsRef.current = pollBotSessions;
  syncGroupUnreadsRef.current = syncGroupUnreads;
  useEffect(() => {
    if (profiles.length === 0) return;
    const allowToastOnThisRun = pollInitializedRef.current;
    pollInitializedRef.current = true;
    void pollBotSessions(allowToastOnThisRun);

    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void pollBotSessions(true);
      }
    }, 15_000);

    const onVisible = () => {
      if (document.visibilityState === "visible") {
        void pollBotSessions(true);
        void syncGroupUnreads();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [pollBotSessions, profiles, syncGroupUnreads]);

  // Global real-time WebSocket event watcher for instant bot & group message indicators
  useEffect(() => {
    if (wsState === "connected") {
      void syncGroupUnreads();
    }
  }, [syncGroupUnreads, wsState]);

  useEffect(() => {
    return hermesWs.onEvent((ev) => {
      if(ev.type==="message.complete" && ev.sessionId && typeof ev.payload.submission_id==="string"){
        finishTask(ev.sessionId,ev.payload.submission_id,!!ev.payload.error);
      }
      if (ev.type === "groups.changed") {
        void syncGroupUnreads();
        return;
      }

      if (ev.type !== "message.complete" && ev.type !== "approval.requested" && ev.type !== "approval.request") {
        return;
      }

      const payloadProfile =
        typeof ev.payload.profile === "string" && ev.payload.profile.trim()
          ? ev.payload.profile.trim()
          : undefined;
      const resolvedProfile =
        payloadProfile || (ev.sessionId ? sessionToProfileRef.current.get(ev.sessionId) : undefined);

      if (!resolvedProfile) return;

      if (ev.type === "message.complete") {
        const finalText = typeof ev.payload.text === "string" ? ev.payload.text.trim() : "";
        if (!finalText || isSilentBotAck(finalText) || isContextCompactionMessage(finalText)) return;
        if (resolvedProfile === selectedBotNameRef.current) {
          window.dispatchEvent(new Event("hp:chat-sync"));
        }
        const now = Date.now();
        const sid = ev.sessionId;
        // Only chats the app shows count: a reply in the bot's Telegram chat or a helper session would
        // light up the badge although nothing new appears when the chat is opened. A brand-new chat of
        // the bot's is caught by the next poll.
        if (sid && !sessionToProfileRef.current.has(sid)) return;
        if (sid) {
          // Verify via session history that this reply is addressed to the human user
          // and not an internal bot-to-bot DM answer (e.g. Nina replying to Mia).
          void fetchChatTail(resolvedProfile, sid)
            .then((msgs) => {
              // A bot answering in a group room: that shows up in the group, not as a message in the bot's chat.
              if (looksLikeGroupRoomMessages(msgs)) return;
              const detected = detectUnreadAssistantMessages(
                msgs,
                botReadCursorsRef.current[resolvedProfile],
                now,
                sid
              );
              if (!detected) return;
              setRecentByProfile((prev) => {
                const cur = prev[resolvedProfile];
                if (!cur) return prev;
                return {
                  ...prev,
                  [resolvedProfile]: { ...cur, last_active: now },
                };
              });
              markBotUnread(resolvedProfile, {
                count: detected.count,
                preview: detected.preview || formatUnreadPreview(finalText),
                timestampMs: detected.latestTimestampMs || now,
                sessionId: sid,
                source: "ws",
                allowToast: document.visibilityState === "visible",
              });
            })
            .catch(() => {
              // On transient fetch error, wait for next poll instead of showing false unread
            });
          return;
        }
        setRecentByProfile((prev) => {
          const cur = prev[resolvedProfile];
          if (!cur) return prev;
          return {
            ...prev,
            [resolvedProfile]: { ...cur, last_active: now },
          };
        });
        markBotUnread(resolvedProfile, {
          preview: formatUnreadPreview(finalText),
          timestampMs: now,
          sessionId: ev.sessionId,
          increment: true,
          source: "ws",
          allowToast: document.visibilityState === "visible",
        });
      } else if (ev.type === "approval.requested" || ev.type === "approval.request") {
        markBotUnread(resolvedProfile, {
          preview: "Freigabe im Chat erforderlich",
          timestampMs: Date.now(),
          sessionId: ev.sessionId,
          increment: true,
          source: "ws",
          allowToast: document.visibilityState === "visible",
        });
      }
    });
  }, [markBotUnread, syncGroupUnreads]);

  // Public unread totals (strictly excluding private & hidden bots to preserve vault privacy)
  const publicUnreadBotTotal = useMemo(() => {
    const privateSet = new Set(privateProfileNames);
    const hiddenSet = new Set(hiddenProfiles);
    let total = 0;
    for (const [name, info] of Object.entries(unreadByBot)) {
      if (!privateSet.has(name) && !hiddenSet.has(name)) {
        total += Math.max(1, info.count);
      }
    }
    return total;
  }, [hiddenProfiles, privateProfileNames, unreadByBot]);

  const otherPublicBotUnreadTotal = useMemo(() => {
    const privateSet = new Set(privateProfileNames);
    const hiddenSet = new Set(hiddenProfiles);
    let total = 0;
    for (const [name, info] of Object.entries(unreadByBot)) {
      if (name === selectedBotName) continue;
      if (!privateSet.has(name) && !hiddenSet.has(name)) {
        total += Math.max(1, info.count);
      }
    }
    return total;
  }, [hiddenProfiles, privateProfileNames, selectedBotName, unreadByBot]);

  const groupUnreadRoomCount = useMemo(
    () => Object.keys(unreadByGroup).length,
    [unreadByGroup]
  );

  // Sync native PWA Home Screen badge (iOS 16.4+ & desktop PWAs; never includes private bots)
  useEffect(() => {
    const nav = navigator as Navigator & {
      setAppBadge?: (count?: number) => Promise<void>;
      clearAppBadge?: () => Promise<void>;
    };
    const totalPublic = publicUnreadBotTotal + groupUnreadRoomCount;
    try {
      if (totalPublic > 0 && typeof nav.setAppBadge === "function") {
        void nav.setAppBadge(totalPublic).catch(() => undefined);
      } else if (totalPublic === 0 && typeof nav.clearAppBadge === "function") {
        void nav.clearAppBadge().catch(() => undefined);
      }
    } catch {
      // App Badging API optional
    }
  }, [groupUnreadRoomCount, publicUnreadBotTotal]);

  async function handleLogout() {
    setLoggingOut(true);
    try {
      hermesWs.disconnect();
      await logout();
    } finally {
      setLoggingOut(false);
      setUser(null);
      lockSession();
      setProfiles([]);
      setAvatars({});
      saveCachedAvatars({});
      clearChatCache();
      clearAllDrafts();
      clearPrefetchedChats();
      stopSpeaking();
      setRecentByProfile({});
      setUnreadByBot({});
      setUnreadByGroup({});
      setNewMsgToast(null);
      setSelectedBotName(null);
      setSelectedRoomId(null);
    }
  }

  if (booting) {
    return (
      <div className="login-shell">
        <div style={{ textAlign: "center", color: "var(--text-secondary)" }}>
          <img
            src="/icon-180.png"
            alt="Hermes Bots"
            width={56}
            height={56}
            style={{ borderRadius: 16, marginBottom: 14 }}
          />
          <div style={{ fontWeight: 700, color: "var(--text-primary)" }}>Hermes Bots</div>
          <div style={{ fontSize: "0.84rem", marginTop: 4 }}>Verbinde mit Hermes…</div>
        </div>
      </div>
    );
  }

  const isAuthenticated = Boolean(user) || (status !== null && !status.auth_required);
  if (!isAuthenticated) {
    return (
      <LoginView
        status={status}
        statusError={statusError}
        onLoginSuccess={() => void bootstrap()}
      />
    );
  }

  const useSplitBotsLayout = isWideLayout && tab === "bots";
  // groups get the same two columns on a wide screen: list left, the open group right
  const useSplitGroupsLayout = isWideLayout && tab === "groups";
  const useSplitLayout = useSplitBotsLayout || useSplitGroupsLayout;
  const inFullscreenChat =
    (!useSplitBotsLayout && tab === "bots" && Boolean(selectedBotName)) ||
    (!useSplitGroupsLayout && tab === "groups" && Boolean(selectedRoomId));

  const searchProps = {
    initialSearch: searchTransfer,
    pendingBots: openApprovals.map(a => a.bot),
    searchWork(kind: "tasks" | "routines", term: string) {
      if (kind === "tasks") {
        setBoardSearch(term);
        setShowTasks(true);
      } else {
        setRoutineSearch(term);
        setTab("routines");
      }
    },
  };
  const renderTopbar = () => (
    <header className="topbar topbar-clean">
      <div className="topbar-title-group">
        {tab === "connectors" && (
          <button
            type="button"
            className="icon-btn glass-circle-btn"
            aria-label="Zurück zu Bots"
            title="Zurück zu Bots"
            onClick={() => setTab("bots")}
          >
            <ChevronLeft size={20} />
          </button>
        )}
        <h1 className="topbar-title">{TAB_TITLES[tab]}</h1>
        {wsState !== "connected" && (
          <span className="pill warn" title="Gateway-Verbindung">
            <WifiOff size={12} />
            {wsState === "connecting" ? "Verbinde…" : "Offline"}
          </span>
        )}
      </div>

      <div className="topbar-actions">
        <button
          type="button"
          className={`icon-btn glass-circle-btn${showHubMenu ? " active" : ""}`}
          aria-label="Zentrale öffnen (Briefings, Pakete, Aufgaben, Ordner, Connectoren)"
          title="Zentrale"
          onClick={() => setShowHubMenu(true)}
        >
          <LayoutGrid size={18} />
        </button>
        {tab === "bots" && (
          <button
            type="button"
            className="icon-btn primary glass-circle-btn"
            aria-label="Neuen Bot erstellen"
            title="Neuen Bot erstellen"
            onClick={() => {
              setCreatePrivateMode(false);
              setCreateBotTrigger((n) => n + 1);
            }}
          >
            <Plus size={18} />
          </button>
        )}
        <button
          type="button"
          className="icon-btn glass-circle-btn"
          aria-label="Konto und Einstellungen"
          title="Konto & Einstellungen"
          onClick={() => setShowAccountSheet(true)}
        >
          <User size={18} />
        </button>
      </div>
    </header>
  );

  const renderTabbar = (inline = false) => (
    <nav className={`tabbar ${inline ? "inline" : ""}`} aria-label="Hauptnavigation">
      <button type="button" className={`tabbar-item ${tab==="today"?"active":""}`} aria-current={tab==="today"?"page":undefined} onClick={()=>setTab("today")}>
        <span className="tabbar-icon-wrap"><TodayIcon size={21}/></span><span>Heute</span>
      </button>
      <button
        type="button"
        className={`tabbar-item ${tab === "bots" ? "active" : ""}`}
        aria-label={
          publicUnreadBotTotal > 0
            ? `Bots (${publicUnreadBotTotal} ungelesene ${publicUnreadBotTotal === 1 ? "Nachricht" : "Nachrichten"})`
            : "Bots"
        }
        onClick={() => {
          setTab("bots");
          if (!isWideLayout) setSelectedBotName(null);
        }}
      >
        <span className="tabbar-icon-wrap">
          <BotsLogoIcon size={22} />
          {publicUnreadBotTotal > 0 && (
            <span className="tabbar-badge" aria-hidden="true">
              {formatBadgeCount(publicUnreadBotTotal)}
            </span>
          )}
        </span>
        <span>Bots</span>
      </button>

      <button
        type="button"
        className={`tabbar-item ${tab === "feed" ? "active" : ""}`}
        aria-label={feedUnreadCount > 0 ? `Feed (${feedUnreadCount} neue Tipps)` : "Feed"}
        onClick={() => {
          setTab("feed");
          setFeedUnreadCount(0);
        }}
      >
        <span className="tabbar-icon-wrap">
          <Sparkles size={20} />
          {feedUnreadCount > 0 && (
            <span className="tabbar-badge" aria-hidden="true">
              {formatBadgeCount(feedUnreadCount)}
            </span>
          )}
        </span>
        <span>Feed</span>
      </button>

      <button
        type="button"
        className={`tabbar-item ${tab === "groups" ? "active" : ""}`}
        aria-label={
          groupUnreadRoomCount > 0
            ? `Gruppen (${groupUnreadRoomCount} mit neuen Nachrichten)`
            : "Gruppen"
        }
        onClick={() => {
          setTab("groups");
          if (!isWideLayout) setSelectedRoomId(null);
        }}
      >
        <span className="tabbar-icon-wrap">
          <Users size={20} />
          {groupUnreadRoomCount > 0 && (
            <span className="tabbar-badge" aria-hidden="true">
              {formatBadgeCount(groupUnreadRoomCount)}
            </span>
          )}
        </span>
        <span>Gruppen</span>
      </button>

      <button
        type="button"
        className={`tabbar-item ${tab === "routines" ? "active" : ""}`}
        onClick={() => setTab("routines")}
      >
        <CalendarClock size={20} />
        <span>Routinen</span>
      </button>
    </nav>
  );

  return (
    <div className={`app-shell ${useSplitLayout ? "wide-split" : ""}`}>
      {currentApproval && (
        <ApprovalCard
          key={currentApproval.id}
          approval={currentApproval}
          visual={getBotVisual(
            profiles.find((p) => p.name === currentApproval.bot) || {
              name: currentApproval.bot,
              display_name: currentApproval.bot,
              bot_title: currentApproval.bot,
              description: "",
              model: null,
            }
          )}
          avatarUrl={avatars[currentApproval.bot]}
          more={openApprovals.length - 1}
          busy={approvalBusy}
          error={approvalError}
          onDecide={(decision) => void handleDecideApproval(currentApproval, decision)}
        />
      )}
      {newMsgToast && !currentApproval && (
        <div className="new-msg-toast" role="status" aria-live="polite">
          <button
            type="button"
            className="new-msg-toast-main"
            onClick={() => {
              const target = newMsgToast.botName;
              dismissNewMsgToast();
              closeAllOverlays();
              setTab("bots");
              handleSelectBot(target || null);
            }}
          >
            <BotAvatar
              visual={getBotVisual(
                profiles.find((p) => p.name === newMsgToast.botName) || {
                  name: newMsgToast.botName,
                  display_name: newMsgToast.botLabel,
                  bot_title: newMsgToast.botLabel,
                  description: "",
                  model: null,
                }
              )}
              imageUrl={avatars[newMsgToast.botName]}
              size="sm"
            />
            <div className="new-msg-toast-body">
              <div className="new-msg-toast-title">
                <span className="unread-dot-inline" aria-hidden="true" />
                <span>{newMsgToast.botLabel}</span>
                <span className="new-msg-toast-tag">Neue Nachricht</span>
              </div>
              <div className="new-msg-toast-preview">{newMsgToast.preview}</div>
            </div>
          </button>
          <button
            type="button"
            className="new-msg-toast-close"
            aria-label="Hinweis schließen"
            onClick={dismissNewMsgToast}
          >
            <X size={16} />
          </button>
        </div>
      )}

      {useSplitGroupsLayout ? (
        <div className="desktop-split">
          <aside className="desktop-sidebar">
            {renderTopbar()}
            <div className="desktop-sidebar-scroll">
              <Suspense fallback={<div className="empty-state"><p>Lade Gruppen…</p></div>}>
                <GroupsView
                  profiles={publicProfiles}
                  avatars={avatars}
                  unreadByGroup={unreadByGroup}
                  wsState={wsState}
                  selectedRoomId={selectedRoomId}
                  onSelectRoom={handleSelectRoom}
                  onMarkGroupRead={markGroupRead}
                  layoutMode="list-only"
                />
              </Suspense>
            </div>
            <div className="desktop-sidebar-dock">{renderTabbar(true)}</div>
          </aside>
          <section className="desktop-main">
            <Suspense fallback={<div className="empty-state"><p>Lade Gruppe…</p></div>}>
              <GroupsView
                profiles={publicProfiles}
                avatars={avatars}
                unreadByGroup={unreadByGroup}
                wsState={wsState}
                selectedRoomId={selectedRoomId}
                onSelectRoom={handleSelectRoom}
                onMarkGroupRead={markGroupRead}
                layoutMode="chat-only"
              />
            </Suspense>
          </section>
        </div>
      ) : useSplitBotsLayout ? (
        <div className="desktop-split">
          <aside className="desktop-sidebar">
            {renderTopbar()}
            <div className="desktop-sidebar-scroll">
              <BotsView
                archiveAccount={accountKey(user)}
                {...searchProps}
                profiles={profiles}
                avatars={avatars}
                recentByProfile={recentByProfile}
                unreadByBot={unreadByBot}
                otherUnreadCount={otherPublicBotUnreadTotal}
                pushPreferences={pushPreferences}
                hiddenProfiles={hiddenProfiles}
                privateProfileNames={privateProfileNames}
                autoHandoverEnabled={autoHandoverStatus?.enabled ?? true}
                loading={profilesLoading}
                error={profilesError}
                wsState={wsState}
                selectedBotName={selectedBotName}
                layoutMode="list-only"
                openCreateTrigger={createBotTrigger}
                createAsPrivate={createPrivateMode}
                onConsumeCreateTrigger={consumeCreateTrigger}
                onSelectBot={handleSelectBot}
                onOpenBotSession={(target) => {
                  handleSelectBot(target.botName);
                  setPushTargetSession({ ...target, nonce: Date.now() });
                }}
                onMarkBotRead={markBotRead}
                onMarkAllBotsRead={markAllBotsRead}
                onRegisterSession={registerBotSession}
                onToggleBotPush={handleToggleBotPush}
                onRefreshProfiles={() => loadProfiles()}
                onAvatarChange={handleAvatarChange}
                onToggleHideProfile={handleToggleHideProfile}
                onToggleBotPrivate={handleToggleBotPrivate}
                onOpenPrivateVault={() => setShowVaultSheet(true)}
                onOpenConnectors={() => setTab("connectors")}
              />
            </div>
            <div className="desktop-sidebar-dock">{renderTabbar(true)}</div>
          </aside>
          <section className="desktop-main">
            <BotsView
              archiveAccount={accountKey(user)}
              profiles={profiles}
              avatars={avatars}
              recentByProfile={recentByProfile}
              unreadByBot={unreadByBot}
              otherUnreadCount={otherPublicBotUnreadTotal}
              pushPreferences={pushPreferences}
              hiddenProfiles={hiddenProfiles}
              privateProfileNames={privateProfileNames}
              autoHandoverEnabled={autoHandoverStatus?.enabled ?? true}
              loading={profilesLoading}
              error={profilesError}
              wsState={wsState}
              selectedBotName={selectedBotName}
              layoutMode="chat-only"
              draftPrefill={draftPrefill}
              pushTargetSession={pushTargetSession}
              onConsumePushTargetSession={() => setPushTargetSession(null)}
              onConsumeDraftPrefill={() => setDraftPrefill(null)}
              onForwardToBot={handleForwardToBot}
              onSelectBot={handleSelectBot}
              onMarkBotRead={markBotRead}
              onMarkAllBotsRead={markAllBotsRead}
              onRegisterSession={registerBotSession}
              onToggleBotPush={handleToggleBotPush}
              onRefreshProfiles={() => loadProfiles()}
              onAvatarChange={handleAvatarChange}
              onToggleHideProfile={handleToggleHideProfile}
              onToggleBotPrivate={handleToggleBotPrivate}
              onOpenPrivateVault={() => setShowVaultSheet(true)}
              onOpenConnectors={() => setTab("connectors")}
            />
          </section>
        </div>
      ) : (
        <>
          {!inFullscreenChat && renderTopbar()}

          {inFullscreenChat ? (
            tab === "bots" ? (
              <BotsView
                archiveAccount={accountKey(user)}
                profiles={profiles}
                avatars={avatars}
                recentByProfile={recentByProfile}
                unreadByBot={unreadByBot}
                otherUnreadCount={otherPublicBotUnreadTotal}
                pushPreferences={pushPreferences}
                hiddenProfiles={hiddenProfiles}
                privateProfileNames={privateProfileNames}
                autoHandoverEnabled={autoHandoverStatus?.enabled ?? true}
                loading={profilesLoading}
                error={profilesError}
                wsState={wsState}
                selectedBotName={selectedBotName}
                draftPrefill={draftPrefill}
                pushTargetSession={pushTargetSession}
                onConsumePushTargetSession={() => setPushTargetSession(null)}
                onConsumeDraftPrefill={() => setDraftPrefill(null)}
                onForwardToBot={handleForwardToBot}
                openCreateTrigger={createBotTrigger}
                createAsPrivate={createPrivateMode}
                onConsumeCreateTrigger={consumeCreateTrigger}
                onSelectBot={handleSelectBot}
                onOpenBotSession={(target) => {
                  handleSelectBot(target.botName);
                  setPushTargetSession({ ...target, nonce: Date.now() });
                }}
                onMarkBotRead={markBotRead}
                onMarkAllBotsRead={markAllBotsRead}
                onRegisterSession={registerBotSession}
                onToggleBotPush={handleToggleBotPush}
                onRefreshProfiles={() => loadProfiles()}
                onAvatarChange={handleAvatarChange}
                onToggleHideProfile={handleToggleHideProfile}
                onToggleBotPrivate={handleToggleBotPrivate}
                onOpenPrivateVault={() => setShowVaultSheet(true)}
                onOpenConnectors={() => {
                  setSelectedBotName(null);
                  setTab("connectors");
                }}
              />
            ) : (
              <Suspense fallback={<div className="empty-state"><p>Lade Gruppe…</p></div>}>
                <GroupsView
                  profiles={publicProfiles}
                  avatars={avatars}
                  unreadByGroup={unreadByGroup}
                  wsState={wsState}
                  selectedRoomId={selectedRoomId}
                  onSelectRoom={handleSelectRoom}
                  onMarkGroupRead={markGroupRead}
                />
              </Suspense>
            )
          ) : (
            <main className="main-scroll">
              {tab==="today" && <Suspense fallback={<p role="status">Übersicht lädt…</p>}>
                <Today profiles={visibleProfiles} avatars={avatars}
                  unread={publicUnreadBotTotal}
                  approvals={openApprovals.filter(a=>publicProfiles.some(p=>p.name===a.bot)&&!hiddenProfiles.includes(a.bot))}
                  review={setReviewId}
                  searchAll={(term)=>{setSearchTransfer(term);setTab("bots");handleSelectBot(null);}}
                  openBot={(name)=>{setTab("bots");handleSelectBot(name);}}
                  openBrowser={(name)=>{setBrowserOpenFor(name);setTab("bots");handleSelectBot(name);}}
                  actions={{
                    Aufgaben:()=>setShowTasks(true),
                    Briefings:()=>setShowPagesArchive(true), Verbrauch:()=>setShowUsage(true),
                    Einstellungen:()=>setShowAccountSheet(true), Pakete:()=>setShowPackages(true),
                    Lesezeichen:()=>setShowBookmarks(true), Dateien:()=>setShowSharedFiles(true),
                    Connectoren:()=>setTab("connectors"), Gruppen:()=>setTab("groups"),
                    Routinen:()=>setTab("routines"), Feed:()=>setTab("feed"), Bots:()=>{setTab("bots");handleSelectBot(null);},
                    "KI-Anbieter":()=>setShowAiProviders(true), Tresor:()=>setShowCredentialVault(true),
                    "Chat-Hintergründe":()=>setShowBgGen(true)
                  }}/>
              </Suspense>}
              {tab === "bots" && (
                <BotsView
                  archiveAccount={accountKey(user)}
                  {...searchProps}
                  profiles={profiles}
                  avatars={avatars}
                  recentByProfile={recentByProfile}
                  unreadByBot={unreadByBot}
                  otherUnreadCount={otherPublicBotUnreadTotal}
                  pushPreferences={pushPreferences}
                  hiddenProfiles={hiddenProfiles}
                  privateProfileNames={privateProfileNames}
                  autoHandoverEnabled={autoHandoverStatus?.enabled ?? true}
                  loading={profilesLoading}
                  error={profilesError}
                  wsState={wsState}
                  selectedBotName={selectedBotName}
                  draftPrefill={draftPrefill}
                  pushTargetSession={pushTargetSession}
                  onConsumePushTargetSession={() => setPushTargetSession(null)}
                  onConsumeDraftPrefill={() => setDraftPrefill(null)}
                  onForwardToBot={handleForwardToBot}
                  openCreateTrigger={createBotTrigger}
                  createAsPrivate={createPrivateMode}
                  onConsumeCreateTrigger={consumeCreateTrigger}
                  onSelectBot={handleSelectBot}
                  onOpenBotSession={(target) => {
                    handleSelectBot(target.botName);
                    setPushTargetSession({ ...target, nonce: Date.now() });
                  }}
                  onMarkBotRead={markBotRead}
                  onMarkAllBotsRead={markAllBotsRead}
                  onRegisterSession={registerBotSession}
                  onToggleBotPush={handleToggleBotPush}
                  onRefreshProfiles={() => loadProfiles()}
                  onAvatarChange={handleAvatarChange}
                  onToggleHideProfile={handleToggleHideProfile}
                  onToggleBotPrivate={handleToggleBotPrivate}
                  onOpenPrivateVault={() => setShowVaultSheet(true)}
                  onOpenConnectors={() => setTab("connectors")}
                />
              )}
              {tab === "feed" && (
                <Suspense fallback={<div className="empty-state"><p>Lade Feed…</p></div>}>
                  <FeedView
                    profiles={publicProfiles}
                    onStartBotWithPrompt={handleForwardToBot}
                    onFeedUnreadChange={setFeedUnreadCount}
                  />
                </Suspense>
              )}
              {tab === "groups" && (
                <Suspense fallback={<div className="empty-state"><p>Lade Gruppen…</p></div>}>
                  <GroupsView
                    profiles={publicProfiles}
                    avatars={avatars}
                    unreadByGroup={unreadByGroup}
                    wsState={wsState}
                    selectedRoomId={selectedRoomId}
                    onSelectRoom={handleSelectRoom}
                    onMarkGroupRead={markGroupRead}
                  />
                </Suspense>
              )}
              {tab === "routines" && (
                <Suspense fallback={<div className="empty-state"><p>Lade Routinen…</p></div>}>
                  <RoutinesView initialSearch={routineSearch} profiles={routineSearch ? visibleProfiles : publicProfiles} avatars={avatars} />
                </Suspense>
              )}
              {tab === "connectors" && (
                <Suspense fallback={<div className="empty-state"><p>Lade Connectoren…</p></div>}>
                  <ConnectorsView
                    profiles={publicProfiles}
                    avatars={avatars}
                    wsState={wsState}
                    onOpenBotChat={(name) => {
                      setTab("bots");
                      handleSelectBot(name);
                    }}
                  />
                </Suspense>
              )}
            </main>
          )}

          {!inFullscreenChat && renderTabbar(false)}
        </>
      )}

      {showHubMenu && (
        <div
          className="hub-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Zentrale"
          onClick={() => setShowHubMenu(false)}
        >
          <div className="hub-panel" onClick={(e) => e.stopPropagation()}>
            <div className="hub-panel-head">
              <h2>Zentrale</h2>
              <button
                type="button"
                className="icon-btn ghost sm"
                aria-label="Schließen"
                onClick={() => setShowHubMenu(false)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="hub-grid">
              <button
                type="button"
                className="hub-tile tone-indigo"
                onClick={() => {
                  setShowHubMenu(false);
                  setShowPagesArchive(true);
                }}
              >
                <span className="hub-tile-icon"><FileText size={20} /></span>
                <span className="hub-tile-label">Briefings</span>
                <span className="hub-tile-sub">Zeitung & Seiten</span>
              </button>
              <button
                type="button"
                className="hub-tile tone-amber"
                onClick={() => {
                  setShowHubMenu(false);
                  setShowPackages(true);
                }}
              >
                <span className="hub-tile-icon"><Package size={20} /></span>
                <span className="hub-tile-label">Pakete</span>
                <span className="hub-tile-sub">Sendungen</span>
              </button>
              <button
                type="button"
                className="hub-tile tone-emerald"
                onClick={() => {
                  setShowHubMenu(false);
                  setShowTasks(true);
                }}
              >
                <span className="hub-tile-icon"><ListChecks size={20} /></span>
                <span className="hub-tile-label">Aufgaben</span>
                <span className="hub-tile-sub">Listen & To-dos</span>
              </button>
              <button
                type="button"
                className="hub-tile tone-rose"
                onClick={() => {
                  setShowHubMenu(false);
                  setShowBookmarks(true);
                }}
              >
                <span className="hub-tile-icon"><Bookmark size={20} /></span>
                <span className="hub-tile-label">Gemerkt</span>
                <span className="hub-tile-sub">Gespeichertes</span>
              </button>
              <button
                type="button"
                className="hub-tile tone-sky"
                onClick={() => {
                  setShowHubMenu(false);
                  setShowSharedFiles(true);
                }}
              >
                <span className="hub-tile-icon"><FolderOpen size={20} /></span>
                <span className="hub-tile-label">Ordner</span>
                <span className="hub-tile-sub">Geteilte Dateien</span>
              </button>
              <button
                type="button"
                className="hub-tile tone-violet"
                onClick={() => {
                  setShowHubMenu(false);
                  setSelectedBotName(null);
                  setSelectedRoomId(null);
                  setTab("connectors");
                }}
              >
                <span className="hub-tile-icon"><Plug size={20} /></span>
                <span className="hub-tile-label">Connectoren</span>
                <span className="hub-tile-sub">Dienste & APIs</span>
              </button>
            </div>
          </div>
        </div>
      )}

      <Sheet open={showAccountSheet} onClose={() => setShowAccountSheet(false)}>
        <div className="sheet-header">
          <h2 className="sheet-title">Konto &amp; Verbindung</h2>
          <button
            type="button"
            className="icon-btn ghost"
            aria-label="Schließen"
            onClick={() => setShowAccountSheet(false)}
          >
            <X size={20} />
          </button>
        </div>

        <div className="account-head">
          <span className="account-initial">{(user?.display_name || user?.user_id || "H").slice(0, 1)}</span>
          <div>
            <div className="account-name">{user?.display_name || user?.user_id || "Angemeldet"}</div>
            <div className="account-sub">
              <span className={`account-dot${wsState === "connected" ? "" : " off"}`} />
              {wsState === "connected" ? "Verbunden" : wsState} · {profiles.length} Bots
              {status ? ` · Hermes v${status.version}` : ""}
            </div>
          </div>
        </div>

        <UiGroup title="Einstellungen">
        {showAccountSheet && <Suspense fallback={null}><TodayOptions providers={cachedModelProviders} profiles={visibleProfiles}/></Suspense>}
        <SettingsSection
          icon={<ShieldCheck size={17} />}
          title="System & Gesundheit"
          status={
            checkResult
              ? checkResult.some((c) => c.status === "fail")
                ? `${checkResult.filter((c) => c.status === "fail").length} Fehler`
                : checkResult.some((c) => c.status === "warn")
                  ? `${checkResult.filter((c) => c.status === "warn").length} Hinweis${checkResult.filter((c) => c.status === "warn").length === 1 ? "" : "e"}`
                  : "Alles ok"
              : checkBusy
                ? "Prüfe…"
                : undefined
          }
          statusTone={
            checkResult
              ? checkResult.some((c) => c.status === "fail")
                ? "warn"
                : checkResult.every((c) => c.status === "ok")
                  ? "ok"
                  : "warn"
              : ""
          }
        >
          <button
            type="button"
            className="btn sm"
            disabled={checkBusy}
            onClick={() => {
              setCheckBusy(true);
              void fetchSelfCheck()
                .then((r) => setCheckResult(r.checks))
                .catch(() => setCheckResult([{ name: "Systemcheck", status: "fail", detail: "konnte nicht ausgeführt werden" }]))
                .finally(() => setCheckBusy(false));
            }}
          >
            {checkBusy ? "Prüfe…" : "Jetzt prüfen"}
          </button>
          <button
            type="button"
            className="btn sm"
            style={{ marginLeft: 8 }}
            disabled={backupBusy}
            onClick={() => {
              setBackupBusy(true);
              void runBackupNow()
                .then(setBackupInfo)
                .catch(() => setBackupInfo({ at: Date.now(), file: null, bytes: null, ok: false, error: "nicht erreichbar", count: 0 }))
                .finally(() => setBackupBusy(false));
            }}
          >
            {backupBusy ? "Sichere…" : "Backup jetzt"}
          </button>
          {backupInfo && (
            <p className="settings-hint" style={{ marginTop: 8, marginBottom: 0 }}>
              {backupInfo.ok
                ? `Backup fertig${backupInfo.entries ? " und lesbar geprüft" : ""} (${backupInfo.bytes ? Math.max(1, Math.round(backupInfo.bytes / 1024)) : 0} KB${backupInfo.entries ? `, ${backupInfo.entries} Einträge` : ""}, ${backupInfo.count} Stände aufbewahrt).`
                : `Backup fehlgeschlagen: ${backupInfo.error || "unbekannt"}`}
            </p>
          )}
          {checkResult && (
            <ul style={{ listStyle: "none", margin: "10px 0 0", padding: 0, display: "grid", gap: 4, fontSize: "0.78rem" }}>
              {checkResult.map((c) => (
                <li key={c.name}>
                  {c.status === "ok" ? "✅" : c.status === "warn" ? "⚠️" : "❌"} <strong>{c.name}</strong>
                  <span style={{ color: "var(--text-secondary)" }}> · {c.detail}</span>
                </li>
              ))}
            </ul>
          )}
        </SettingsSection>

        <SettingsSection icon={<RefreshCw size={17} />} title="Neuer Chat für alle Bots">
          <p className="settings-hint">Übernimmt die aktuell eingestellten Modelle. Alte Chats bleiben im Verlauf.</p>
          <button
            type="button"
            className="btn sm primary"
            disabled={freshBusy || wsState !== "connected"}
            onClick={() => {
              if (!window.confirm(`Für alle ${publicProfiles.length} Bots einen neuen Chat starten?`)) return;
              setFreshBusy(true);
              setFreshFeedback(null);
              void startFreshSessionsForAll(publicProfiles, () => false)
                .then((r) => {
                  const parts = [`${r.started.length} Bots haben einen neuen Chat.`];
                  if (r.skippedBusy.length) parts.push(`Übersprungen (arbeiten gerade): ${r.skippedBusy.join(", ")}.`);
                  if (r.failed.length) parts.push(`Fehlgeschlagen: ${r.failed.join(", ")}.`);
                  setFreshFeedback(parts.join(" "));
                  setSelectedBotName(null);
                })
                .catch((e) => setFreshFeedback(e instanceof Error ? e.message : "Fehlgeschlagen."))
                .finally(() => setFreshBusy(false));
            }}
          >
            <RefreshCw size={14} />
            {freshBusy ? "Bitte warten…" : "Alle Bots: neuer Chat"}
          </button>
          {freshFeedback && (
            <div style={{ marginTop: 8, fontSize: "0.76rem", color: "var(--accent-indigo)" }}>{freshFeedback}</div>
          )}
        </SettingsSection>

        <SettingsSection
          icon={<Volume2 size={17} />}
          title="Töne"
          status={soundPrefs.enabled ? (soundPrefs.volume === "soft" ? "Leise" : "Normal") : "Aus"}
          statusTone={soundPrefs.enabled ? "ok" : ""}
        >
          <p className="settings-hint">Ein sanfter Ton bei neuen Antworten, solange die App offen ist. Folgt dem Stumm-Schalter.</p>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, marginBottom: 12 }}>
            <span style={{ fontWeight: 600, fontSize: "0.88rem" }}>Töne</span>
            <button
              type="button"
              role="switch"
              aria-checked={soundPrefs.enabled}
              aria-label="Töne umschalten"
              className={`push-toggle-switch ${soundPrefs.enabled ? "on" : ""}`}
              onClick={() => {
                const next = { ...soundPrefs, enabled: !soundPrefs.enabled };
                setSoundPrefs(next);
                saveSoundPrefs(next);
              }}
            >
              <span className="push-toggle-knob" />
            </button>
          </div>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
            <div className="sound-seg" role="group" aria-label="Lautstärke">
              {(["soft", "normal"] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  className={soundPrefs.volume === v ? "on" : ""}
                  onClick={() => {
                    const next = { ...soundPrefs, volume: v };
                    setSoundPrefs(next);
                    saveSoundPrefs(next);
                    playReceiveSound(true);
                  }}
                >
                  {v === "soft" ? "Leise" : "Normal"}
                </button>
              ))}
            </div>
            <button type="button" className="btn sm" onClick={() => playReceiveSound(true)}>
              Anhören
            </button>
          </div>
        </SettingsSection>

        <SettingsSection
          icon={pushStatus?.subscribed ? <Bell size={17} /> : <BellOff size={17} />}
          title="Benachrichtigungen"
          status={pushStatus?.subscribed ? "Aktiv" : "Aus"}
          statusTone={pushStatus?.subscribed ? "ok" : ""}
        >
          {showAccountSheet && <Suspense fallback={null}><AlertOptions/></Suspense>}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button
              type="button"
              className={`btn sm ${pushStatus?.subscribed ? "" : "primary"}`}
              disabled={pushBusy}
              onClick={() => void handleTogglePush()}
            >
              {pushStatus?.subscribed ? <BellOff size={14} /> : <Bell size={14} />}
              {pushBusy
                ? "Bitte warten…"
                : pushStatus?.subscribed
                  ? "Deaktivieren"
                  : "Push aktivieren"}
            </button>
            {pushStatus?.subscribed && (
              <button
                type="button"
                className="btn sm"
                disabled={pushBusy}
                onClick={() => void handleTestPush()}
              >
                Test-Push senden
              </button>
            )}
          </div>
          {pushFeedback && (
            <div style={{ marginTop: 8, fontSize: "0.76rem", color: "var(--accent-indigo)" }}>
              {pushFeedback}
            </div>
          )}

          <div className="push-pref-section">
            <div className="push-pref-row master">
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: "0.84rem" }}>Alle Bots (Master-Schalter)</div>
                <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>
                  Neue öffentliche Bots sind automatisch an · private Bots pushen niemals
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={pushPreferences.globalEnabled}
                aria-label="Push für alle Bots umschalten"
                className={`push-toggle-switch ${pushPreferences.globalEnabled ? "on" : ""}`}
                onClick={() => void handleToggleGlobalPush(!pushPreferences.globalEnabled)}
              >
                <span className="push-toggle-knob" />
              </button>
            </div>

            <div className="push-pref-row">
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 600, fontSize: "0.84rem" }}>Text in Mitteilungen verbergen</div>
                <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>
                  Auf dem Sperrbildschirm steht nur „Neue Nachricht“
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={hidePushPreview}
                aria-label="Text in Mitteilungen verbergen"
                className={`push-toggle-switch ${hidePushPreview ? "on" : ""}`}
                onClick={() => {
                  const next = !hidePushPreview;
                  setHidePushPreview(next);
                  void updateServerUiPreferences({ hidePushPreview: next }).catch(() => setHidePushPreview(!next));
                }}
              >
                <span className="push-toggle-knob" />
              </button>
            </div>

            {publicProfiles.filter((p) => !hiddenProfiles.includes(p.name)).length > 0 && (
              <div className={`push-pref-list ${!pushPreferences.globalEnabled ? "dimmed" : ""}`}>
                {publicProfiles
                  .filter((p) => !hiddenProfiles.includes(p.name))
                  .map((p) => {
                    const vis = getBotVisual(p);
                    const enabled = !pushPreferences.disabledBots.includes(p.name);
                    return (
                      <div key={p.name} className="push-pref-row">
                        <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                          <BotAvatar visual={vis} imageUrl={avatars[p.name]} size="xs" />
                          <span className="push-pref-name">{vis.label}</span>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={enabled && pushPreferences.globalEnabled}
                          aria-label={`Push für ${vis.label} umschalten`}
                          disabled={!pushPreferences.globalEnabled}
                          className={`push-toggle-switch ${enabled && pushPreferences.globalEnabled ? "on" : ""}`}
                          onClick={() => void handleToggleBotPush(p.name, !enabled)}
                        >
                          <span className="push-toggle-knob" />
                        </button>
                      </div>
                    );
                  })}
              </div>
            )}
          </div>
        </SettingsSection>

        <SettingsSection
          icon={<ShieldCheck size={17} style={{ color: autoApproveSafe ? "var(--status-ok)" : undefined }} />}
          title="Sicherheitsfreigaben"
          status={autoApproveSafe ? "Auto (sicher)" : "Manuell"}
          statusTone={autoApproveSafe ? "ok" : ""}
        >
          <p className="settings-hint">
            {autoApproveSafe
              ? "Normales wird automatisch erlaubt. Bei Mails, Löschen und Systemdateien fragt der Bot nach."
              : "Jede geschützte Aktion bestätigst du einzeln im Chat."}
          </p>
          <button
            type="button"
            className={`btn sm ${autoApproveSafe ? "" : "primary"}`}
            onClick={() => {
              const next = !autoApproveSafe;
              setAutoApproveSafe(next);
              saveAutoApproveSafe(next);
            }}
          >
            {autoApproveSafe ? "Auf manuell umstellen" : "Automatisch aktivieren (außer Mails & Löschen)"}
          </button>
          <div style={{ marginTop: 12, fontWeight: 700, fontSize: "0.82rem" }}>Eigene Regeln</div>
          <p className="settings-hint">Enthält eine Anfrage den Text, wird sie immer erlaubt oder immer nachgefragt. „Fragen“ gewinnt immer.</p>
          {approvalRules.filter((r) => !r.profile || !privateProfileNames.includes(r.profile)).map((r) => (
            <div key={r.id} style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6, fontSize: "0.8rem" }}>
              <span className={`pill ${r.action === "allow" ? "ok" : ""}`}>{r.action === "allow" ? "Erlauben" : "Fragen"}</span>
              <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {r.match}
                {r.profile ? ` · ${r.profile}` : ""}
              </span>
              <button
                type="button"
                className="icon-btn ghost"
                aria-label="Regel löschen"
                onClick={() => updateApprovalRules(approvalRules.filter((x) => x.id !== r.id))}
              >
                <X size={16} />
              </button>
            </div>
          ))}
          <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
            <input
              className="input"
              value={ruleText}
              onChange={(e) => setRuleText(e.target.value)}
              placeholder="Suchtext, z. B. docker ps"
              style={{ flex: "1 1 160px", minWidth: 0, fontSize: 16 }}
            />
            <select
              className="select"
              value={ruleProfile}
              onChange={(e) => setRuleProfile(e.target.value)}
              style={{ flex: "1 1 110px", minWidth: 0, fontSize: 16 }}
            >
              <option value="">Alle Bots</option>
              {publicProfiles.map((p) => (
                <option key={p.name} value={p.name}>
                  {p.name}
                </option>
              ))}
            </select>
            <select
              className="select"
              value={ruleAction}
              onChange={(e) => setRuleAction(e.target.value as ApprovalRule["action"])}
              style={{ flex: "0 1 auto", fontSize: 16 }}
            >
              <option value="allow">Erlauben</option>
              <option value="ask">Fragen</option>
            </select>
            <button
              type="button"
              className="btn sm primary"
              style={{ flexShrink: 0 }}
              disabled={!ruleText.trim()}
              onClick={() => {
                updateApprovalRules([
                  ...approvalRules,
                  {
                    id: `r-${Date.now()}`,
                    match: ruleText.trim().slice(0, 80),
                    action: ruleAction,
                    ...(ruleProfile ? { profile: ruleProfile } : {}),
                  },
                ]);
                setRuleText("");
              }}
            >
              Neu
            </button>
          </div>
          {approvalHistory.length > 0 && (
            <div style={{ marginTop: 14 }}>
              <div style={{ fontWeight: 700, fontSize: "0.82rem", marginBottom: 6 }}>
                Letzte Freigaben
              </div>
              {approvalHistory.filter((item) => !privateProfileNames.includes(item.bot)).map((item) => (
                <div
                  key={item.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    marginBottom: 6,
                    fontSize: "0.78rem",
                    color: "var(--text-secondary)",
                  }}
                >
                  <span aria-hidden="true">{item.status === "approved" ? "✅" : "❌"}</span>
                  <span
                    style={{
                      flex: 1,
                      minWidth: 0,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                      color: "var(--text-primary)",
                    }}
                  >
                    {item.title}
                  </span>
                  <span style={{ fontSize: "0.72rem", flexShrink: 0 }}>{item.bot}</span>
                </div>
              ))}
            </div>
          )}
        </SettingsSection>
        <SettingsSection
          icon={<RefreshCw size={17} />}
          title="Auto-Übergabe (Nachts)"
          status={
            autoHandoverStatus?.enabled === false
              ? "Aus"
              : `Aktiv · ${String(autoHandoverStatus?.hour ?? 4).padStart(2, "0")}:00`
          }
          statusTone={autoHandoverStatus?.enabled === false ? "" : "ok"}
        >
          <label className="push-toggle-row" style={{ marginBottom: 8 }}>
            <div>
              <strong>Lange Chats nachts erneuern</strong>
              <p className="muted" style={{ margin: "2px 0 0", fontSize: "0.78rem" }}>
                Fasst ruhende Chats ab {autoHandoverStatus?.minMessages ?? 500} Nachrichten um{" "}
                {String(autoHandoverStatus?.hour ?? 4).padStart(2, "0")}:00 Uhr zusammen und startet
                einen frischen Chat. Überspringt private Bots, offene Rückfragen und Freigaben.
              </p>
            </div>
            <input
              type="checkbox"
              checked={autoHandoverStatus?.enabled ?? true}
              onChange={(e) => {
                const next = e.target.checked;
                setAutoHandoverStatus((prev) => (prev ? { ...prev, enabled: next } : null));
                void setAutoHandoverEnabled(next)
                  .then(setAutoHandoverStatus)
                  .catch(() => {
                    setAutoHandoverStatus((prev) => (prev ? { ...prev, enabled: !next } : null));
                  });
              }}
            />
          </label>
          {autoHandoverStatus && autoHandoverStatus.history?.length > 0 && (
            <div style={{ marginTop: 10 }}>
              <div style={{ fontWeight: 700, fontSize: "0.82rem", marginBottom: 6 }}>
                Letzte Übergaben
              </div>
              {autoHandoverStatus.history.slice(0, 5).map((ev) => (
                <div
                  key={`${ev.at}-${ev.bot}`}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    marginBottom: 5,
                    fontSize: "0.78rem",
                    color: "var(--text-secondary)",
                  }}
                >
                  <span aria-hidden="true">{ev.ok ? "✅" : "⚠️"}</span>
                  <span style={{ flex: 1, color: "var(--text-primary)" }}>
                    {ev.bot} ({ev.messageCount} Nachr.)
                  </span>
                  <span style={{ fontSize: "0.72rem" }}>
                    {new Date(ev.at).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" })}
                  </span>
                </div>
              ))}
            </div>
          )}
        </SettingsSection>
        <SettingsSection
          icon={<Sparkles size={17} />}
          title="Smarte Modell-Zuweisung"
          status={
            smartOptimizationDiff.length > 0
              ? `${smartOptimizationDiff.length} offen`
              : autoUpgradeModels
                ? "Auto"
                : "Aktuell"
          }
          statusTone={smartOptimizationDiff.length > 0 ? "warn" : autoUpgradeModels ? "ok" : ""}
        >
          <div style={{ marginBottom: 12 }}>
            <div style={{ fontSize: "0.78rem", fontWeight: 700, marginBottom: 6 }}>
              Strategie für Bot-Modelle
            </div>
            <div className="chip-row" style={{ marginBottom: 6 }} role="radiogroup" aria-label="Strategie für Bot-Modelle">
              {SMART_MODEL_STRATEGIES.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  role="radio"
                  aria-checked={smartModelStrategy === s.id}
                  className={`chip ${smartModelStrategy === s.id ? "selected" : ""}`}
                  onClick={() => {
                    setSmartModelStrategy(s.id);
                    saveSmartModelStrategy(s.id);
                    setModelUpgradeNote(null);
                  }}
                >
                  {s.label}
                </button>
              ))}
            </div>
            <p className="muted" style={{ margin: "0 0 8px", fontSize: "0.76rem", lineHeight: 1.4 }}>
              {(SMART_MODEL_STRATEGIES.find((s) => s.id === smartModelStrategy) || SMART_MODEL_STRATEGIES[0]).description}
            </p>
            {smartOptimizationDiff.length > 0 ? (
              <div style={{ marginTop: 6, padding: "8px 10px", borderRadius: 10, background: "rgba(255,255,255,0.03)", border: "1px solid var(--border-subtle)" }}>
                <div style={{ fontSize: "0.76rem", color: "var(--text-secondary)", marginBottom: 8 }}>
                  {smartOptimizationDiff.map((u) => (
                    <div key={u.profileName} style={{ marginBottom: 3 }}>
                      <strong>{u.displayName}</strong>: {u.currentModel} →{" "}
                      <span style={{ color: "var(--accent-send)" }}>{u.recommendation.model}</span>
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  className="btn sm primary"
                  disabled={applyingModelUpgrades}
                  onClick={() => void applyDetectedModelUpgrades(smartOptimizationDiff)}
                >
                  {applyingModelUpgrades
                    ? "Optimiere Bots…"
                    : `${smartOptimizationDiff.length} Bot${smartOptimizationDiff.length === 1 ? "" : "s"} nach „${(SMART_MODEL_STRATEGIES.find((s) => s.id === smartModelStrategy) || SMART_MODEL_STRATEGIES[0]).label}“ umstellen`}
                </button>
              </div>
            ) : cachedModelProviders.length > 0 ? (
              <p className="muted" style={{ margin: 0, fontSize: "0.76rem", color: "var(--status-ok)" }}>
                ✅ Alle Bots sind bereits optimal nach „{(SMART_MODEL_STRATEGIES.find((s) => s.id === smartModelStrategy) || SMART_MODEL_STRATEGIES[0]).label}“ eingestellt.
              </p>
            ) : null}
          </div>

          <label className="push-toggle-row" style={{ marginBottom: 8 }}>
            <div>
              <strong>Neue Modelle automatisch verteilen</strong>
              <p className="muted" style={{ margin: "2px 0 0", fontSize: "0.78rem" }}>
                Erkennt neuere Modell-Versionen im Live-Katalog und verteilt sie automatisch passend zu deiner gewählten Strategie.
              </p>
            </div>
            <input
              type="checkbox"
              checked={autoUpgradeModels}
              onChange={(e) => {
                const next = e.target.checked;
                setAutoUpgradeModels(next);
                try {
                  localStorage.setItem("hp.autoUpgradeModels", next ? "1" : "0");
                } catch {
                  // ignore
                }
                if (next && modelUpgrades.length > 0) {
                  void applyDetectedModelUpgrades(modelUpgrades);
                }
              }}
            />
          </label>
          {modelUpgradeNote && (
            <p className="muted" style={{ margin: "8px 0 0", fontSize: "0.78rem", color: "var(--status-ok)" }}>
              ✅ {modelUpgradeNote}
            </p>
          )}
        </SettingsSection>
        </UiGroup>

        <UiGroup title="Verbindungen">
          <UiRow
            icon={<Cpu size={18} />}
            label="KI-Anbieter & API-Keys"
            onClick={() => {
              setShowAccountSheet(false);
              setShowAiProviders(true);
            }}
          />
          <UiRow
            icon={<CreditCard size={18} />}
            label="Tresor"
            value="Karten, Adressen, Logins"
            onClick={() => {
              setShowAccountSheet(false);
              setShowCredentialVault(true);
            }}
          />
          <UiRow
            icon={<Lock size={18} />}
            label="Privater Bereich"
            onClick={() => {
              setShowAccountSheet(false);
              setShowVaultSheet(true);
            }}
          />
        </UiGroup>

        <UiGroup title="App">
          <UiRow
            icon={<Sparkles size={18} />}
            label="iOS Kurzbefehle & Siri"
            value={shortcutConfig ? "Verbergen" : "Einrichten"}
            onClick={() => {
              if (shortcutConfig) {
                setShortcutConfig(null);
              } else {
                void fetchShortcutConfig().then(setShortcutConfig).catch(() => null);
              }
            }}
          />
          {shortcutConfig && (
            <UiRowExtra>
              <div style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: "0.76rem" }}>
                <div style={{ color: "var(--text-muted)" }}>
                  POST-URL: <code>{`${window.location.origin}${shortcutConfig.endpoint}`}</code>
                </div>
                <div style={{ color: "var(--text-muted)" }}>
                  Body (JSON): <code>{`{"bot":"nova-chief","text":"Kurzes Tages-Update"}`}</code>
                </div>
                <div style={{ display: "flex", gap: 6, marginTop: 2 }}>
                  <button
                    type="button"
                    className="btn sm primary"
                    onClick={() => {
                      void navigator.clipboard?.writeText(`Bearer ${shortcutConfig.token}`).then(() => {
                        setShortcutCopied(true);
                        window.setTimeout(() => setShortcutCopied(false), 1800);
                      });
                    }}
                  >
                    {shortcutCopied ? <Check size={13} /> : <Copy size={13} />}
                    {shortcutCopied ? "Kopiert" : "Auth-Header kopieren"}
                  </button>
                  <button
                    type="button"
                    className="btn sm"
                    onClick={() => {
                      void rotateShortcutTokenApi()
                        .then((r) => setShortcutConfig((prev) => (prev ? { ...prev, token: r.token } : null)))
                        .catch(() => null);
                    }}
                  >
                    <RefreshCw size={13} /> Neu erzeugen
                  </button>
                </div>
              </div>
            </UiRowExtra>
          )}
          <UiRow
            icon={<Sparkles size={18} />}
            label="Chat-Hintergründe"
            value={chatBgVersion ? "Eigenes Bild" : "Standard"}
            onClick={() => {
              setShowAccountSheet(false);
              setShowBgGen(true);
            }}
          />
          <UiRow
            icon={<BarChart3 size={18} />}
            label="Verbrauch"
            value="je Bot"
            onClick={() => {
              setShowAccountSheet(false);
              setShowUsage(true);
            }}
          />
          <UiRow
            icon={<RefreshCw size={18} />}
            label={`Version v${updateStatus?.currentVersion || __APP_VERSION__}`}
            value={
              checkingUpdate
                ? "Prüfe…"
                : updateStatus?.updateAvailable
                  ? `Update v${updateStatus.latestVersion}`
                  : updateStatus
                    ? "Aktuell"
                    : "Prüfen"
            }
            chevron={false}
            onClick={() => {
              setCheckingUpdate(true);
              void fetchAppUpdateStatus(true)
                .then(setUpdateStatus)
                .finally(() => setCheckingUpdate(false));
            }}
          />
          {updateStatus?.updateAvailable && (
            <UiRowExtra>
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <a href={updateStatus.releaseUrl} target="_blank" rel="noopener noreferrer" className="btn sm primary">
                  Release ansehen
                </a>
                <code style={{ fontSize: "0.74rem" }}>{updateStatus.updateCommand}</code>
              </div>
            </UiRowExtra>
          )}
          {hiddenProfiles.length > 0 && (
            <UiRow
              icon={<Users size={18} />}
              label="Ausgeblendete Bots anzeigen"
              value={String(hiddenProfiles.length)}
              onClick={() => {
                setHiddenProfiles([]);
                try {
                  localStorage.removeItem("hermes-pocket.hiddenProfiles");
                } catch {
                  // ignore
                }
                void updateServerUiPreferences({ hiddenProfiles: [] }).catch(() => undefined);
              }}
            />
          )}
        </UiGroup>

        <UiGroup>
          <UiRow
            icon={<LogOut size={18} />}
            label={loggingOut ? "Wird abgemeldet…" : "Von Hermes abmelden"}
            tone="danger"
            chevron={false}
            onClick={loggingOut ? undefined : () => void handleLogout()}
          />
        </UiGroup>

        <p className="settings-footnote" style={{ marginTop: 18 }}>
          <Smartphone size={13} style={{ verticalAlign: "-2px", marginRight: 4 }} />
          Tipp: In Safari „Teilen → Zum Home-Bildschirm“ für den Vollbildmodus.
        </p>
      </Sheet>

      {showVaultSheet && (
        <Suspense fallback={null}>
          <PrivateVaultSheet
            open={showVaultSheet}
            ready={prefsReady || hasVaultPin()}
            unlocked={vaultUnlocked}
            privateProfiles={privateProfiles}
            regularProfiles={publicProfiles.filter((p) => !p.is_default && p.name !== "default")}
            avatars={avatars}
            unreadByBot={unreadByBot}
            onUnlocked={() => {
              setVaultUnlocked(true);
              // asked for by a link, a push or a bookmark: continue straight to that chat
              if (lockedBotName) setShowVaultSheet(false);
            }}
            onLock={() => {
              setVaultUnlocked(false);
              clearPrefetchedChats();
              if (selectedBotName && privateProfileNames.includes(selectedBotName)) {
                setSelectedBotName(null);
              }
            }}
            onOpenPrivateBot={(name) => {
              setTab("bots");
              handleSelectBot(name);
            }}
            onToggleBotPrivate={handleToggleBotPrivate}
            onCreatePrivateBot={() => {
              setTab("bots");
              setSelectedBotName(null);
              setCreatePrivateMode(true);
              setCreateBotTrigger((n) => n + 1);
            }}
            onClose={() => setShowVaultSheet(false)}
          />
        </Suspense>
      )}

      {showCredentialVault && (
        <Suspense fallback={null}>
          <CredentialVaultSheet
            open={showCredentialVault}
            wsState={wsState}
            publicProfiles={publicProfiles}
            onClose={() => setShowCredentialVault(false)}
          />
        </Suspense>
      )}

      {showPagesArchive && (
        <Suspense fallback={null}>
          <PagesArchiveSheet
            open={showPagesArchive}
            profiles={profiles}
            privateProfileNames={privateProfileNames}
            avatars={avatars}
            onClose={() => setShowPagesArchive(false)}
          />
        </Suspense>
      )}
      {showBgGen && (
        <Suspense fallback={null}>
          <ChatThemesSheet open={showBgGen} onClose={() => setShowBgGen(false)} />
        </Suspense>
      )}
      {showUsage && (
        <Suspense fallback={null}>
          <UsageSheet open={showUsage} onClose={() => setShowUsage(false)} />
        </Suspense>
      )}
      {showPackages && (
        <Suspense fallback={null}>
          <PackagesSheet
            open={showPackages}
            onClose={() => setShowPackages(false)}
            allowedBots={publicProfiles.map((p) => p.name)}
          />
        </Suspense>
      )}
      {showTasks && (
        <Sheet open onClose={()=>setShowTasks(false)}>
          <div className="sheet-header">
            <h2 className="sheet-title">Aufgaben</h2>
            <button type="button" className="icon-btn ghost" aria-label="Schließen" onClick={()=>setShowTasks(false)}><X size={20}/></button>
          </div>
          <Suspense fallback={<p role="status">Aufgaben laden …</p>}>
            <WorkBoard initialSearch={boardSearch} profiles={visibleProfiles}
              assign={(bot,text,id)=>{setShowTasks(false);handleForwardToBot(bot,text,id);}}
              openBot={(name,sessionId)=>{
                setShowTasks(false);setTab("bots");handleSelectBot(name);
                if(sessionId)setPushTargetSession({botName:name,sessionId,nonce:Date.now()});
              }}/>
          </Suspense>
        </Sheet>
      )}
      {showSharedFiles && (
        <Suspense fallback={null}>
          <SharedFilesSheet open={showSharedFiles} onClose={() => setShowSharedFiles(false)} />
        </Suspense>
      )}
      {showBookmarks && (
        <Suspense fallback={null}>
          <BookmarksSheet
            open={showBookmarks}
            onClose={() => setShowBookmarks(false)}
            onOpenBot={(botName) => {
              setTab("bots");
              setSelectedBotName(botName);
              markBotRead(botName);
            }}
          />
        </Suspense>
      )}

      {showAiProviders && (
        <Suspense fallback={null}>
          <AiProvidersSheet
            open={showAiProviders}
            onClose={() => setShowAiProviders(false)}
          />
        </Suspense>
      )}
    </div>
  );
};
