<div align="center">
  <img src="public/icon-512.png" alt="Hermes Bots" width="128" height="128" style="border-radius: 30px;" />
  <h1>Hermes Bots</h1>
  <p><em>Your Hermes Agent, in your pocket.</em></p>
  <p>Private, mobile-first PWA &amp; BFF for your self-hosted Hermes Agent</p>

  <p>
    <a href="README.de.md"><strong>🇩🇪 Deutsche Version lesen</strong></a> ·
    <a href="#quick-install">⚡ 1-Line Installer</a> ·
    <a href="#tailscale-recommended">🔒 Tailscale Security</a> ·
    <a href="#supported-ai-providers">🤖 AI Providers</a> ·
    <a href="#auto-updater">🔄 Auto-Updater</a>
  </p>

  <p>
    <img alt="Version" src="https://img.shields.io/badge/version-4.30.0-f59e0b?style=flat-square" />
    <img alt="Node" src="https://img.shields.io/badge/node-20%2B-34d399?style=flat-square" />
    <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5-38bdf8?style=flat-square" />
    <img alt="Tailscale Recommended" src="https://img.shields.io/badge/Tailscale-Recommended-6366f1?style=flat-square" />
  </p>
</div>

<p align="center">
  <img src="docs/screenshots/hero-overview.svg" alt="Hermes Bots Mobile &amp; Split-Screen Preview" width="100%" />
</p>

---

## Why Hermes Bots?

**Hermes Bots** turns your self-hosted **Hermes Agent** into a fast, native-feeling mobile messenger for iPhone, iPad, Foldable / iPhone Duo, and desktop — while keeping **100% of your chats, bots, routines, media, and API keys on your own server**.

<p align="center">
  <img src="docs/screenshots/features-grid.svg" alt="Hermes Bots Key Features" width="100%" />
</p>

### Highlights
- **Chief Bot &amp; Pinned Showcase:** Pin your primary coordinator bot (with ★ Chief badge) and favorite bots right at the top, synced across devices.
- **Inline Bot Media &amp; Gallery:** Bot-generated images (`MEDIA:/...`), audio, video, and files render directly inside chat bubbles — with 1-tap **Copy Image**, native iOS **Share / Save to Photos**, and a per-bot **Media Gallery**.
- **Newspaper-Style Briefings &amp; Read-Aloud:** Sandboxed HTML morning briefings (`bin/publish-page` + bundled `pocket-page` skill) with KPI overview tiles, lead story, live rain radar + hourly forecast strip, collapsible routines/sources, in-app page navigation, and a header **Read-Aloud (TTS)** button (local Piper or ChatGPT voices).
- **Smart 3-Zone Approvals &amp; History:** Push approval cards (`bin/ask-approval`) with read-only auto-approval, 1-tap per-bot allowlist rules, strict red-zone protection (outgoing mail, purchases, deletions), and an approval history log under **Account → Sicherheitsfreigaben**.
- **Interactive Checklists:** Tappable **shopping &amp; to-do checklists** (`[CHECKLIST: ...]`) synced on your server.
- **Result cards:** shopping and search results with links show up as swipeable preview cards (picture, title, price) right in the chat.
- **Memory view:** see and delete what each bot remembers about you (and its own notes), with a server-side backup before every deletion.
- **Own browser per bot:** a bot (e.g. a private shopping bot) can get its own Chromium container with its own logins, while the others share the research browser.
- **AI pictures &amp; saved wallpapers:** Generate bot profile pictures, group pictures and chat wallpapers (Anime, Fantasy, Cyberpunk, …) through your ChatGPT login via Hermes, keep several wallpapers and switch between them. Briefings start fresh every month, and the daily backup also keeps your bots' settings (never credentials).
- **Voice Dictation &amp; iOS Siri Shortcuts:** Speak directly into the composer or trigger your bots via **“Hey Siri”**, iPhone Action Button, or CarPlay using a dedicated Bearer token.
- **Private Bot Vault:** Isolate sensitive bots behind a server-synced PIN hash — hidden from the main list, excluded from Briefings, and **hard-blocked from Web Push &amp; Siri on the server**.
- **Granular Web Push:** Master toggle + per-bot push switches, unread counters, floating in-app toasts, and iOS Home Screen badges.
- **iPhone &amp; iPhone Duo Ready:** Edge swipe-back gesture, pull-to-refresh, per-bot draft auto-save, in-chat search with jump-to-match, message quote-reply, and adaptive 2-column split-screen layout for wide/foldable screens.
- **Live status you can read at a glance:** a breathing ring around a bot's avatar while it works — **orange** for you, **green** for another bot, **violet** for a routine — plus a live strip with the current step and the page it is on.
- **Bots that work together:** hand-off cards ("Nina → Mia"), a **shared folder** you and all bots can read and write, summary cards after bigger tasks, and a tasks overview (working now, next routines, last runs).
- **Live shared browser:** watch and help in the bots' real browser, tap **"I'm done"** to hand back, or **teach a task** by doing it once (passwords are never recorded).
- **Calm, modern design:** animated sheets, grouped lists, soft sounds for replies, quick actions, and a self-check plus crash notification for the server.

---

## ⚡ Quick Install

Install Hermes Bots on your Linux/macOS server (where Hermes Agent is running) with one command:

```bash
curl -fsSL https://raw.githubusercontent.com/Strugglechen1337/Hermes-Bot/main/scripts/install.sh | bash
```

What the installer does:
1. Checks Node.js 20+ and Git.
2. Clones Hermes Bots into `~/hermes-bots` (or updates without touching `.env` / `.data/`).
3. Builds the web PWA and Node BFF server (`npm ci && npm run build`).
4. Binds strictly to `127.0.0.1:9135` and installs a `systemd --user` service with lingering enabled so **Hermes Bots auto-starts cleanly after server reboots**.

---

## 🧰 Full install guide: app + live bot browsers

A fresh Hermes server, step by step: [`docs/INSTALL.md`](docs/INSTALL.md) · [Deutsch](docs/INSTALL.de.md).
**Let your AI do it:** give it [`docs/INSTALL-FOR-AI.md`](docs/INSTALL-FOR-AI.md), a playbook with checks, safety rules and what to ask you.

```bash
# app + the two Docker browsers (shopping with logins, read-only research) + private Tailscale link + check, in one go
curl -fsSL https://raw.githubusercontent.com/Strugglechen1337/Hermes-Bot/main/scripts/install.sh | bash
# on a bare machine let it fetch Node.js and Docker too:  ... | bash -s -- --install-deps
```

Afterwards you only create your bots and add your AI key in the app. New bots get the research browser automatically.

---

## 🔒 Tailscale Recommended (Best Security Setup)

We **strongly recommend running Hermes Bots behind [Tailscale](https://tailscale.com/)** instead of exposing ports to the public internet:

```bash
tailscale serve --bg --https=8444 http://127.0.0.1:9135
```

**Why Tailscale is the best fit:**
- **Zero open router ports:** Your server stays completely invisible to the public internet.
- **Automatic valid HTTPS:** Required by iOS Safari for Home Screen PWAs, Web Push notifications, and Microphone access.
- **Private tailnet access only:** Only your own signed-in devices (iPhone, iPad, laptop) can reach the URL.
- **Survives reboots:** `tailscale serve --bg` persists automatically across server restarts.

Then open your `https://<your-machine>.ts.net:8444` link in **Safari on iPhone** → **Share** → **Add to Home Screen**.

---

## 🤖 Supported AI Providers

Connect the most popular AI providers directly from **Account → AI Providers &amp; API Keys** (write-only into your server's protected `.env` — keys are never stored in the browser):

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

## 🔄 Auto-Updater

- **In-App Check:** Open **Account → Check for Updates** to compare your installed version against the latest GitHub Release.
- **One-Command Safe Update** (never touches `.env`, `.data/`, or Hermes profiles):

```bash
cd ~/hermes-bots && bash scripts/update.sh
```

---

## 🎙️ iOS Shortcuts / Siri Setup

1. In Hermes Bots, open **Account → iOS Kurzbefehle / Siri → Setup** and copy the **Auth-Header**.
2. In the Apple **Shortcuts** app, add **Get Contents of URL**:
   - **URL:** `https://<your-tailnet-host>:8444/api/pocket/shortcut`
   - **Method:** `POST`
   - **Header:** `Authorization` → paste the copied `Bearer ...` header
   - **JSON Body:** `{"bot": "nova-chief", "text": "<Dictated Text>"}`
3. Add **Speak Text** on the `reply` field — now you can ask your bots hands-free via Siri!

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
