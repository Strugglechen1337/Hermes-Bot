import { useEffect, useState } from "react";
import { fetchBotActivity, type BotActivityMap } from "./hermesApi";

/** Polls which of the given bots are working right now (yes/no; private bots are never reported). */
export function useBotActivity(names: string[], intervalMs = 6000, enabled = true): BotActivityMap {
  const [activity, setActivity] = useState<BotActivityMap>({});
  const key = names.join(",");
  useEffect(() => {
    if (!enabled || !key) return;
    let cancelled = false;
    const tick = () => {
      if (document.visibilityState === "hidden") return;
      void fetchBotActivity(key.split(","))
        .then((m) => {
          if (!cancelled) setActivity(m);
        })
        .catch(() => undefined);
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
