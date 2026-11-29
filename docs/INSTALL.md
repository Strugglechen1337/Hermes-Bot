# Install Hermes Bots (app + shared bot browsers)

Works on a fresh Linux server that already runs a **Hermes Agent**. About 10 minutes.
Prefer to let your AI do it? Give it [`INSTALL-FOR-AI.md`](INSTALL-FOR-AI.md).
Deutsch: [`INSTALL.de.md`](INSTALL.de.md).

## What you get

| Part | What it is | Port (all on 127.0.0.1) |
| --- | --- | --- |
| Hermes Agent | your bots, chats, routines (already installed) | 9130 |
| **Hermes Bots app** | the mobile app + a small Node server in front of Hermes | 9135 |
| Shopping browser | Chromium in Docker, keeps your shop logins | 9223 (CDP), 3000 (live view) |
| Research browser | second Chromium, read-only, for all other bots | 9224 (CDP), 3010 (live view) |

The browsers are optional. Without them the app works, but bots have no live browser to show or share.

## Requirements

- Linux server (Debian/Ubuntu/Arch…) with Hermes Agent running; `systemd` (user services)
- Node.js 20+ and git
- For the browsers: Docker with Compose v2 (`docker compose version`), about 5 GB free RAM
- Recommended: [Tailscale](https://tailscale.com/) for private HTTPS (iPhone home-screen apps need HTTPS)

## 1. Install the app

```bash
curl -fsSL https://raw.githubusercontent.com/Strugglechen1337/Hermes-Bot/main/scripts/install.sh | bash
```

Add the browsers in the same go:

```bash
curl -fsSL https://raw.githubusercontent.com/Strugglechen1337/Hermes-Bot/main/scripts/install.sh | HERMES_BOTS_WITH_BROWSERS=1 bash
```

## 2. Install the browsers (if you did not above)

```bash
bash ~/hermes-bots/deploy/hermes-browser/install.sh
```

This copies the compose file and scripts to `~/hermes-browser`, creates a random desktop password in
`~/hermes-browser/.env` (mode 600), starts both containers, waits until they answer, and installs a weekly
update (Sunday 04:30, rolls back automatically if the new image is unhealthy) and a daily login backup (03:30).
Running it again is safe: it never touches your logins, `.env` or Hermes profiles.

## 3. Give your bots a browser

Use **one** bot for shopping (it keeps the logins), all others use the research browser:

```bash
bash ~/hermes-browser/connect-bot.sh <shopping-bot> shopping
bash ~/hermes-browser/connect-bot.sh <other-bot> research     # repeat per bot
```

This sets `browser.cdp_url` in that bot's `config.yaml` (a backup is written first; `--dry-run` shows the change).
New chats use it; running chats keep the old setting. **Do not connect private bots**, the app never shows a browser for them.

## 4. Open it privately

```bash
tailscale serve --bg --https=8444 http://127.0.0.1:9135
```

Open `https://<your-machine>.<tailnet>.ts.net:8444` in Safari → **Share → Add to Home Screen**.
The browser live view is served *through the app* (`/desk/…`), you need no extra Tailscale ports for it.

## 5. Check

- App → **Account → Systemcheck → Check now**: all rows should be green.
- Open a connected bot → **⋯ → Browser live**: you see the desktop. Log in to your shop **there** once (the password is typed
  into the browser, never into a chat). The login is saved in `~/hermes-browser/config`.
- Optional: warn when the shop login expires, in the app's systemd drop-in:
  `HERMES_POCKET_LOGIN_WATCH=[{"cdp":9223,"host":"example.com","cookies":["session-cookie-name"],"label":"Shop","bot":"<shopping-bot>"}]`

## Updating, backups, uninstall

| What | How |
| --- | --- |
| Update the app | `cd ~/hermes-bots && bash scripts/update.sh` (never touches `.env`, `.data/`, Hermes profiles) |
| Update the browsers | automatic weekly, or `bash ~/hermes-browser/update.sh` |
| Login backup | daily to `~/hermes-browser/backups` (7 kept, private), or `bash ~/hermes-browser/backup.sh` |
| Remove the browsers | `cd ~/hermes-browser && docker compose down`, then `systemctl --user disable --now hermes-browser-update.timer hermes-browser-backup.timer` |

## Security notes

- Everything listens on `127.0.0.1` only. **Never expose 9223/9224**: the Chrome DevTools port has no login and gives full control.
- The live-view password lives only in `~/hermes-browser/.env`; the app adds it server-side and never sends it to your phone.
- Keep the browsers on a network that cannot reach your LAN if you can (a firewall rule for the Docker network).
- Bots must never get your passwords in chat. Log in through the live view; the app's recorder never stores secret fields.
