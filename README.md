<div align="center">
  <img src="public/icon-512.png" alt="Hermes Bots" width="128" height="128" style="border-radius: 30px;" />
  <h1>Hermes Bots</h1>
  <p><em>Your Hermes Agent, in your pocket.</em></p>
  <p>Private, mobile-first PWA &amp; BFF for your self-hosted Hermes Agent</p>

  <p>
    <a href="README.de.md"><strong>🇩🇪 Deutsche Version lesen</strong></a> ·
    <a href="#-screenshots--showcase">📸 Showcase</a> ·
    <a href="#-all-features">✨ Features</a> ·
    <a href="#-quick-install-manual-or-ai-guided">⚡ 1-Line &amp; AI Install</a> ·
    <a href="#-tailscale-recommended-best-security-setup">🔒 Tailscale</a> ·
    <a href="#-supported-ai-providers">🤖 AI Providers</a>
  </p>

  <p>
    <img alt="Version" src="https://img.shields.io/badge/version-4.78.3-f59e0b?style=flat-square" />
    <img alt="Node" src="https://img.shields.io/badge/node-20%2B-34d399?style=flat-square" />
    <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5-38bdf8?style=flat-square" />
    <img alt="CI" src="https://github.com/Strugglechen1337/Hermes-Bot/actions/workflows/ci.yml/badge.svg" />
    <img alt="Tailscale Recommended" src="https://img.shields.io/badge/Tailscale-Recommended-6366f1?style=flat-square" />
  </p>
</div>

## What's new in 4.62.0 – 4.78.0

- **Chats run like a messenger (`4.62.0`):** Your message appears at once and stays in place, several quick messages keep their order, messages written offline are sent once the connection is back, a lost confirmation no longer leads to a double send, and an answer continues without gaps after a dropped connection. Typing stays fluid in long chats. The same goes for groups.
- **Calmer interface (`4.63.0`):** Account settings are down from ten entries to six unfolding rows in clear groups. The Feed starts with one row of categories, with wishes and refilling behind one button. Routines show the list first. In a chat, one line of constant height says what the bot is doing, and there is one stop button.
- **Bookmarks removed (`4.64.0`):** Pin a message in its chat instead. The hub is now a short list: briefings, tasks, packages, shared folder and connectors.
- **Swipe through the Feed (`4.65.0`):** One big card at a time. Right (or the heart) saves it as a favourite and asks for more like it, left means never again, and "Drin lassen" leaves it in for later. On a computer, click the buttons or drag with the mouse. Every step can be undone. Appointments, mail and notices are only marked as done.
- **Compact mode works everywhere (`4.65.1`):** Chat messages and the bot list now really move closer together; in the chat the switch used to do the opposite.
- **Back from favourites, and nine bugs fixed (`4.65.2`, `4.65.3`):** An arrow at the top left, or another tap on Feed, leads back to all cards. Swipes are saved even if you leave at once or one request hangs, the Feed says when it could not be loaded, and an answer no longer shows parts twice after a reconnect.
- **Watch pictures appear (`4.66.0`):** While the AI makes profile pictures or backgrounds, a bar fills up and light billows in the empty tiles. Every picture shows up as soon as it is done and can be taken right away.
- **Full width on a folded iPhone Duo (`4.66.1`):** Sheets no longer leave an empty strip at the right; only the title next to the clock keeps its distance and stays in place while scrolling.
- **Navigation below the clock on a folded iPhone Duo (`4.67.0`):** Today, Bots, Feed, Groups and Routines stand in the strip at the right; pages get the room at the bottom.
- **Navigation beside open chats on a folded iPhone Duo (`4.68.0`):** one tap leads from a bot or group chat to every main page; an unfinished message is kept.
- **Locking the phone costs no progress (`4.69.0`):** AI pictures are finished on the server and are there again after unlocking, after closing the window and after a restart of the app; a chat or group whose bots are working opens again by itself and shows the current tool and step.
- **A notification when the pictures are ready (`4.70.0`):** Close the window or lock the phone while the AI is making pictures. A notification tells you when they are done, and a tap leads straight to them, on any of your devices. None comes while you are watching or once you have taken one, and private bots never send any. Notifications about the Feed and about failed routines now open their page, too.
- **A different person every time (`4.70.1`–`4.70.3`):** Each suggested profile picture gets its own randomly chosen hair, skin, eyes, face and age, so the AI no longer keeps painting the same face. Women are always slim and in their mid twenties. What you type yourself comes first.
- **Share to a bot (4.71.0):** An iOS Shortcut in the share sheet sends a link from Instagram, YouTube, Safari and others into a bot's normal chat, with an optional note. The Shortcut finishes at once, and the answer arrives as a push.
- **Own picture style (4.72.0):** With the style “Eigener”, only your own description counts, for profile, group and background pictures.
- **Favourites tidy themselves up (4.73.0):** Notices such as parcels, appointments and mail leave the favourites two days after the heart and do not count as a wish for more of them. Tips and ideas stay until you remove them.
- **Over means gone (4.74.0):** A Feed card that names an event or a deadline leaves by itself after its last day, favourites included. Cards without a date stay.
- **Fewer repeats (4.75.0):** A tip that closely resembles a card of the last 7 days does not come back under a new title. Notices, appointments and mail always get through.
- **Logins without thinking about it (4.76.0):** Every bot first looks for a login itself, in what you entered before and in 1Password if connected. If it finds nothing, one card with one field appears, also in groups and when you open the chat later. One answer is enough for all bots (private ones excluded).
- **Take over the browser (4.77.0):** When a bot meets a robot check or something else only a person may do, a card "Browser übernehmen" appears. It stays until you are done, also in groups and when you open the chat later. Then the bot finishes the task by itself.
- **One bot per job (4.78.0):** Appointments, shopping, mail, news, research, IT and code each have one responsible bot. The others hand the task over once and tell you who does it. A login can be reserved for one bot.

## What's new in 4.61.0

- **Large bug-fix round (`4.60.2`–`4.61.0`):** Open 2FA and approval requests survive switching apps, streaming answers are neither lost nor doubled on wake-up, pins and reactions persist, and liked feed cards are never pruned.
- **Private vault sealed:** Every way into a private chat (link, push, bookmark, search) asks for the PIN first, also on a new device; signing out locks it at once.

## What's new in 4.60.1

- **Reliable iOS &amp; Desktop Web Push:** `sw.js` now always presents every incoming push via `showNotification()` (preventing Apple WebKit's 3-strike silent-push revocation and stale-visibility drops on locked iOS PWAs) and handles `pushsubscriptionchange`; server pushes now use `urgency: "high"` with a 24-hour TTL and never skip Desktop on Test-Push or approvals; and logging in automatically updates `/sw.js` and heals revoked iOS subscriptions.

## What's new in 4.60.0

- **Photos & files in group chats:** Group rooms now support attaching up to 8 photos or files (picker or clipboard paste) via Hermes `/api/chat/file-upload`, rendering them inline as `MEDIA:` previews for every bot in the room and freeing local preview blobs automatically.
- **Dismissed Feed cards stay hidden:** Dismissing a Feed card (`×`) now suppresses duplicate re-creation of that title for the full 7-day retention window instead of returning on the next refresh.

## Connect 1Password (optional)

1. Install 1Password's command line tool (`op`, 2.18 or newer) on the server from 1Password's own package source.
2. In 1Password create a vault only for the bots and move just those logins into it that they may use. Every non-private bot can read all of it.
3. On 1Password.com create a service account with **read-only** access to that vault and copy its token (`ops_…`). 1Password shows it once, and its vaults and rights cannot be changed later. Logins you add to the vault afterwards are found without further steps.
4. In a bot chat open **+ → Geheimnis**, paste the token and save. The app recognises it by itself.

`bin/find-login "<service>"` then searches both places. Only names are remembered on disk, never values.

## Highlights from 4.55.0 – 4.59.2

- **Faster & calmer chats (`4.55`–`4.56`, `4.59.2`):** Batched 32 ms streaming, lazy-loaded `DirectChatView` (smaller main bundle), paused background polls when hidden, raw routine handovers stay hidden while the bot composes its reply, and unfinished card tags stay out of streaming text.
- **Today search & desktop polish (`4.58`–`4.59`):** Synonym search on Today with direct `Browser · <bot>` launch, desktop Quick Bots card, centred desktop Routines column, full keyboard dialog support (`useModalDialog`), and higher contrast for small labels & paused routines.
- **Verified backups & route auth (`4.57`, `4.58.4`, `4.59.1`):** Backups are verified readable via `tar -tzf`, the media route blocks credential/token filenames, and an automated test suite verifies login & Same-Origin enforcement across every `/api/pocket/*` route.

## What's new in 4.54.0

- **Live status per request:** while a bot waits for its teammates, each card shows what Hermes knows about that very request: queued, working on it, or waiting for your approval or answer in that bot's chat. Before, the card could only tell whether the other bot was busy at all.

## What's new in 4.53.2

- Bot collaboration cards say "No reply" as soon as Hermes reports that the wait for an answer is over, and show the reason in a short form that fits on a phone.

## What's new in 4.53.1

- **Bot collaboration cards** show why a request is still open, for example "waiting for approval" or "unreachable". Open requests from an earlier conversation read "No reply".
- Cards open with their status right away instead of briefly showing "status open". A combined background notice from Hermes is no longer treated as your message.

## What's new in 4.53.0

- **Bot collaboration** in the direct chat: one compact card per request shows who asked whom and a status per bot (reply received, finished without reply, not answered, status open). The request text folds out on demand, and each bot name jumps to that bot.
- **Honest status:** "reply received" appears only when Hermes returns an outcome that matches the request by ID. It does not confirm the task is done. Without a reliable match the card says "status open". Reply text is not stored, and private bots show as "Private bot".

## What's new in 4.52.0

- **Today** aligns desktop navigation above the two columns. Mobile navigation stays at the bottom.
- **Chat history** filters loaded titles and previews. Archive older conversations locally and restore them from the archive. Only session IDs are stored per account and bot on this device. Private bots, the main chat and the current chat cannot be archived.
- **Media** supports filename search above six entries. Direct chats now report files exceeding the eight-attachment limit.
- **Desktop** supports Ctrl or Cmd plus Alt and F for chat search, H for history or M for media.

## What's new in 4.51.1 &amp; 4.51.0

- **Friendly bot names &amp; in-app confirmations (`4.51.1`):** Today, the task board, and cross-view task/routine search display each bot's friendly name instead of internal profile IDs (while matching both in search), and task-board actions use the calm in-app `ConfirmSheet` instead of native browser alert dialogs.

- **BFF security & vault isolation:** Static asset serving verifies real relative paths (blocking sibling-prefix traversal and escaping symlinks), Same-Origin checks fall back to `Referer` when `Origin` is omitted, and global briefing/approval listings strictly exclude private bots.
- **Collision-safe stores & bounds:** Reactions, checklists, approvals, UI preferences, and memory edits write via unique atomic temp files, reject prototype keys (`constructor`/`prototype`/`__proto__`), cap per-session reaction keys, and enforce early payload limits (`413`).

## What's new in 4.50.0

- **Steadier group chats & drafts:** Group rooms keep typed drafts across tab switches and disconnects, catch up incrementally on brief WebSocket reconnects or screen wake without blanking rendered messages, and pause unconfirmed sends (preserving quote replies) so bots are not triggered twice.
- **Reconnect & iOS polish:** Answered or cancelled in-chat approvals no longer replay after a mobile reconnect, the offline outbox isolates state cleanly across profile changes, and sheet selects/textareas and Feed wish inputs enforce 16 px on small screens to prevent iOS Safari auto-zoom.

## What's new in 4.49.0

- **Media & memory cleanup:** Sent camera attachment previews release their in-memory blobs as soon as stored chat history replaces the bubble. Closing the PDF reader, media gallery, audio/video players, private vault, or account session promptly releases canvas, decoder, and prefetched chat memory; chat and gallery images decode asynchronously.
- **Deduplicated background notifications:** Browser-triggered background chat notifications coordinate with the server watcher so replies do not alert twice, silent and emoji-reaction acknowledgements stay quiet, visible windows suppress redundant OS chat banners on the active device, and reading a group chat clears its notification. In-chat approvals, security codes, and bot questions use dedicated tags so quiet hours never mute them.

## What's new in 4.48.0

- **Send status** shows when the latest outgoing chat message is accepted by the gateway. This does not indicate that anyone read it.
- **Lost acknowledgements** pause text retries. Check the conversation before resending, as the bot may already be working. Attachments show a warning. Text queued before transmission still retries automatically when the connection returns.
- **Long conversations** reuse previous visibility checks. Stalled connection attempts restart after 15 seconds.

## Search and appearance in 4.47.0

- **Today → Search everywhere** searches bots, chats, tasks, routines, briefings and shared files from two characters. Task and routine results open filtered views.
- **Daily report** puts failures first. Other reports and completed tasks are collapsed by default.
- **Bots** shows pending approvals. Swipe left on a list entry to pin or hide it. Hiding requires confirmation. Restore hidden bots in account settings.
- **Account → Start page & appearance** offers three chat text sizes, four accent colors and optional previews for long replies. Choices are saved on this device.

## Chat and bot settings

Use **+** for attachments, browser access and secrets. **…** opens search, history, media, model and bot settings. Reload history under **Weitere Optionen**. In bot settings, tap the avatar to change the picture or the model name to choose a model. Saving a profile updates only edited fields.

Sample screens with test data

<p align="center">
  <img src="docs/screenshots/chat-menu-462.png" width="270" alt="Chatmenü" />
  <img src="docs/screenshots/bot-profile-462.png" width="270" alt="Bot-Einstellungen" />
</p>

## What's new in 4.46.1

**Heute** shows up to two active bots and the next routine. Open the daily report to review failures first. Open tasks on demand. **Account → Startseite & Ansicht** lets you start on the bot list and switch to compact mode. Notification settings and models & memory are in the account menu. Reload history from chat options.

Screenshots use sample data.

<p align="center">
  <img src="docs/screenshots/today-446.png" width="270" alt="Heute" />
  <img src="docs/screenshots/report-446.png" width="270" alt="Tagesbericht" />
</p>

## What's new in 4.46.0

Enable **Heute → Aufgaben → Geräte synchronisieren** on each device signed into the same Hermes account. The first activation imports tasks for visible bots, including notes. Turning sync off returns to the separate local list and retains the server copy. Offline changes are queued. Simultaneous edits produce a conflict copy for manual review. Search by title, notes or bot, reopen a linked chat or reassign a task outside the active stage.

**Konto → Benachrichtigungen** now includes device-specific Web Push options for grouping and overnight silence (22:00–07:00 local time). Approvals and operational alerts keep their defaults. Browser and OS support varies.

## What's new in 4.45.0

Open **Heute** for live activity, approvals, today's routine report, model information and a local task board. Use **Ctrl/Cmd + K** to find a bot or action. Turn a task into a draft and confirm it in chat. The board tracks acknowledged submissions and marks matching replies for review. Status can also be updated manually.

The outbox keeps queued texts until acknowledgment and retries transient failures with backoff. Private drafts and private queued messages are transient. Task notes, display settings and spending thresholds are stored on this device. Thresholds use reported costs for rolling 24-hour or 30-day windows. They do not stop billing.

<p align="center">
  <img src="docs/screenshots/hero-overview.svg" alt="Hermes Bots Mobile &amp; Split-Screen Preview" width="100%" />
</p>

---

## Why Hermes Bots?

**Hermes Bots** turns your self-hosted **Hermes Agent** into a fast, native-feeling mobile messenger for **iPhone, iPad, Foldable / iPhone Duo, and Desktop** — while keeping **100% of your chats, bots, routines, media, browser logins, and API keys private on your own server**.

<p align="center">
  <img src="docs/screenshots/features-grid.svg" alt="Hermes Bots Complete Feature Grid" width="100%" />
</p>

---

## 📸 Screenshots &amp; Showcase

### Morning Newspaper Briefings &amp; Read-Aloud (`v4.29+`)
<p align="center">
  <img src="docs/screenshots/morning-newspaper.svg" alt="Morning Newspaper Briefing with KPI Grid, Lead Story, Live Rain Radar and TTS Read-Aloud" width="100%" />
</p>

### Smart 3-Zone Approvals, Voice, Live Browsers &amp; Nightly Auto-Handover (`v4.27–v4.30`)
<p align="center">
  <img src="docs/screenshots/security-approvals-handover.svg" alt="Smart 3-Zone Security Approvals, Nightly Auto-Handover, Voices and Live Docker Browsers" width="100%" />
</p>

---

## ✨ All Features

### 💬 Mobile Messenger &amp; Multi-Bot UX
- **Chief Bot &amp; Pinned Showcase:** Pin your primary coordinator bot (★ Chief badge) and favorite bots at the top, synced across devices.
- **Adaptive Split-Screen &amp; iPhone Comfort:** Edge swipe-back gesture, pull-to-refresh, per-bot draft auto-save, global &amp; in-chat search with jump-to-match, message quote-reply, emoji reactions, pinned messages, configurable 1-tap quick prompts, and 2-column split-screen for wide/foldable displays.
- **Live Activity Rings:** Breathing avatar rings show at a glance what a bot is doing — **orange** for you, **green** for another bot, **violet** for a scheduled routine — plus a live status strip showing the current step.
- **Multi-Bot Groups &amp; Teamwork:** Hosted group chat rooms, bot-to-bot hand-off cards, a **shared workspace folder** for you and all bots, interactive **checklists** (`[CHECKLIST: ...]`), swipeable **shopping/search result cards**, and a live **package tracker** (`Pakete`).
- **Inline Media, Videos &amp; Pinch-Zoom PDFs:** Bot-generated images (`MEDIA:/...`), videos, audio, and files render directly inside chat bubbles — with 1-tap Copy, native iOS Share / Save to Photos, a per-bot **Media Gallery**, and a sharp pinch-to-zoom PDF viewer.
- **Bot Memory &amp; Writing Style:** Inspect and delete individual bot memories (with automatic server-side backups before every deletion) and customize each bot's tone, length, and emoji style.

### 📰 Morning Newspaper Briefings (`bin/publish-page` + `pocket-page` Skill)
- **Digital Newspaper Layout:** Bundled `bin/publish-page` and `pocket-page` skill turn structured JSON into a calm dark-mode newspaper with **2×2 KPI tiles**, a **Lead Story** card, reading-time estimate, and curated news sections.
- **Live Rain Radar &amp; Hourly Forecast:** Embedded Windy live rain radar paired with a compact 4-column hourly precipitation strip and clean source attribution right below the map.
- **Collapsible Accordions &amp; In-App Page Links:** Routines and technical status checks fold into clean `<details>` accordions. Links between briefings open seamlessly inside the app with a back button — even inside the opaque CSP sandbox.
- **1-Tap Briefing Read-Aloud:** Listen to your morning briefing over coffee via the viewer's header speaker button (automatically skips collapsed routines and footnotes).

### 🎙️ Voice Dictation, ChatGPT &amp; Local Piper Voices, iOS Siri
- **Local `faster-whisper` Dictation:** Fast on-server voice-to-text with automatic **20-minute idle shutdown** (frees ~500 MB RAM when unused; respawns on next mic tap).
- **Voice Messages &amp; Per-Bot Voices:** Send voice messages and have bots reply aloud using **ChatGPT voices** (`gpt-4o-mini-tts` via optional write-only OpenAI TTS key) or **100% local Piper voices** (`scripts/install-voices.sh`) as automatic fallback.
- **iOS Shortcuts / Siri:** Trigger bots via **“Hey Siri”**, iPhone Action Button, or CarPlay using a dedicated constant-time Bearer token (private bots hard-blocked).

### 🛡️ Smart 3-Zone Approvals &amp; Private Vault
- **3-Zone Traffic-Light Guardrails:**
  - 🟢 **Green (Auto):** Read-only web/file/IMAP inbox checks run smoothly without nagging.
  - 🟡 **Yellow (Direct / 1-Tap Allow):** Direct user instructions run without double-confirming; non-critical prompts offer a **1-tap “Allow for \<Bot\> in future”** rule button.
  - 🔴 **Red (Always Ask):** Outgoing/mutating email, purchases/orders, deletions, and system/SSH paths are hard-protected and **always** require your explicit approval.
- **Push Approvals &amp; Audit History:** Background bots request approval via `bin/ask-approval`, sending a native push card (`Freigeben` / `Ablehnen`) with a history log under **Account → Sicherheitsfreigaben**.
- **Private Bot Vault:** Isolate sensitive bots behind a server-synced PIN hash — hidden from the main list, excluded from briefings, and **hard-blocked from Web Push, Siri &amp; shared browsers on the server**.

### 🌐 Live Shared &amp; Isolated Docker Browsers
- **Two Preconfigured Containers:** A persistent **shopping browser** (`:9223`, keeps shop logins) and a read-only **research browser** (`:9224`, auto-assigned to non-private bots), complete with weekly update &amp; daily login backup timers.
- **Own Browser Per Bot:** Give any bot (including private bots) its own isolated Chromium container in one click.
- **Watch, Help &amp; Teach Live:** Open a bot's live browser right inside the app, complete 2FA logins yourself (sessions survive iOS app-switching for up to 170s), tap **“Ich bin fertig”**, or record a task once so the bot turns it into a reusable skill (passwords are never recorded).

### 🔄 Nightly Auto-Handover, Backups &amp; Reliability
- **Nightly Auto-Handover (`04:00`):** Automatically summarizes idle non-private chats with ≥ 500 messages into a fresh, fast session via official `hermes chat` CLI while keeping the old chat in history — skipping active chats (< 30 min), pending approvals, open questions, and private bots. Toggleable under **Account → Auto-Übergabe (Nachts)**.
- **Daily App &amp; Bot Config Backups:** Automatic daily `.tgz` archives (7-day rotation, mode `0600`) for app data, shared files, and bot configs (never credentials).
- **Zero-Hiccup Live Updates:** Missing `/assets/*` hashes return clean HTTP 404 and trigger a guarded 1-time reload on `vite:preloadError`, so backgrounded iOS PWAs recover cleanly after deploys.

---

## ⚡ Quick Install (Manual or AI-Guided)

### Option 1: Install manually (1 command)
Run on your Linux/macOS server where **Hermes Agent** is already running:

```bash
curl -fsSL https://raw.githubusercontent.com/Strugglechen1337/Hermes-Bot/main/scripts/install.sh | bash
```

On a fresh machine without Node.js or Docker, let the script install them too (Docker requires `sudo`):

```bash
curl -fsSL https://raw.githubusercontent.com/Strugglechen1337/Hermes-Bot/main/scripts/install.sh | bash -s -- --install-deps
```

**What the installer sets up automatically:**
1. Clones/updates Hermes Bots into `~/hermes-bots` (without touching `.env` or `.data/`), builds web PWA + Node BFF (`npm ci && npm run build`).
2. Installs &amp; enables `systemd --user` auto-start (`hermes-bots.service` + `loginctl enable-linger`), bound strictly to `127.0.0.1:9135`.
3. Makes bot CLI tools executable (`bin/publish-page`, `bin/send-push`, `bin/ask-approval`) and syncs the bundled **`pocket-page` newspaper skill** into `~/.hermes/skills/pocket-page` and existing bot profiles (`scripts/sync-skills.sh`).
4. Installs the two **Docker bot browsers** (shopping + research) with weekly update &amp; daily backup timers (skip with `--no-browsers`).
5. Publishes private HTTPS via **Tailscale Serve** (`:8444 → 127.0.0.1:9135`) if Tailscale is logged in, and runs `scripts/doctor.sh`.

### Option 2: Let your AI install it 🤖
Give your coding agent (Codex, Claude, Antigravity, etc.) this repository and **[`docs/INSTALL-FOR-AI.md`](docs/INSTALL-FOR-AI.md)** — a step-by-step playbook with preflight checks, safety rules, explicit user confirmations, and end-to-end verification.

Full step-by-step human guides: **[`docs/INSTALL.md`](docs/INSTALL.md)** · **[`docs/INSTALL.de.md`](docs/INSTALL.de.md)**

---

## 🔒 Tailscale Recommended (Best Security Setup)

We **strongly recommend running Hermes Bots behind [Tailscale](https://tailscale.com/)** instead of exposing ports to the public internet:

```bash
tailscale serve --bg --https=8444 http://127.0.0.1:9135
```

- **Zero open router ports:** Invisible to the public internet.
- **Automatic valid HTTPS:** Required by iOS Safari for Home Screen PWAs, Web Push, and Microphone access.
- **Private tailnet access only:** Only your own signed-in devices can reach the URL.
- **Survives reboots:** `tailscale serve --bg` persists automatically across restarts.

Open `https://<your-machine>.ts.net:8444` in **Safari on iPhone** → **Share** → **Add to Home Screen**.

---

## 🤖 Supported AI Providers

Configure providers directly in **Account → AI Providers &amp; API Keys** (write-only into your server's protected `.env` — keys are never sent back to the browser):

| Provider | Env Variable | Popular Models |
| --- | --- | --- |
| **OpenAI** | `OPENAI_API_KEY` | GPT-5, GPT-4.1, o3, o4-mini |
| **Anthropic Claude** | `ANTHROPIC_API_KEY` | Claude Sonnet 4.5, Claude Opus 4 |
| **Google Gemini** | `GEMINI_API_KEY` | Gemini 2.5 Pro, Gemini 2.5 Flash |
| **xAI Grok** | `XAI_API_KEY` | Grok 4, Grok 3, Grok Vision |
| **OpenRouter** | `OPENROUTER_API_KEY` | 200+ models via one API key |
| **DeepSeek** | `DEEPSEEK_API_KEY` | DeepSeek R1, DeepSeek V3 |
| **Mistral AI** | `MISTRAL_API_KEY` | Mistral Large, Codestral |
| **Groq** | `GROQ_API_KEY` | Ultra-fast Llama 4 &amp; Qwen |
| **Ollama (Local)** | `OLLAMA_BASE_URL` | 100% local models on your own hardware |

Every bot can use its own model + automatic fallback provider (e.g. Anthropic fallback when rate limits hit).

---

## 🔄 Auto-Updater &amp; Diagnostics

- **In-App Update Check:** **Account → Check for Updates** compares your installed version against GitHub Releases.
- **One-Command Safe Update** (never touches `.env`, `.data/`, or Hermes profiles; automatically re-syncs bot tools &amp; skills):
  ```bash
  cd ~/hermes-bots && bash scripts/update.sh
  ```
- **System Check anytime:** `bash ~/hermes-bots/scripts/doctor.sh` (or in-app under **Account → Systemcheck**).

---

## 🎙️ iOS Shortcuts / Siri Setup

1. Open **Account → Teilen, Kurzbefehle & Siri → Einrichten** and copy the **Auth-Header**.
2. In the Apple **Shortcuts** app, add **Get Contents of URL**:
   - **URL:** `https://<your-tailnet-host>:8444/api/pocket/shortcut`
   - **Method:** `POST`
   - **Header:** `Authorization` → paste the copied `Bearer ...` header
   - **JSON Body:** `{"bot": "nova-chief", "text": "<Dictated Text>"}`
3. Add **Speak Text** on the `reply` field — hands-free Siri access ready!

**Share sheet:** the step-by-step guide with copy buttons is in **Account → Teilen, Kurzbefehle & Siri**. The Shortcut posts `{"bot": "<name>", "note": "<optional>", "text": "<link>"}` to `/api/pocket/share` with the same header.

---

## Development &amp; Tests

```bash
npm install
npm run typecheck
npm test
npm run build
```

## Security Model
- Hermes Agent remains the single source of truth for authentication, bots, sessions, groups, and routines.
- All BFF endpoints (`/api/pocket/*`) enforce Hermes session cookies (or dedicated constant-time Bearer token for `/api/pocket/shortcut`), strict Same-Origin checks on mutations, and path allowlists blocking `.env`, `config.yaml`, databases, logs, and vaults.
- Briefings render inside CSP-sandboxed iframes without `allow-same-origin`.
