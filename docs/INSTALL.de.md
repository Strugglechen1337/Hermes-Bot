# Hermes Bots installieren (App + gemeinsame Bot-Browser)

Ein Skript auf einem Linux-Server, auf dem schon ein **Hermes Agent** läuft. Etwa 10 Minuten.
Lieber von deiner KI machen lassen? Gib ihr [`INSTALL-FOR-AI.md`](INSTALL-FOR-AI.md) (Englisch). English: [`INSTALL.md`](INSTALL.md).

## Der kurze Weg

```bash
curl -fsSL https://raw.githubusercontent.com/Strugglechen1337/Hermes-Bot/main/scripts/install.sh | bash
```

Auf einem Rechner, auf dem noch nichts installiert ist, holt das Skript auch Node.js und Docker (Docker braucht `sudo`):

```bash
curl -fsSL https://raw.githubusercontent.com/Strugglechen1337/Hermes-Bot/main/scripts/install.sh | bash -s -- --install-deps
```

Das Skript findet dein Hermes, installiert und startet die App (startet nach jedem Neustart wieder), richtet die zwei
Docker-Browser der Bots mit wöchentlichem Update und täglichem Login-Backup ein, veröffentlicht die App privat über Tailscale
(falls vorhanden) und prüft am Ende alles. **Danach musst du nur noch in der App Bots anlegen und deinen KI-Schlüssel eintragen:**

1. Den angezeigten Link auf dem iPhone öffnen (Tailscale an) → Safari → **Teilen → Zum Home-Bildschirm**, mit deinem Hermes-Login anmelden.
2. **Konto → KI-Anbieter & API-Keys**: Schlüssel eintragen (OpenAI, Claude, Gemini, Grok, OpenRouter, Ollama …).
3. **+** legt einen Bot an. Jeder neue Bot bekommt den Recherche-Browser von selbst. Im Menü des Einkaufs-Bots: **Browser → Einkauf**.
4. Chat → **⋯ → Browser live**: einmal im Shop anmelden, direkt in der Live-Ansicht.

## Optionen

| Option | Bedeutung |
| --- | --- |
| `--yes` | keine Rückfragen (für KIs und Skripte) |
| `--install-deps` | fehlendes Node.js (nvm, in deinem Home) und Docker (get.docker.com, `sudo`) installieren |
| `--no-browsers` | Docker-Browser überspringen |
| `--with-browsers` | mit Fehler abbrechen, wenn Docker fehlt (statt zu überspringen) |
| `--no-tailscale` | Tailscale nicht anfassen |
| `HB_SHOPPING_BOT=<name>` | der Bot, der einkauft und die Shop-Logins behält (sonst Rückfrage, oder später in der App) |
| `HERMES_BASE_URL=<url>` | wo Hermes lauscht (wird gefunden, meist `http://127.0.0.1:9130`) |

## Was du bekommst

| Teil | Was es ist | Port (alle nur auf 127.0.0.1) |
| --- | --- | --- |
| Hermes Agent | deine Bots, Chats, Routinen (schon vorhanden) | 9130 |
| **Hermes-Bots-App** | die Handy-App plus ein kleiner Node-Server vor Hermes | 9135 |
| Einkaufs-Browser | Chromium in Docker, behält deine Shop-Logins | 9223 (CDP), 3000 (Live-Ansicht) |
| Recherche-Browser | zweiter Chromium, nur lesen, für alle anderen Bots | 9224 (CDP), 3010 (Live-Ansicht) |

Voraussetzungen: Linux mit `systemd`, Node.js 20+, git, curl; Docker mit Compose v2 und etwa 5 GB freiem RAM für die Browser;
[Tailscale](https://tailscale.com/) für privates HTTPS (iPhone-Apps vom Home-Bildschirm brauchen HTTPS). Die Browser sind optional.

## Von Hand, Schritt für Schritt

```bash
bash scripts/install.sh --no-browsers            # 1. nur die App
bash ~/hermes-bots/deploy/hermes-browser/install.sh   # 2. die Browser (braucht Docker)
bash ~/hermes-browser/connect-bot.sh <bot> shopping   # 3. pro Bot: shopping | research (oder in der App)
tailscale serve --bg --https=8444 http://127.0.0.1:9135   # 4. privates HTTPS
bash ~/hermes-bots/scripts/doctor.sh             # 5. prüfen
```

**Bot-Werkzeuge & Tageszeitungs-Briefings (automatisch enthalten):** `install.sh` und `update.sh` richten automatisch `bin/publish-page`, `bin/send-push`, `bin/ask-approval` sowie den `pocket-page`-Skill unter `~/.hermes/skills/pocket-page` (und in allen bestehenden Bot-Profilen) ein. Damit können Bots direkt Tageszeitungs-Briefings (KPI-Kacheln, Leitartikel, Live-Regenradar, einklappbare Routinen, Vorlesen-Button) und Push-Freigaben senden.

**Vorlese-Stimmen (optional):** `bash ~/hermes-bots/scripts/install-voices.sh` installiert Piper und drei weibliche deutsche Stimmen nach `~/piper-tts` (ca. 190 MB, braucht ffmpeg). Alternativ kannst du im Bot-Menü unter „Vorlesen“ einen OpenAI-TTS-Key hinterlegen, damit alle Bots automatisch ChatGPT-Stimmen nutzen (mit Piper als lokalem Fallback). Ohne beides liest die Gerätestimme vor.

`connect-bot.sh` trägt `browser.cdp_url` in die `config.yaml` des Bots ein (vorher Backup, `--dry-run` zeigt nur die Änderung).
Neue Chats nutzen es, laufende Chats behalten die alte Einstellung. Die Live-Ansicht läuft *durch die App*, weitere Tailscale-Ports sind nicht nötig.

## Jederzeit prüfen

`bash ~/hermes-bots/scripts/doctor.sh` listet App, Hermes, beide Browser, Timer und Tailscale mit ✅/⚠️/❌.
In der App: **Konto → Systemcheck → Jetzt prüfen**.

## Ohne Tailscale: nur im Heimnetz

Keine Adminrechte für Tailscale (Firmen-Laptop), oder du brauchst die App nur zuhause? Gib der App einen **gültigen HTTPS-Namen
im eigenen Netz**. Reines `http://<server-ip>:9135` reicht zum Chatten, aber Mitteilungen, Zwischenablage, Mikrofon und die
Home-Bildschirm-App brauchen HTTPS. Jeder Reverse-Proxy mit echtem Zertifikat macht das, zum Beispiel Caddy mit einem
Wildcard-Zertifikat von einem kostenlosen DuckDNS-Namen, der auf die LAN-Adresse des Servers zeigt (`*.beispiel.duckdns.org -> 192.168.x.y`):

```caddy
# eine Site, nur LAN; die App behält ihren eigenen Hermes-Login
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

Danach `https://bots.<dein-name>.duckdns.org` auf jedem Gerät im selben Netz öffnen, es muss nichts installiert werden. Unterwegs ein VPN
nutzen (WireGuard, Tailscale, das VPN deines Routers). Der Proxy muss `Host`, `X-Forwarded-Proto` und `X-Forwarded-Host` durchreichen
(Caddy macht das von selbst).

## Aktualisieren, Backups, Entfernen

| Was | Wie |
| --- | --- |
| App aktualisieren | `cd ~/hermes-bots && bash scripts/update.sh` (rührt `.env`, `.data/`, Hermes-Profile nicht an) |
| Browser aktualisieren | automatisch wöchentlich (sonntags 04:30, mit Zurückrollen bei Problemen), oder `bash ~/hermes-browser/update.sh` |
| Login-Backup | täglich nach `~/hermes-browser/backups` (7 Stück, privat), oder `bash ~/hermes-browser/backup.sh` |
| Browser entfernen | `cd ~/hermes-browser && docker compose down`, dann `systemctl --user disable --now hermes-browser-update.timer hermes-browser-backup.timer` |
| Browser nicht mehr automatisch zuteilen | `HERMES_POCKET_AUTO_BROWSER=off` in `~/hermes-bots/.env` setzen, Dienst neu starten (sonst bekommen normale Bots den Recherche-Browser und private Bots automatisch einen eigenen) |

## App-Daten wiederherstellen

Die App sichert täglich ihre eigenen Daten (Mitteilungs-Anmeldungen, Einstellungen, Merklisten, gespeicherte Seiten) und den gemeinsamen
Ordner nach `~/hermes-pocket-data-backups` (die letzten 7, privat). Zum Wiederherstellen die App stoppen, dann:

```bash
tar xzf ~/hermes-pocket-data-backups/hermes-pocket-data-<datum>.tgz -C /tmp/restore   # erst hineinschauen
cp -a /tmp/restore/.data/. ~/hermes-bots/.data/ && cp -a /tmp/restore/hermes-shared/. ~/hermes-shared/
```

Deine Chats bleiben in Hermes und gehören nicht dazu.

## Sicherheit

- Alles lauscht nur auf `127.0.0.1`. **9223/9224 nie nach außen öffnen**: der Chrome-DevTools-Port hat keine Anmeldung und gibt volle Kontrolle.
- Das Passwort der Live-Ansicht steht nur in `~/hermes-browser/.env` (zufällig, Rechte 600). Die App fügt es serverseitig ein und schickt es nie aufs Handy.
- Private Bots bekommen nie einen Browser (die App lehnt es ab). Bots bekommen nie Passwörter im Chat: Anmeldung über die Live-Ansicht.
- Wenn möglich, lass die Browser-Container dein Heimnetz nicht erreichen (Firewall-Regel für das Docker-Netz).
