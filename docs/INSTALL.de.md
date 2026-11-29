# Hermes Bots installieren (App + gemeinsame Bot-Browser)

Für einen frischen Linux-Server, auf dem schon ein **Hermes Agent** läuft. Etwa 10 Minuten.
Lieber von deiner KI machen lassen? Gib ihr [`INSTALL-FOR-AI.md`](INSTALL-FOR-AI.md) (Englisch).
English: [`INSTALL.md`](INSTALL.md).

## Was du bekommst

| Teil | Was es ist | Port (alle nur auf 127.0.0.1) |
| --- | --- | --- |
| Hermes Agent | deine Bots, Chats, Routinen (schon vorhanden) | 9130 |
| **Hermes-Bots-App** | die Handy-App plus ein kleiner Node-Server vor Hermes | 9135 |
| Einkaufs-Browser | Chromium in Docker, behält deine Shop-Logins | 9223 (CDP), 3000 (Live-Ansicht) |
| Recherche-Browser | zweiter Chromium, nur lesen, für alle anderen Bots | 9224 (CDP), 3010 (Live-Ansicht) |

Die Browser sind optional. Ohne sie läuft die App, aber die Bots haben keinen Live-Browser zum Zeigen und Mithelfen.

## Voraussetzungen

- Linux-Server mit laufendem Hermes Agent und `systemd` (Benutzer-Dienste)
- Node.js 20+ und git
- Für die Browser: Docker mit Compose v2 (`docker compose version`), etwa 5 GB freier Arbeitsspeicher
- Empfohlen: [Tailscale](https://tailscale.com/) für privates HTTPS (iPhone-Apps vom Home-Bildschirm brauchen HTTPS)

## 1. App installieren

```bash
curl -fsSL https://raw.githubusercontent.com/Strugglechen1337/Hermes-Bot/main/scripts/install.sh | bash
```

Browser gleich mit installieren:

```bash
curl -fsSL https://raw.githubusercontent.com/Strugglechen1337/Hermes-Bot/main/scripts/install.sh | HERMES_BOTS_WITH_BROWSERS=1 bash
```

## 2. Browser installieren (falls oben nicht geschehen)

```bash
bash ~/hermes-bots/deploy/hermes-browser/install.sh
```

Das Skript kopiert die Dateien nach `~/hermes-browser`, legt ein zufälliges Passwort für die Live-Ansicht in
`~/hermes-browser/.env` an (nur du darfst lesen), startet beide Container, wartet bis sie antworten und richtet ein
wöchentliches Update (sonntags 04:30, mit automatischem Zurückrollen bei Problemen) und ein tägliches Login-Backup (03:30) ein.
Du kannst es gefahrlos nochmal starten: Logins, `.env` und Hermes-Profile bleiben unangetastet.

## 3. Bots mit einem Browser verbinden

**Ein** Bot kauft ein (er behält die Logins), alle anderen nutzen den Recherche-Browser:

```bash
bash ~/hermes-browser/connect-bot.sh <einkaufs-bot> shopping
bash ~/hermes-browser/connect-bot.sh <anderer-bot> research     # für jeden Bot wiederholen
```

Das trägt `browser.cdp_url` in die `config.yaml` des Bots ein (vorher wird ein Backup angelegt, `--dry-run` zeigt nur die Änderung).
Neue Chats nutzen es, laufende Chats behalten die alte Einstellung. **Private Bots nicht verbinden**, die App zeigt für sie nie einen Browser.

## 4. Privat öffnen

```bash
tailscale serve --bg --https=8444 http://127.0.0.1:9135
```

`https://<dein-rechner>.<tailnet>.ts.net:8444` in Safari öffnen → **Teilen → Zum Home-Bildschirm**.
Die Live-Ansicht des Browsers läuft *durch die App*, du brauchst dafür keine weiteren Tailscale-Ports.

## 5. Prüfen

- App → **Konto → Systemcheck → Jetzt prüfen**: alle Zeilen sollten grün sein.
- Verbundenen Bot öffnen → **⋯ → Browser live**: du siehst den Desktop. Melde dich **dort** einmal im Shop an (das Passwort tippst du
  im Browser, nie im Chat). Das Login bleibt in `~/hermes-browser/config` gespeichert.
- Optional, Warnung vor ablaufendem Shop-Login (Systemd-Ergänzung der App):
  `HERMES_POCKET_LOGIN_WATCH=[{"cdp":9223,"host":"example.com","cookies":["cookie-name"],"label":"Shop","bot":"<einkaufs-bot>"}]`

## Aktualisieren, Backups, Entfernen

| Was | Wie |
| --- | --- |
| App aktualisieren | `cd ~/hermes-bots && bash scripts/update.sh` (rührt `.env`, `.data/`, Hermes-Profile nicht an) |
| Browser aktualisieren | automatisch wöchentlich, oder `bash ~/hermes-browser/update.sh` |
| Login-Backup | täglich nach `~/hermes-browser/backups` (7 Stück, privat), oder `bash ~/hermes-browser/backup.sh` |
| Browser entfernen | `cd ~/hermes-browser && docker compose down`, dann `systemctl --user disable --now hermes-browser-update.timer hermes-browser-backup.timer` |

## Sicherheit

- Alles lauscht nur auf `127.0.0.1`. **9223/9224 nie nach außen öffnen**: der Chrome-DevTools-Port hat keine Anmeldung und gibt volle Kontrolle.
- Das Passwort der Live-Ansicht steht nur in `~/hermes-browser/.env`. Die App fügt es serverseitig ein und schickt es nie aufs Handy.
- Wenn möglich, lass die Browser-Container dein Heimnetz nicht erreichen (Firewall-Regel für das Docker-Netz).
- Bots bekommen nie deine Passwörter im Chat. Melde dich über die Live-Ansicht an; die Aufnahme-Funktion speichert keine geheimen Felder.
