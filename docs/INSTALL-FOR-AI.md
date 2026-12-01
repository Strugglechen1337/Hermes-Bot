# Install Hermes Bots - playbook for an AI agent

You are installing **Hermes Bots** (mobile app + shared bot browsers) next to a running **Hermes Agent** on the
user's Linux server. Follow this file step by step. Human guide: [`INSTALL.md`](INSTALL.md).
The goal: after you are done, the user only has to create bots and add their AI API key in the app.

## Rules (read first)

1. The server is **production**. Do not restart, stop or reconfigure anything that already runs (Hermes gateway,
   other containers, other systemd units, firewall, Tailscale serve entries). Only add.
2. Do **not** put passwords, tokens, cookies or API keys into chat, Git, logs or commit messages. If a login is needed,
   tell the user to type it themselves in the app's **Browser live** view.
3. Ask the user before: `--install-deps` (installs Node/Docker, needs `sudo`), `tailscale serve`, and which bot shops.
4. Never connect a **private** bot to a browser. Never expose ports 9223, 9224, 3000, 3010 beyond `127.0.0.1`/Tailscale.
5. Report honestly: what ran, what you verified (with the command output), what you could not verify.

## Step 0 - Preconditions (verify, do not fix silently)

```bash
curl -s -o /dev/null -w "hermes %{http_code}\n" http://127.0.0.1:9130/api/auth/me   # 200/401/403 = Hermes is up
node -v          # v20+ (or use --install-deps)
git --version; curl --version | head -1
docker compose version && docker info >/dev/null && echo "docker ok"   # only needed for the browsers
systemctl --user status >/dev/null 2>&1 && echo "systemd user ok"
ls ~/.hermes/profiles                                                    # the bots (profile names)
```

If Hermes does not answer on 9130, the installer searches other local ports itself; if that fails, set `HERMES_BASE_URL`.

## Step 1 - Install everything (one command)

Ask the user: *Which bot should do the shopping and keep shop logins (or none yet)?* Then:

```bash
curl -fsSL https://raw.githubusercontent.com/Strugglechen1337/Hermes-Bot/main/scripts/install.sh \
  | HB_SHOPPING_BOT=<shopping-bot-or-empty> bash -s -- --yes
```

Add `--install-deps` only if Node.js or Docker is missing and the user agreed. Add `--no-tailscale` if the user does not
want Tailscale touched, `--no-browsers` to skip Docker. The script:

- finds Hermes, installs and starts the app (`hermes-bots.service`, enabled for reboots),
- marks bot helper tools executable (`bin/publish-page`, `bin/send-push`, `bin/ask-approval`) and syncs the bundled `pocket-page` newspaper briefing skill into `~/.hermes/skills/pocket-page` (and existing bot profiles) via `scripts/sync-skills.sh`,
- installs the shopping (9223) and research (9224) Docker browsers with a random desktop password in
  `~/hermes-browser/.env`, weekly update + daily login backup timers,
- browsers are assigned automatically (switch off with `HERMES_POCKET_AUTO_BROWSER=off`): every non-private bot without a browser gets the research browser, every private bot gets its own browser container (`scripts/browser-add-own.sh`, at most `HERMES_POCKET_MAX_OWN_BROWSERS`, default 6),
- connects `HB_SHOPPING_BOT` to the shopping browser,
- runs `tailscale serve --bg --https=8444` if Tailscale is logged in and the port is free (otherwise it prints the command),
- ends with `scripts/doctor.sh`.

Optional (ask the user if they want local read-aloud voices without an OpenAI key):

```bash
bash ~/hermes-bots/scripts/install-voices.sh
```

## Step 2 - Verify

```bash
bash ~/hermes-bots/scripts/doctor.sh        # every line should be ✅ (⚠️ for optional parts is fine)
```

If a line is ❌, read it (it names the fix), repair that one thing and run the doctor again.

## Step 3 - Hand over to the user

Give the user the printed private link (`https://<machine>.<tailnet>.ts.net:8444`, private to them, do not post it publicly) and tell them:

1. Open it on the iPhone with Tailscale on, Safari → Share → Add to Home Screen, sign in with the Hermes login.
2. Account → **KI-Anbieter & API-Keys**: add their AI key (you must not handle the key).
3. **+** to create bots. New bots get the research browser, shared 3-zone approval guidance, and the `pocket-page` newspaper briefing skill automatically; in the shopping bot's menu choose **Browser → Einkauf**.
4. A bot's chat → **⋯ → Browser live**: log in to the shop there once.
5. Optional: for ChatGPT voices (for chats and briefing read-aloud), open any bot's **Vorlesen** menu and enter an OpenAI TTS key (or use the local Piper voices installed via `scripts/install-voices.sh`).

Report what you installed, the doctor output, which bot was connected where, and anything you could not verify
(for example the phone side).

## If something fails

| Symptom | Likely cause / action |
| --- | --- |
| "Docker with Compose v2 is required" | ask the user, then re-run with `--install-deps` (needs `sudo`) or `--no-browsers` |
| Docker installed but "cannot use it yet" | the user must log out and in (docker group), then run `bash ~/hermes-bots/deploy/hermes-browser/install.sh` |
| Browsers do not answer on 9223/9224 | `cd ~/hermes-browser && docker compose logs --tail 50`; check free RAM (needs ~5 GB) |
| App answers 502 / cannot log in | wrong `HERMES_BASE_URL` in `~/hermes-bots/.env`, then `systemctl --user restart hermes-bots.service` |
| Bot ignores the browser | start a **new chat** with it (running chats keep the old config) |
| No Tailscale | print the `tailscale serve` command for the user; HTTPS is needed for the iPhone home-screen app |
