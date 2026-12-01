# Install Hermes Bots (app + shared bot browsers)

One script on a Linux server that already runs a **Hermes Agent**. About 10 minutes.
Prefer to let your AI do it? Give it [`INSTALL-FOR-AI.md`](INSTALL-FOR-AI.md). Deutsch: [`INSTALL.de.md`](INSTALL.de.md).

## The short way

```bash
curl -fsSL https://raw.githubusercontent.com/Strugglechen1337/Hermes-Bot/main/scripts/install.sh | bash
```

On a machine that has nothing yet, let the script fetch Node.js and Docker as well (Docker needs `sudo`):

```bash
curl -fsSL https://raw.githubusercontent.com/Strugglechen1337/Hermes-Bot/main/scripts/install.sh | bash -s -- --install-deps
```

The script finds your Hermes, installs and starts the app (restarts after reboots), sets up the two Docker bot browsers with
weekly updates and a daily login backup, publishes the app privately with Tailscale (if you have it), and ends with a check.
**Afterwards you only create your bots and add your AI key in the app:**

1. Open the printed link on your iPhone (Tailscale on) → Safari → **Share → Add to Home Screen**, sign in with your Hermes login.
2. **Account → KI-Anbieter & API-Keys**: add your key (OpenAI, Claude, Gemini, Grok, OpenRouter, Ollama …).
3. **+** creates a bot. Every new bot gets the research browser by itself. Open the shopping bot's menu → **Browser → Einkauf**.
4. Chat → **⋯ → Browser live**: log in to your shop once in the live view.

## Options

| Option | Meaning |
| --- | --- |
| `--yes` | never ask questions (non-interactive, for AIs and scripts) |
| `--install-deps` | install missing Node.js (nvm, in your home) and Docker (get.docker.com, `sudo`) |
| `--no-browsers` | skip the Docker bot browsers |
| `--with-browsers` | stop with an error if Docker is missing (instead of skipping) |
| `--no-tailscale` | leave Tailscale Serve alone |
| `HB_SHOPPING_BOT=<name>` | the bot that shops and keeps shop logins (otherwise asked, or set later in the app) |
| `HERMES_BASE_URL=<url>` | where Hermes listens (found automatically, usually `http://127.0.0.1:9130`) |

## What you get

| Part | What it is | Port (all on 127.0.0.1) |
| --- | --- | --- |
| Hermes Agent | your bots, chats, routines (already installed) | 9130 |
| **Hermes Bots app** | the mobile app + a small Node server in front of Hermes | 9135 |
| Shopping browser | Chromium in Docker, keeps your shop logins | 9223 (CDP), 3000 (live view) |
| Research browser | second Chromium, read-only, for all other bots | 9224 (CDP), 3010 (live view) |

Requirements: Linux with `systemd`, Node.js 20+, git, curl; Docker with Compose v2 and about 5 GB free RAM for the browsers;
[Tailscale](https://tailscale.com/) for private HTTPS (iPhone home-screen apps need HTTPS). The browsers are optional.

## By hand, step by step

```bash
bash scripts/install.sh --no-browsers            # 1. the app only
bash ~/hermes-bots/deploy/hermes-browser/install.sh   # 2. the browsers (needs Docker)
bash ~/hermes-browser/connect-bot.sh <bot> shopping   # 3. per bot: shopping | research (or use the app)
tailscale serve --bg --https=8444 http://127.0.0.1:9135   # 4. private HTTPS
bash ~/hermes-bots/scripts/doctor.sh             # 5. check
```

**Bot helpers & newspaper briefings (included automatically):** `install.sh` and `update.sh` automatically configure `bin/publish-page`, `bin/send-push`, `bin/ask-approval`, and the bundled `pocket-page` skill in `~/.hermes/skills/pocket-page` (and existing bot profiles). Bots can immediately publish newspaper-style briefings (KPI tiles, lead story, live rain radar, collapsible routines, read-aloud button) and push approval cards.

**Read-aloud voices (optional):** `bash ~/hermes-bots/scripts/install-voices.sh` installs Piper and three female German voices into `~/piper-tts` (about 190 MB, needs ffmpeg). Alternatively, enter an OpenAI TTS key in any bot's "Vorlesen" menu to give every bot a ChatGPT voice (with Piper as local fallback). Without either, the device voice reads.

`connect-bot.sh` sets `browser.cdp_url` in the bot's `config.yaml` (backup first, `--dry-run` shows the change).
New chats use it; running chats keep the old setting. The live view is served *through the app*, no extra Tailscale ports needed.

## Check anytime

`bash ~/hermes-bots/scripts/doctor.sh` lists app, Hermes, both browsers, timers and Tailscale with ✅/⚠️/❌.
In the app: **Account → Systemcheck → Jetzt prüfen**.

## Without Tailscale: only inside your home network

No admin rights for Tailscale (company laptop), or you only need it at home? Give the app a **valid HTTPS name inside your
LAN**. Pure `http://<server-ip>:9135` would work for chatting, but notifications, clipboard, microphone and the home-screen app
need HTTPS. Any reverse proxy with a real certificate does it, for example Caddy with a wildcard certificate from a free
DuckDNS name that points to the server's LAN address (`*.example.duckdns.org -> 192.168.x.y`):

```caddy
# one site, LAN only; the app keeps its own Hermes login
@bots_denied {
	host bots.{$DOMAIN}
	not remote_ip 192.168.0.0/16 127.0.0.1 ::1
}
handle @bots_denied { respond 403 }

@bots host bots.{$DOMAIN}
handle @bots {
	header -Strict-Transport-Security
	reverse_proxy 127.0.0.1:9135
}
```

Then open `https://bots.<your-name>.duckdns.org` on any device in the same network, no software to install. Away from home use a
VPN (WireGuard, Tailscale, your router's VPN). The proxy must pass `Host`, `X-Forwarded-Proto` and `X-Forwarded-Host`
(Caddy does this by default).

## Updating, backups, uninstall

| What | How |
| --- | --- |
| Update the app | `cd ~/hermes-bots && bash scripts/update.sh` (never touches `.env`, `.data/`, Hermes profiles) |
| Update the browsers | automatic weekly (Sun 04:30, rolls back if unhealthy), or `bash ~/hermes-browser/update.sh` |
| Login backup | daily to `~/hermes-browser/backups` (7 kept, private), or `bash ~/hermes-browser/backup.sh` |
| Remove the browsers | `cd ~/hermes-browser && docker compose down`, then `systemctl --user disable --now hermes-browser-update.timer hermes-browser-backup.timer` |
| Stop assigning browsers automatically | set `HERMES_POCKET_AUTO_BROWSER=off` in `~/hermes-bots/.env`, restart the service (otherwise normal bots get the research browser and private bots get their own one) |

## Restore app data

The app writes a daily backup of its own data (push registrations, preferences, bookmarks, saved pages) and the shared folder to
`~/hermes-pocket-data-backups` (newest 7, private). To restore, stop the app, then:

```bash
tar xzf ~/hermes-pocket-data-backups/hermes-pocket-data-<date>.tgz -C /tmp/restore   # look inside first
cp -a /tmp/restore/.data/. ~/hermes-bots/.data/ && cp -a /tmp/restore/hermes-shared/. ~/hermes-shared/
```

Your chats stay in Hermes and are not part of it.

## Security notes

- Everything listens on `127.0.0.1` only. **Never expose 9223/9224**: the Chrome DevTools port has no login and gives full control.
- The live-view password lives only in `~/hermes-browser/.env` (random, mode 600); the app adds it server-side and never sends it to your phone.
- Private bots never get a browser (the app refuses it). Bots must never get passwords in chat: log in through the live view.
- If you can, stop the browser containers from reaching your home network (firewall rule for the Docker network).
