# Handoff: Bugfix-Runde ab v4.60.1 (Ziel: v4.61.0)

Status: **Runde 1 live mit v4.60.2, Runde 2 mit v4.60.3, Runde 3 mit v4.61.0. Alles erledigt.** (begonnen von Antigravity, geprüft und fertiggestellt von Claude) (alle Befunde aus dem 4-Bereiche-Audit vom 22.12.2026).
Basis-Commit: `3f08ebb` (`v4.60.1` — Push-Fix ist bereits live ausgerollt).
Ziel: **Keine neuen Features**, nur echte, bestätigte Fehler beheben, mit gezielten Tests absichern, verifizieren (`typecheck`, `test`, `build`), pushen und live ausrollen.

> Hinweis für öffentliches Repo: Keine echten Namen, Benutzernamen, Home-Pfade, IPs, E-Mail-Adressen, Tokens oder private Inhalte in Code, Tests oder Doku schreiben.

---

## Runde 1 — Chat, Anhänge, 2FA/Reconnect & Server-Stabilität

- [x] `server/botChat.ts` & `server/autoHandover.ts`: `rotateCanonicalChatTitle` muss eindeutigen Archivtitel erzwingen (nicht nur `DD.MM.`), sonst `UNIQUE constraint failed: sessions.title` bei zweiter Rotation am selben Tag.
- [x] `server/sharedFiles.ts`: Dauerhafter `error`-Listener auf `fs.createWriteStream` + Listener-Cleanup bei Backpressure (`drain`/`error`), damit große/fehlerhafte Uploads den Prozess nicht crashen oder Listener leaken.
- [x] `server/wsBridge.ts`: Interaktive Events (`clarify.request`, `approval.request`, `approval.requested`) nicht zusätzlich in `bridge.buffered` pushen (`!isInteractiveEvent`).
- [x] `server/feed.ts`: `liked`-Karten aus `MAX_FEED_ITEMS`-Slice ausnehmen; fest codierte Pfade/Ortsnamen durch `dataDir`/modulrelatives `bin/publish-feed` bzw. neutrale Formulierung ersetzen; Push beim stillen Refresh mit `hasActivePushSubscriptions()` absichern.
- [x] `server/index.ts`: `cleanup()` idempotent direkt in `gracefulShutdown` aufrufen und `wss.clients` schließen / `server.closeIdleConnections?.()`, damit der Whisper-Worker bei offenen Sockets nicht liegen bleibt.
- [x] `src/components/DirectChatView.tsx`:
  - `blob:`-URLs von in-flight `pendingFiles` nicht vorzeitig widerrufen (ref in `pruneUnusedBlobUrls`).
  - `pendingSecret` (und server-request-gestützte `pendingApproval`/`pendingClarify`) beim Reconnect auf dieselbe Session nicht löschen.
  - Gepinnte Nachrichten: `pinKey: stableMessageKeys[i]` konsistent für `pinnedKeySet`, `handleTogglePinMessage` und `onJumpToPin`.
  - `draftPrefill` mit `autoSend: true` nicht in `input`/Draft hängen lassen.
  - 90-ms-iOS-Diktier-Timer in `handleSend` bei Fehler abbrechen (`clearTimeout`).
  - `startNewChatWithHandover`: `handoverPendingRef`, Timer und `handoverBusy` bei Sendefehler und WS-`error` zurücksetzen.
  - `syncLatestMessages`: laufende `streaming: true`-Assistentenblase während Resume-Sync nicht verwerfen.
  - `InlineChoiceCard`: optimistische Nutzernachricht bei `.catch()` entfernen.
- [x] `src/components/GroupsView.tsx`:
  - `blob:`-URLs von in-flight `pendingFiles` vor Upload nicht widerrufen.
  - 90-ms-Diktier-Timer bei Fehler abbrechen.
  - `handleSend` / `syncRoom`: `hermesWs.getState() === "connected"` statt veralteter Closure `wsState`.
- [x] `src/lib/chatCache.ts`: `areMessageListsEquivalent` gibt `false` zurück, wenn sich `id` oder `row_id` auf eine persistierte numerische ID ändert (sonst verschwinden Reaktionen nach Reload).
- [x] `src/components/ModelPickerSheet.tsx` & `src/lib/smartModelRouting.ts`:
  - `buildSmartOptimizationDiff`: Guard `(prof.provider || prof.model) && !isOpenAiFamilyBot(prof)`.
  - `ModelPickerSheet`: Button deaktivieren, wenn `optimizationDiff.length === 0`; `buildAutoAssignPlan`-Fallback entfernen; `loadOptions` gegen Race-Conditions mit Sequenz-Ref absichern; `onClose` während `saving || autoAssigning || savingFallback` sperren.
- [x] `src/components/WorkBoard.tsx` & `src/lib/boardSync.ts`:
  - `ConfirmSheet`-Callbacks lesen aktuellen Stand aus `restore()` und suchen per `t.id` (keine veraltete `items`-Closure).
  - Bei `403 private_profile` in `boardSync.ts` betroffene private Tasks aus der Sync-Queue entfernen/quarantänisieren.

---

## Runde 2 — Privater Tresor & Isolation (Frontend + Server)

- [x] `src/App.tsx`:
  - `openBotFromPush` / URL-Deep-Link (`?bot=...`) / `BookmarksSheet` `onOpenBot`: private Bots bei `hasVaultPin() && !vaultUnlocked` blockieren bzw. `PrivateVaultSheet` öffnen.
  - `bootstrap()`: `fetchServerUiPreferences()` abwarten (oder `prefsLoaded`-Flag für `PrivateVaultSheet`), und wenn `srvPrefs.vaultPinHash` gesetzt wird, `setVaultUnlocked(false)` + offenen privaten Chat schließen.
  - `handleLogout()` & WS-`"unauthorized"`: `setVaultUnlocked(false)`, `closeAllOverlays()`, `shortcutConfig`/`approvals`/`approvalHistory`/`draftPrefill`/`pushTargetSession`/`feedUnreadCount` & Poll-Refs zurücksetzen.
  - `srvPrefs.updatedAt > 0` auch für `vaultPinHash` (inkl. `null`) und `approvalRules` (inkl. `[]`) beachten, damit gelöschte PIN/Regeln nicht von anderen Geräten re-uploadet werden.
  - `publicProfiles` statt `profiles` in Account-Settings (Freigabe-Regeln-Dropdown, Smarte Modell-Zuweisung, „Neuer Chat für alle Bots“).
  - `currentApproval` außerhalb des Heute-Tabs gegen `publicProfiles` und `!hiddenProfiles.includes(a.bot)` filtern.
  - `handleToggleBotPrivate`: fehlendes `profiles.configure` / getrennten WS sichtbar behandeln und Geschwister-Keys in `ui_meta["hermes-pocket"]` erhalten.
- [x] `src/components/BotsView.tsx`:
  - `lastCreateTriggerRef = useRef(0)` + `createPrivateMode` sauber zurücksetzen (von jedem Tab / mobilem Chat aus).
  - `handleCreateBot` mit `createAsPrivate`: Fehler nicht verschlucken, `localPrivateProfiles` aktualisieren.
  - Chat-View `ModelPickerSheet`: `publicProfiles` statt `profiles` und `allProfiles={publicProfiles}` übergeben.
- [x] `src/lib/privateVault.ts` & `src/components/PrivateVaultSheet.tsx`:
  - `clearVaultPin()` liefert `Promise<boolean>` und UI meldet Sync-Fehler ehrlich.
  - `prefsLoaded`-Schutz gegen vorschnelles Entsperren ohne PIN auf neuen Geräten.
- [x] `server/feed.ts`: `GET /api/pocket/feed` filtert `!it.bot || !isBotPrivateOnServer(it.bot)`.
- [x] `server/loginWatcher.ts`: `getPushBlockReason(spec.bot || "")` vor `push(...)` prüfen.
- [x] `server/botStyle.ts`: `setStyleForAll` überspringt private Bots.
- [x] `server/browserDesktop.ts`: `resolveBrowserDesktop` prüft `entry?.owner` auch für nicht-private Bots; `GET ?bots=...` schließt private Bots explizit aus.
- [x] `server/approvals.ts`: `POST /api/pocket/approvals` weist private Bots mit `403 private_bot_blocked` ab.
- [x] `server/proxy.ts`: `out.private !== true` statt `out.private === undefined` in `readPocketProfileMeta` und `diskMeta.private === true` in `enrichProfilesPayloadWithPocketMeta` Vorrang geben.

---

## Runde 3 — Restliche UI-, Proxy- & Browser-Bugs

- [x] `server/browserDesktop.ts`: `"default"`-Config unter `<hermesHome>/config.yaml` suchen; `id` mit `/^\d{2,5}$/.test(id) && Object.hasOwn(deskMap(), id)` validieren; JSON-Parsing vor CDP-`try/catch` (400/413 statt 502).
- [x] `server/browserConfig.ts`: flachste Einrückung unter `browser:` beibehalten und `browser: {}` unterstützen.
- [x] `server/proxy.ts`: `Location`-Header bei 3xx-Redirects weiterreichen; `clearTimeout` in `finally` (nach Body-Read); `readBody` in `handlePocketFallback` außerhalb des Upstream-`try/catch` (413); `SAFE_PROFILE_RE` in `handlePocketSecret` & `handlePocketPrivacy`.
- [x] `server/shortcuts.ts`: `--query=${prompt}` bzw. `-q${prompt}` (sicher bei führendem `-` prüfen — `argparse` akzeptiert `--query=...` nur wenn `hermes chat --help` das unterstützt; Fallback prüfen).
- [x] `server/piperTts.ts`: `fail(...)` statt `reject(...)` bei frühem `ffmpeg`-Fehler; `while (running >= 2)` im Semaphore; JSON-`null`-Body absichern.
- [x] `server/groupPreviews.ts`: SQL-Filter auf `kind` vor `ORDER BY rowid DESC LIMIT 400`.
- [x] `server/botActivity.ts`: 20-Profile-Limit für interne Aufrufer (`tabJanitor`) aufheben / auf 60 erhöhen.
- [x] `server/tabJanitor.ts`: `res.ok` und `Array.isArray(data)` in `defaultFetchTargets` prüfen.
- [x] `server/transcribe.ts`: `StringDecoder("utf8")` / `setEncoding("utf8")` auf `stdout`; JSON-`null`-Body absichern.
- [x] `server/imageGen.ts`: `mkdirSync` vor `jobs.set(...)`; `.catch(...)` an Background-Chain; JSON-`null`-Body absichern.
- [x] `server/botStyle.ts` & `server/reactions.ts`: JSON-`null`-Body absichern (`parsed && typeof parsed === "object" && !Array.isArray(parsed)`).
- [x] `src/components/InChatPromptCards.tsx` (`PocketPageViewer`): `stopSpeaking()` bei `Escape` und beim Schließen/Wechsel während `fetch`.
- [x] `src/components/SafeMarkdown.tsx` (`AudioMediaPlayer`): `onEnded`/`onPause` ignorieren solange `!blobUrlRef.current`; `onPlay={acquireSession}`.
- [x] `src/components/PdfViewer.tsx`: `useModalDialog` (Escape stoppt Propagation), Doppel-Tippen-Zoom nur bei stationärem Tap in der Nähe, Reset bei `src`-Wechsel + `AbortController`.
- [x] `src/components/BrowserDesktopView.tsx`: Escape in Capture-Phase mit `stopPropagation()`/`preventDefault()` (oder `useModalDialog`); `setTeachOpen(true)` im `stopTeach`-`catch`.
- [x] `src/components/ConnectorsView.tsx`: `handleSaveQuickEmail` behandelt abgelehnten Test als Fehler; `handleInstallCatalogMcp` gibt `Promise<boolean>` zurück.
- [x] `src/components/RoutinesView.tsx`: Detailansicht übergibt rohen Zeitplan-String an `recommendRoutineModelTier`.
- [x] `src/components/FeedView.tsx`: `prevIdsRef` bei `res.refreshing` füllen, Banner-Timer sauber über `showBanner` / Ref-Cleanup verwalten, `handleRemoveWish` bei Fehler zurückrollen.
- [x] `src/components/SharedFilesSheet.tsx`: `loadSeqRef` gegen Race-Conditions bei schnellem Ordnerwechsel.
- [x] `src/lib/useVisualViewport.ts`: `handleOrientation` schützt `baselineHeight` bei fokussiertem Textfeld.
- [x] `src/lib/useHandoffs.ts`: Reset-Key enthält `id`/`timestamp` + `content`.
- [x] `src/lib/tts.ts`: `if (gen !== generation) return;` nach `await loadServerVoices()`.
- [x] `src/lib/speechDictation.ts`: Restart-Timer speicher- & abbrechbar machen, `this.rec !== rec`-Guard in `onend`.
- [x] `src/lib/freshSessions.ts`: Ergebnisse der 3 Titel-Calls prüfen (`res.ok`) und Fehler werfen, wenn keiner erfolgreich war.

---

## Verifikation & Deploy
1. `npm run typecheck`
2. `npm test`
3. `npm run build`
4. Version in `package.json`, `package-lock.json`, `server/version.ts` (via `scripts/write-version.mjs`), `PROJECT.md`, `README.md`, `README.de.md` auf `4.61.0` aktualisieren.
5. Commit, Tag `v4.61.0`, Push nach `origin` (`feat/team-453`, `feat/hermes-pocket-mvp`, `main`).
6. Live-Deploy (Backup von `dist` + `dist-server`, neue Builds hochladen, `hermes-pocket.service` neu starten, HTTP 200 prüfen).
