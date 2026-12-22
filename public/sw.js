/* Hermes Pocket Web Push Service Worker (push-only, never caches app bundles) */

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

/**
 * The bot's picture as a data URL (loaded with the user's session, at most 2 s), else the app icon.
 * iOS ignores notification icons anyway, so it is skipped there.
 */
async function loadIcon(iconPath) {
  const fallback = "/icon-180.png";
  const isApple = /iPhone|iPad|iPod|Macintosh/.test(self.navigator.userAgent || "") && !/Chrome|Android/.test(self.navigator.userAgent || "");
  if (!iconPath || typeof iconPath !== "string" || !iconPath.startsWith("/api/") || isApple) return fallback;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 2000);
    const res = await fetch(iconPath, { credentials: "include", signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) return fallback;
    const blob = await res.blob();
    if (!blob.type.startsWith("image/") || blob.size > 400000) return fallback;
    const buf = new Uint8Array(await blob.arrayBuffer());
    let bin = "";
    for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    return `data:${blob.type};base64,${btoa(bin)}`;
  } catch {
    return fallback;
  }
}

/** What keeps quiet when the user wants it quiet; approvals and warnings never do. */
function isOrdinaryPushTag(tag) {
  return typeof tag === "string" && /^(hermes-bot-|hermes-group-|hermes-images-|hermes-feed-refresh$)/.test(tag);
}

async function pushOptions(tag) {
  if (!isOrdinaryPushTag(tag)) return { renotify: true };
  try {
    const cache = await caches.open("hp-push-options-v1");
    const mode = await (await cache.match("/__hp_push_mode"))?.text();
    const hour = new Date().getHours();
    if (mode === "silent" || (mode === "night" && (hour >= 22 || hour < 7))) return { silent: true, renotify: false };
    if (mode === "bundle") return { renotify: false };
  } catch { /* OS defaults when the preference store is unavailable. */ }
  return { renotify: true };
}

self.addEventListener("push", (event) => {
  let data = {
    title: "Hermes Bots",
    body: "Neue Nachricht von deinem Bot.",
    bot: "",
    tag: "hermes-pocket",
    url: "/",
  };
  if (event.data) {
    try {
      const parsed = event.data.json();
      if (parsed && typeof parsed === "object") {
        data = { ...data, ...parsed };
      }
    } catch {
      try {
        data.body = event.data.text();
      } catch {
        // ignore
      }
    }
  }

  let targetRoom = "";
  let targetSession = "";
  try {
    const parsedUrl = new URL(data.url || "/", self.location.origin);
    targetRoom = (parsedUrl.searchParams.get("room") || "").trim();
    targetSession = (parsedUrl.searchParams.get("session") || "").trim();
  } catch {
    // ignore
  }

  const effectiveTag = data.tag || "hermes-pocket";

  // Always call showNotification() on every push event: Apple WebKit / iOS Safari strictly
  // enforces `userVisibleOnly: true` and silently revokes the push subscription after 3 push
  // events that finish without showing a notification (and iOS PWAs can also report a stale
  // `visibilityState === "visible"` while locked/suspended). Foreground suppression is
  // handled server-side before dispatching Web Push.
  event.waitUntil(
    Promise.all([
      (async () => {
        try {
          const [icon, options] = await Promise.all([
            loadIcon(data.icon),
            pushOptions(effectiveTag),
          ]);
          await self.registration.showNotification(data.title, {
            body: data.body,
            icon,
            badge: "/icon-180.png",
            tag: effectiveTag,
            ...options,
            actions: [
              { action: "seen", title: "Gesehen" },
              { action: "open", title: "Öffnen" },
            ],
            data: {
              bot: data.bot || "",
              room: targetRoom,
              url: data.url || "/",
            },
          });
        } catch {
          await self.registration.showNotification(data.title || "Hermes Bots", {
            body: data.body || "Neue Nachricht von deinem Bot.",
            icon: "/icon-180.png",
            tag: effectiveTag,
            data: {
              bot: data.bot || "",
              room: targetRoom,
              url: data.url || "/",
            },
          });
        }
      })(),
      data.bot || targetRoom
        ? self.clients
            .matchAll({ type: "window", includeUncontrolled: true })
            .then((clients) => {
              for (const client of clients) {
                try {
                  client.postMessage({
                    type: "hp:bot-message",
                    bot: data.bot || "",
                    session: targetSession,
                    room: targetRoom,
                    title: data.title,
                    body: data.body,
                  });
                } catch {
                  // ignore
                }
              }
            })
            .catch(() => undefined)
        : Promise.resolve(),
    ])
  );
});

self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(
    (async () => {
      try {
        let appServerKey = event.oldSubscription?.options?.applicationServerKey || null;
        if (!appServerKey) {
          const statusRes = await fetch("/api/pocket/push/status", { credentials: "include" });
          if (statusRes.ok) {
            const data = await statusRes.json();
            if (typeof data?.vapidPublicKey === "string" && data.vapidPublicKey) {
              const pad = "=".repeat((4 - (data.vapidPublicKey.length % 4)) % 4);
              const b64 = (data.vapidPublicKey + pad).replace(/-/g, "+").replace(/_/g, "/");
              const raw = atob(b64);
              const arr = new Uint8Array(raw.length);
              for (let i = 0; i < raw.length; i += 1) arr[i] = raw.charCodeAt(i);
              appServerKey = arr;
            }
          }
        }
        if (!appServerKey) return;
        const freshSub = await self.registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: appServerKey,
        });
        await fetch("/api/pocket/push/subscribe", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ subscription: freshSub.toJSON() }),
        });
      } catch {
        // Client startup sync will retry when the user opens the app
      }
    })()
  );
});

self.addEventListener("message", (event) => {
  const msg = event.data;
  if (!msg || typeof msg !== "object" || msg.type !== "hp:clear-bot-notifications") return;
  const targetBot = typeof msg.bot === "string" ? msg.bot.trim() : "";
  const targetRoom = typeof msg.room === "string" ? msg.room.trim() : "";
  if (!targetBot && !targetRoom) return;
  event.waitUntil(
    self.registration.getNotifications().then((list) => {
      for (const n of list) {
        const nBot = n.data && typeof n.data.bot === "string" ? n.data.bot.trim() : "";
        const nRoom = n.data && typeof n.data.room === "string" ? n.data.room.trim() : "";
        const nTag = typeof n.tag === "string" ? n.tag : "";
        if (
          (targetBot && (nBot === targetBot || nTag === `hermes-bot-${targetBot}` || nTag === `hermes-${targetBot}`)) ||
          (targetRoom && (nRoom === targetRoom || nTag === `hermes-group-${targetRoom}`))
        ) {
          n.close();
        }
      }
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  if (event.action === "seen") {
    return;
  }
  const payload = event.notification.data || {};
  const targetBot = typeof payload.bot === "string" ? payload.bot.trim() : "";
  const targetUrl =
    typeof payload.url === "string" && payload.url.trim()
      ? payload.url.trim()
      : targetBot
        ? `/?bot=${encodeURIComponent(targetBot)}`
        : "/";
  let targetRoom = "";
  let targetSession = "";
  // Finished pictures or a page such as the feed: only the link says where to go.
  let targetLink = "";
  try {
    const params = new URL(targetUrl, self.location.origin).searchParams;
    targetRoom = (params.get("room") || "").trim();
    targetSession = (params.get("session") || "").trim();
    if (!targetRoom && (params.has("image") || params.has("tab"))) targetLink = targetUrl;
  } catch {
    // ignore
  }

  event.waitUntil(
    (async () => {
      // Persist the target in Cache Storage before focusing/opening so iOS Safari
      // standalone PWAs never lose the deep-link if postMessage fires while frozen
      // or if openWindow strips query parameters.
      if ((targetBot || targetRoom || targetLink) && typeof caches !== "undefined") {
        try {
          const cache = await caches.open("hp-push-nav");
          await cache.put(
            "/__pending_push_nav",
            new Response(
              JSON.stringify({
                bot: targetBot,
                session: targetSession,
                room: targetRoom,
                link: targetLink,
                ts: Date.now(),
              }),
              { headers: { "Content-Type": "application/json" } }
            )
          );
        } catch {
          // Non-fatal
        }
      }

      const clients = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });

      for (const client of clients) {
        if ("focus" in client) {
          try {
            await client.focus();
          } catch {
            // ignore focus errors
          }
          const navMsg = targetRoom
            ? { type: "hp:open-room", room: targetRoom }
            : targetLink
              ? { type: "hp:open-link", link: targetLink }
              : targetBot
                ? { type: "hp:open-bot", bot: targetBot, session: targetSession }
                : null;
          if (navMsg) {
            client.postMessage(navMsg);
            setTimeout(() => {
              try {
                client.postMessage(navMsg);
              } catch {
                // ignore
              }
            }, 350);
          }
          return;
        }
      }

      if (self.clients.openWindow) {
        await self.clients.openWindow(targetUrl);
      }
    })()
  );
});
