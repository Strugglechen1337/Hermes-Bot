import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { WebSocketServer } from "ws";
import { resolveConfig, type ServerConfig } from "./config.js";
import { resolveStaticAssetPath } from "./security.js";
import { handleHermesHttpProxy } from "./proxy.js";
import { startHermesPushWatcher } from "./pushWatcher.js";
import { attachHermesWsBridge } from "./wsBridge.js";
import { startLoginWatcher } from "./loginWatcher.js";
import { syncGuidanceToAllProfiles } from "./guidanceSync.js";
import { installCrashHandlers, reportPreviousCrash } from "./crashReport.js";
import { logSelfCheckProblems } from "./selfCheck.js";
import { startBrowserAutoSync } from "./browserAuto.js";
import { startTabJanitor } from "./tabJanitor.js";
import { startBackupScheduler } from "./appBackup.js";
import { startPagesCleanup } from "./pagesCleanup.js";
import { startCompatWatcher } from "./hermesCompat.js";
import { startRoutineWatcher } from "./insights.js";
import { startAutoHandover } from "./autoHandover.js";
import { compressedFile, isCompressible, pickEncoding } from "./staticCompress.js";
import { handleDeskHttp, handleDeskUpgrade, isDeskUpgrade } from "./deskProxy.js";
import { stopTranscribeWorker } from "./transcribe.js";

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

function serveStaticSpa(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  staticDir: string
): void {
  const method = (req.method || "GET").toUpperCase();
  if (method !== "GET" && method !== "HEAD") {
    res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Method Not Allowed");
    return;
  }

  if (!fs.existsSync(staticDir)) {
    res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Hermes Pocket BFF läuft. Frontend im Dev-Modus über Vite starten oder `npm run build` ausführen.");
    return;
  }

  let parsedUrl: URL;
  let rawPath: string;
  try {
    parsedUrl = new URL(req.url || "/", "http://localhost");
    rawPath = decodeURIComponent(parsedUrl.pathname);
  } catch {
    res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Bad Request");
    return;
  }
  const isImmutableAsset = rawPath.startsWith("/assets/");
  const hasTraversalSegment = /(?:^|\/)\.\.(?:\/|$)/.test(rawPath) || rawPath.includes("\\") || rawPath.includes("\0");
  if (hasTraversalSegment) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
    res.end("Not Found");
    return;
  }

  let targetFile = resolveStaticAssetPath(staticDir, rawPath);
  if (!targetFile) {
    // Never serve index.html for missing hashed /assets/* chunks — return 404 so
    // the PWA's vite:preloadError handler cleanly reloads the fresh bundle after deploys.
    if (isImmutableAsset) {
      res.writeHead(404, {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
      });
      res.end("Not Found");
      return;
    }
    targetFile = resolveStaticAssetPath(staticDir, "/index.html");
  }

  if (!targetFile) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not Found");
    return;
  }

  const ext = path.extname(targetFile).toLowerCase();
  const headers: Record<string, string> = {
    "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "X-Frame-Options": "DENY",
    "Cache-Control": isImmutableAsset
      ? "public, max-age=31536000, immutable"
      : "no-store, no-cache, must-revalidate",
  };

  const size = fs.statSync(targetFile).size;
  const encoding = isCompressible(ext, size) ? pickEncoding(req.headers["accept-encoding"]) : null;
  const body = encoding ? compressedFile(targetFile, encoding) : null;
  if (isCompressible(ext, size)) headers["Vary"] = "Accept-Encoding";
  if (body && encoding) {
    headers["Content-Encoding"] = encoding;
    headers["Content-Length"] = String(body.length);
    res.writeHead(200, headers);
    res.end(method === "HEAD" ? undefined : body);
    return;
  }

  headers["Content-Length"] = String(size);
  res.writeHead(200, headers);
  if (method === "HEAD") {
    res.end();
    return;
  }
  const stream = fs.createReadStream(targetFile);
  res.on("close", () => {
    if (!stream.destroyed) stream.destroy();
  });
  stream.on("error", () => {
    if (!res.headersSent) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not Found");
    } else if (!res.writableEnded) {
      res.destroy();
    }
  });
  stream.pipe(res);
}

const serverWssMap = new WeakMap<http.Server, WebSocketServer>();

export function createHermesPocketServer(config: ServerConfig): http.Server {
  const wss = new WebSocketServer({ noServer: true });

  const server = http.createServer((req, res) => {
    void (async () => {
      try {
        if (await handleDeskHttp(req, res, config)) return;
        const handled = await handleHermesHttpProxy(req, res, config);
        if (!handled) {
          serveStaticSpa(req, res, config.staticDir);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error("[hermes-pocket] unhandled HTTP request error:", msg);
        if (!res.headersSent) {
          res.writeHead(500, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
          res.end(JSON.stringify({ error: "internal_error" }));
        } else if (!res.writableEnded) {
          res.destroy();
        }
      }
    })();
  });

  server.on("upgrade", (req, socket, head) => {
    socket.on("error", () => {
      try {
        socket.destroy();
      } catch {
        // ignore
      }
    });
    if (isDeskUpgrade(req)) {
      void handleDeskUpgrade(req, socket, head, config).catch(() => {
        try {
          socket.destroy();
        } catch {
          // ignore
        }
      });
      return;
    }
    attachHermesWsBridge(wss, req, socket, head, config);
  });

  serverWssMap.set(server, wss);
  return server;
}

const isEntrypoint =
  process.argv[1] &&
  path.resolve(process.argv[1]).replace(/\\/g, "/").endsWith("/index.js") ||
  process.argv[1]?.replace(/\\/g, "/").endsWith("/index.ts");

if (isEntrypoint) {
  installCrashHandlers();
  const config = resolveConfig();
  const server = createHermesPocketServer(config);
  const wss = serverWssMap.get(server);
  const synced = syncGuidanceToAllProfiles();
  if (synced.length) console.log(`[hermes-pocket] bot guidance refreshed for ${synced.length} profile(s)`);
  const pushWatcher = startHermesPushWatcher();
  const loginWatcher = startLoginWatcher();
  const browserAutoSync = startBrowserAutoSync();
  const tabJanitor = startTabJanitor();
  const backupScheduler = startBackupScheduler();
  const pagesCleanup = startPagesCleanup();
  const compatWatcher = startCompatWatcher(config.hermesBaseUrl);
  const routineWatcher = startRoutineWatcher();
  const autoHandover = startAutoHandover();
  const startupChecks = setTimeout(() => {
    void reportPreviousCrash();
    void logSelfCheckProblems();
  }, 20_000);
  startupChecks.unref();
  let shuttingDown = false;
  let cleanedUp = false;
  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    clearTimeout(startupChecks);
    pushWatcher.stop();
    loginWatcher.stop();
    browserAutoSync.stop();
    tabJanitor.stop();
    backupScheduler.stop();
    pagesCleanup.stop();
    compatWatcher.stop();
    routineWatcher.stop();
    autoHandover.stop();
    stopTranscribeWorker();
  };
  server.on("close", cleanup);
  const gracefulShutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[hermes-pocket] received ${signal}, shutting down cleanly…`);
    cleanup();
    for (const client of wss?.clients ?? []) {
      try {
        client.close(1001, "server_shutdown");
      } catch {
        // ignore
      }
    }
    server.closeIdleConnections?.();
    const forceExit = setTimeout(() => process.exit(0), 4_000);
    forceExit.unref?.();
    server.close(() => {
      clearTimeout(forceExit);
      process.exit(0);
    });
  };
  process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
  process.on("SIGINT", () => gracefulShutdown("SIGINT"));
  server.listen(config.port, config.host, () => {
    // Log only bind host/port — never log secrets, tokens, or upstream credentials
    console.log(`[hermes-pocket] BFF listening on http://${config.host}:${config.port}`);
  });
}
