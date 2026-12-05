import { useEffect, useState } from "react";
import { fetchBotActivity, type BotActivityMap } from "./hermesApi";

function isActivityEqual(a: BotActivityMap, b: BotActivityMap): boolean {
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  if (aKeys.length !== bKeys.length) return false;
  for (const k of aKeys) {
    const av = a[k];
    const bv = b[k];
    if (!bv) return false;
    if (
      av.working !== bv.working ||
      av.lastMs !== bv.lastMs ||
      av.kind !== bv.kind ||
      av.from !== bv.from ||
      av.routine !== bv.routine
    ) {
      return false;
    }
  }
  return true;
}

/** Polls which of the given bots are working right now (yes/no; private bots are never reported). */
export function useBotActivity(names: string[], intervalMs = 6000, enabled = true): BotActivityMap {
  const [activity, setActivity] = useState<BotActivityMap>({});
  const key = names.join(",");
  useEffect(() => {
    if (!enabled || !key) return;
    let cancelled = false;
    let inFlight = false;
    const tick = () => {
      if (inFlight || document.visibilityState === "hidden") return;
      inFlight = true;
      void fetchBotActivity(key.split(","))
        .then((m) => {
          if (!cancelled) {
            setActivity((prev) => (isActivityEqual(prev, m) ? prev : m));
          }
        })
        .catch(() => undefined)
        .finally(() => {
          inFlight = false;
        });
    };
    tick();
    const timer = window.setInterval(tick, intervalMs);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [key, intervalMs, enabled]);
  return activity;
}
