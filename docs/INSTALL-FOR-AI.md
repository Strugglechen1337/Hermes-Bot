# Install Hermes Bots - playbook for an AI agent

You are installing **Hermes Bots** (mobile app + shared bot browsers) next to a running **Hermes Agent** on the
user's Linux server. Follow this file step by step. Human guide: [`INSTALL.md`](INSTALL.md).

## Rules (read first)

1. The server is **production**. Do not restart, stop or reconfigure anything that already runs (Hermes gateway,
   other containers, other systemd units, firewall, Tailscale serve entries). Only add.
2. Do **not** put passwords, tokens, cookies or API keys into chat, Git, logs or commit messages. If a login is needed,
   tell the user to type it themselves in the app's **Browser live** view.
3. Ask the user before: installing Docker, running `tailscale serve`, editing a bot's `config.yaml` (`connect-bot.sh`),
   enabling lingering/timers on a shared machine.
4. Never connect a **private** bot to a browser. Never expose ports 9223, 9224, 3000, 3010 beyond `127.0.0.1`/Tailscale.
5. Report honestly: what ran, what you verified (with the command output), what you could not verify.

## Step 0 - Preconditions (verify, do not fix silently)

```bash
curl -s -o /dev/null -w "hermes %{http_code}\n" http://127.0.0.1:9130/        # any HTTP answer = Hermes is up
node -v                                                                       # must be v20 or newer
git --version
docker compose version                                                       # only needed for the browsers
systemctl --user status >/dev/null 2>&1 && echo "systemd user ok"
ls ~/.hermes/profiles                                                         # the bots (profile names)
```

If Hermes does not answer on 9130, find its real port (`ss -ltnp | grep -i hermes`) and use it as `HERMES_BASE_URL`.
If something is missing, stop and tell the user exactly what.

## Step 1 - App

```bash
curl -fsSL https://raw.githubusercontent.com/Strugglechen1337/Hermes-Bot/main/scripts/install.sh | bash
```

Verify: `curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:9135/` prints `200`, and
`systemctl --user is-active hermes-bots.service` prints `active`.

## Step 2 - Browsers (ask first, needs Docker)

```bash
bash ~/hermes-bots/deploy/hermes-browser/install.sh
```

Verify (both must print JSON):

```bash
curl -s http://127.0.0.1:9223/json/version | head -c 120; echo
curl -s http://127.0.0.1:9224/json/version | head -c 120; echo
curl -s -o /dev/null -w "desk %{http_code}\n" http://127.0.0.1:3000/      # 401 = running, needs login
systemctl --user list-timers | grep hermes-browser
```

## Step 3 - Connect bots (ask which bot shops)

Ask the user: *which bot is the shopping bot (keeps shop logins) and which bots are private?* Then, for every
non-private bot:

```bash
bash ~/hermes-browser/connect-bot.sh <shopping-bot> shopping --dry-run   # show the change first
bash ~/hermes-browser/connect-bot.sh <shopping-bot> shopping
bash ~/hermes-browser/connect-bot.sh <other-bot> research
```

Exactly **one** bot uses `shopping`. Verify with `grep -A1 '^browser:' ~/.hermes/profiles/<bot>/config.yaml`.

## Step 4 - Private HTTPS (ask first)

```bash
tailscale serve status          # check the port is free first
tailscale serve --bg --https=8444 http://127.0.0.1:9135
```

Give the user the resulting `https://<machine>.<tailnet>.ts.net:8444` link (it is private to them; do not post it anywhere public).

## Step 5 - Final check and report

Tell the user to open the link on the iPhone, add it to the Home Screen, sign in with their Hermes login, then
**Account → Systemcheck → Jetzt prüfen** (all green) and **bot → ⋯ → Browser live**. Report:

- versions and ports installed, which bots were connected to which browser (and which were skipped as private),
- the verification output of steps 1-3,
- anything you could not verify (for example the phone side, which you cannot see).

## If something fails

| Symptom | Likely cause / action |
| --- | --- |
| `docker compose` not found | Docker Compose v2 missing: ask the user to install it |
| Browsers do not answer on 9223/9224 | `cd ~/hermes-browser && docker compose logs --tail 50`; check free RAM (needs ~5 GB) |
| App answers 502 / cannot log in | wrong `HERMES_BASE_URL` in `~/hermes-bots/.env`, then `systemctl --user restart hermes-bots.service` |
| Bot ignores the browser | start a **new chat** with it (running chats keep the old config) |
| Desktop asks for a login | normal: the app adds the password itself; opening port 3000 directly is not needed |
