import { useCallback, useEffect, useMemo, useState } from "react";
import type { HermesChatMessage, HermesProfile } from "../../shared/types";
import { cleanId, handoffFromArgs, normalizeHandle, resolveHandoffTarget } from "./botHandoff";
import {
  fetchLiveDeliveries,
  isUnsupportedMethodError,
  NO_LIVE_DELIVERIES,
  sameLiveDeliveries,
  type LiveDelivery,
} from "./botDeliveries";
import {
  addLiveHandoff,
  applyLiveResult,
  isHumanTurn,
  messageRounds,
  overlayLiveDeliveries,
  pendingLiveHandoffs,
  resolveHandoffStatuses,
  type HandoffStatus,
  type LiveHandoff,
} from "./handoffStatus";
import { toTimestampMs } from "./format";
import { fetchBotActivity, type BotActivityMap } from "./hermesApi";
import type { WsConnectionState } from "./hermesWs";

/** Open requests from an earlier round that is older than this read as "Keine Rückmeldung". */
export const HANDOFF_STALE_MS = 15 * 60 * 1000;
/** Poll cadence, like the Hermes desktop teammate-wait strip. */
export const HANDOFF_POLL_MS = 5000;

export interface UseHandoffsOptions {
  messages: HermesChatMessage[];
  /** The bot whose chat this is (the asking bot). */
  profileName: string;
  isPrivateBot: boolean;
  activeSessionId: string | null;
  wsState: WsConnectionState;
  allProfiles: HermesProfile[];
}

export interface HandoffCardState {
  status: HandoffStatus | undefined;
  live: boolean;
  stale: boolean;
}

export interface UseHandoffsResult {
  /** Props for the card of stored hand-off `handoffIndex` in message `messageIndex`. */
  cardFor: (messageIndex: number, handoffIndex: number) => HandoffCardState;
  /** Calls seen live in this turn that the stored history does not show yet. */
  liveCards: { key: string; handoff: LiveHandoff["handoff"]; status: HandoffStatus }[];
  /** Profile activity, only a rough hint for open targets without a delivery id. */
  activity: BotActivityMap;
  /** Feed every WebSocket `tool.*` event of this chat. */
  onToolEvent: (type: string, payload: Record<string, unknown>) => void;
}

/**
 * Bot-to-bot hand-offs in one direct chat: stored status (by tool call id and delivery id), live calls
 * from the WebSocket, Hermes' read-only list of open requests (`bot_delivery.list`) and, as a fallback,
 * profile activity. ONE poll loop, only while open targets exist in the current round.
 */
export function useHandoffs({
  messages,
  profileName,
  isPrivateBot,
  activeSessionId,
  wsState,
  allProfiles,
}: UseHandoffsOptions): UseHandoffsResult {
  const [liveHandoffs, setLiveHandoffs] = useState<LiveHandoff[]>([]);
  const [botActivity, setBotActivity] = useState<BotActivityMap>({});
  const [liveDeliveries, setLiveDeliveries] = useState<Map<string, LiveDelivery>>(NO_LIVE_DELIVERIES);
  const [deliveryListOk, setDeliveryListOk] = useState(true);

  const handoffStatuses = useMemo(() => resolveHandoffStatuses(messages), [messages]);
  const messageRoundList = useMemo(() => messageRounds(messages), [messages]);
  const currentRound = messageRoundList.length ? messageRoundList[messageRoundList.length - 1] : 0;
  const shownLiveHandoffs = useMemo(() => pendingLiveHandoffs(messages, liveHandoffs), [messages, liveHandoffs]);
  // The count tells two equal questions in a row apart; ids would not do, they change once a message is saved.
  const lastHumanTurn = useMemo(() => {
    const turns = messages.filter(isHumanTurn);
    return turns.length ? `${turns.length}:${turns[turns.length - 1].content}` : "";
  }, [messages]);

  // Open targets of the current round. With a delivery id, Hermes' own read-only list of open
  // requests says per request whether it is queued, running or waiting on the user. Without one
  // (ack not seen yet, or an older gateway) profile activity is only a rough hint.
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
        if (r.profile && r.profile !== profileName) names.add(r.profile);
      }
    };
    messages.forEach((m, i) => {
      if (messageRoundList[i] !== currentRound) return;
      m.handoffs?.forEach((h, hi) => add(h.targets, handoffStatuses.get(`${i}:${hi}`)));
    });
    for (const x of shownLiveHandoffs) add(x.handoff.targets, x.status);
    return { activityProfiles: Array.from(names).sort(), openDeliveryKey: Array.from(ids).sort().join(",") };
  }, [messages, messageRoundList, currentRound, handoffStatuses, shownLiveHandoffs, allProfiles, profileName, deliveryListOk]);
  const activityProfilesKey = activityProfiles.join(",");

  useEffect(() => {
    setLiveHandoffs([]);
    setBotActivity({});
    setLiveDeliveries(NO_LIVE_DELIVERIES);
    setDeliveryListOk(true);
  }, [profileName, activeSessionId]);
  // Stale live hints go with a new round or a lost connection; the stored history re-supplies them.
  useEffect(() => {
    setLiveHandoffs([]);
  }, [lastHumanTurn]);
  useEffect(() => {
    if (wsState !== "connected") {
      setLiveHandoffs([]);
      setBotActivity({});
      setLiveDeliveries(NO_LIVE_DELIVERIES);
    }
  }, [wsState]);

  // One loop for both: Hermes' request list and, where needed, the activity hint.
  useEffect(() => {
    // A private chat asks nothing about other bots.
    const askList = Boolean(openDeliveryKey) && deliveryListOk && !isPrivateBot && wsState === "connected";
    const names = activityProfilesKey && !isPrivateBot ? activityProfilesKey.split(",") : [];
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
          fetchLiveDeliveries(profileName)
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
    const timer = window.setInterval(tick, HANDOFF_POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [activityProfilesKey, openDeliveryKey, deliveryListOk, isPrivateBot, wsState, profileName]);

  const onToolEvent = useCallback((type: string, p: Record<string, unknown>) => {
    if (type === "tool.start" || type === "tool.progress") {
      if ((p.tool_name ?? p.name) !== "message_agent") return;
      const handoff = handoffFromArgs(p.args ?? p.arguments ?? p.input ?? p.params, p.tool_call_id ?? p.tool_id ?? p.call_id);
      if (handoff) setLiveHandoffs((prev) => addLiveHandoff(prev, handoff));
    } else if (type === "tool.complete" || type === "tool.end") {
      if ((p.tool_name ?? p.name) !== "message_agent") return;
      const callId = cleanId(p.tool_call_id ?? p.tool_id ?? p.call_id);
      // An error result without parseable JSON still means nothing reliable was sent.
      const result =
        p.is_error === true && typeof p.result === "string" && !p.result.trim().startsWith("{") ? { error: "failed" } : p.result;
      if (callId) setLiveHandoffs((prev) => applyLiveResult(prev, callId, result));
    }
  }, []);

  const cardFor = useCallback(
    (messageIndex: number, handoffIndex: number): HandoffCardState => {
      const round = messageRoundList[messageIndex];
      const ts = toTimestampMs(messages[messageIndex]?.timestamp);
      return {
        status: overlayLiveDeliveries(handoffStatuses.get(`${messageIndex}:${handoffIndex}`), liveDeliveries),
        live: round === currentRound,
        stale: round < currentRound && Date.now() - (ts ?? Date.now()) > HANDOFF_STALE_MS,
      };
    },
    [messages, messageRoundList, currentRound, handoffStatuses, liveDeliveries]
  );

  const liveCards = useMemo(
    () =>
      shownLiveHandoffs.map((x, i) => ({
        key: x.handoff.callId ?? `live-${i}`,
        handoff: x.handoff,
        status: overlayLiveDeliveries(x.status, liveDeliveries) ?? x.status,
      })),
    [shownLiveHandoffs, liveDeliveries]
  );

  return { cardFor, liveCards, activity: botActivity, onToolEvent };
}
