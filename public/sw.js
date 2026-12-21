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

function isOrdinaryPushTag(tag) {
  return typeof tag === "string" && /^(hermes-bot-|hermes-group-|hermes-feed-refresh$)/.test(tag);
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

  event.waitUntil(
    (async () => {
      const clients = await self.clients
        .matchAll({ type: "window", includeUncontrolled: true })
        .catch(() => []);

      if (data.bot || targetRoom) {
        for (const client of clients) {
          client.postMessage({
            type: "hp:bot-message",
            bot: data.bot || "",
            session: targetSession,
            room: targetRoom,
            title: data.title,
            body: data.body,
          });
        }
      }

      // Skip redundant OS banner on this device when an app window is already visible
      // for ordinary chat/group/feed pushes; approvals and warnings always show.
      const hasVisibleWindow = clients.some((c) => c && c.visibilityState === "visible");
      if (hasVisibleWindow && isOrdinaryPushTag(effectiveTag)) {
        return;
      }

      const [icon, options] = await Promise.all([loadIcon(data.icon), pushOptions(effectiveTag)]);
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
  try {
    const parsedUrl = new URL(targetUrl, self.location.origin);
    targetRoom = (parsedUrl.searchParams.get("room") || "").trim();
    targetSession = (parsedUrl.searchParams.get("session") || "").trim();
  } catch {
    // ignore
  }

  event.waitUntil(
    (async () => {
      // Persist target bot/session or group room in Cache Storage before focusing/opening so iOS Safari
      // standalone PWAs never lose the deep-link if postMessage fires while frozen
      // or if openWindow strips query parameters.
      if ((targetBot || targetRoom) && typeof caches !== "undefined") {
        try {
          const cache = await caches.open("hp-push-nav");
          await cache.put(
            "/__pending_push_nav",
            new Response(
              JSON.stringify({
                bot: targetBot,
                session: targetSession,
                room: targetRoom,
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
