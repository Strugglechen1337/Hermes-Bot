import { useCallback, useEffect, useRef, useState } from "react";
import {
  loadOfflineQueue,
  queueStorageKey,
  saveOfflineQueue,
  type QueuedOfflineMessage as Item,
} from "./chatEnhancements";

export function failedAttempt(item: Item, transient: boolean) {
  const attempts = (item.attempts ?? 0) + 1;
  return {
    ...item,
    attempts,
    // Repeating a send is safe (Hermes knows its id), so only a real refusal or a long streak of failures stops it.
    paused: !transient || attempts >= 8,
    retryAt: Date.now() + Math.min(60000, 2000 * 2 ** (attempts - 1)),
  };
}

export function useOutbox(
  profile: string,
  privateBot: boolean,
  session: string | null,
  ready: boolean,
  send: React.MutableRefObject<(text?: string, item?: Item) => Promise<void>>,
) {
  const [items, setItems] = useState(() =>
    loadOfflineQueue(profile, privateBot),
  );
  const [volatile, setVolatile] = useState(privateBot);
  const latest = useRef(items);
  const [busy, setBusy] = useState("");
  const lock = useRef("");
  const persisted = useRef(!privateBot);
  const activeKeyRef = useRef(`${profile}\0${privateBot ? "1" : "0"}`);
  useEffect(() => {
    const nextKey = `${profile}\0${privateBot ? "1" : "0"}`;
    if (activeKeyRef.current === nextKey) return;
    activeKeyRef.current = nextKey;
    lock.current = "";
    setBusy("");
    persisted.current = !privateBot;
    setVolatile(privateBot);
    const loaded = loadOfflineQueue(profile, privateBot);
    latest.current = loaded;
    setItems(loaded);
  }, [profile, privateBot]);
  useEffect(() => {
    if (privateBot) return;
    const sync = (event: StorageEvent) => {
      if (event.key !== null && event.key !== queueStorageKey(profile)) return;
      if (!persisted.current) return;
      latest.current = loadOfflineQueue(profile);
      setItems(latest.current);
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [privateBot, profile]);
  const update = useCallback(
    (fn: (prev: Item[]) => Item[]) => {
      const next = fn(
        persisted.current ? loadOfflineQueue(profile) : latest.current,
      );
      latest.current = next;
      persisted.current = saveOfflineQueue(profile, next, privateBot);
      setVolatile(!persisted.current);
      setItems(next);
    },
    [profile, privateBot],
  );
  const remove = useCallback(
    (id: string) => update((prev) => prev.filter((i) => i.id !== id)),
    [update],
  );
  const put = (item: Item) =>
    update((prev) =>
      prev.some((i) => i.id === item.id)
        ? prev.map((i) => (i.id === item.id ? item : i))
        : [...prev, item],
    );
  const retry = useCallback(
    async (item: Item) => {
      if (
        !ready ||
        lock.current ||
        (item.session && item.session !== session) ||
        !latest.current.includes(item)
      )
        return;
      lock.current = item.id;
      setBusy(item.id);
      const submit = async () => {
        if (
          persisted.current &&
          !loadOfflineQueue(profile).some(
            (i) => i.id === item.id && i.attempts === item.attempts,
          )
        )
          return;
        await send.current(item.text, item);
      };
      try {
        if (navigator.locks && persisted.current)
          await navigator.locks.request(
            "hp.send." + item.id,
            { ifAvailable: true },
            async (held) => {
              if (held) await submit();
            },
          );
        else await submit();
      } finally {
        lock.current = "";
        setBusy("");
      }
    },
    [ready, session, send, profile],
  );
  useEffect(() => {
    // A stopped message must not hold up the ones after it.
    const head = items.find((i) => !i.paused && (!i.session || i.session === session));
    if (!ready || busy || !head) return;
    const timer = window.setTimeout(
      () => void retry(head),
      Math.max(350, (head.retryAt ?? 0) - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [ready, busy, items, retry, session]);
  return { items, put, remove, retry, busy, volatile };
}
