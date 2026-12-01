<div align="center">
  <img src="public/icon-512.png" alt="Hermes Bots" width="128" height="128" style="border-radius: 30px;" />
  <h1>Hermes Bots</h1>
  <p><em>Dein Hermes Agent für die Hosentasche.</em></p>
  <p>Private, mobile PWA &amp; BFF-Oberfläche für deinen selbstgehosteten Hermes Agent</p>

  <p>
    <a href="README.md"><strong>🇬🇧 Read English Version</strong></a> ·
    <a href="#schnellinstallation">⚡ 1-Zeilen-Installer</a> ·
    <a href="#tailscale-empfohlen">🔒 Tailscale-Sicherheit</a> ·
    <a href="#unterstützte-ki-anbieter">🤖 KI-Anbieter</a> ·
    <a href="#auto-updater">🔄 Auto-Updater</a>
  </p>

  <p>
    <img alt="Version" src="https://img.shields.io/badge/Version-4.30.0-f59e0b?style=flat-square" />
    <img alt="Node" src="https://img.shields.io/badge/Node-20%2B-34d399?style=flat-square" />
    <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5-38bdf8?style=flat-square" />
    <img alt="Tailscale Empfohlen" src="https://img.shields.io/badge/Tailscale-Empfohlen-6366f1?style=flat-square" />
  </p>
</div>

<p align="center">
  <img src="docs/screenshots/hero-overview.svg" alt="Hermes Bots Mobil- und Split-Screen-Vorschau" width="100%" />
</p>

---

## Warum Hermes Bots?

**Hermes Bots** macht aus deinem selbstgehosteten **Hermes Agent** einen schnellen, nativen Mobile-Messenger für iPhone, iPad, iPhone Duo / Foldables und Desktop – während **100 % deiner Chats, Bots, Routinen, Bilder und API-Keys privat auf deinem eigenen Server bleiben**.

<p align="center">
  <img src="docs/screenshots/features-grid.svg" alt="Hermes Bots Kernfunktionen" width="100%" />
</p>

### Highlights
- **Chef-Bot &amp; angepinnte Bots:** Markiere deinen Haupt-Assistenten (mit ★ Chef-Badge) und Lieblings-Bots ganz oben – automatisch über alle Geräte synchronisiert.
- **Direkte Inline-Medien &amp; Galerie:** Von Bots erzeugte Bilder (`MEDIA:/...`), Audio, Video und Dateien erscheinen direkt im Chat – mit **Bild kopieren**, nativem iOS **Teilen / In Fotos sichern** und einer **Medien-Galerie pro Bot**.
- **Tageszeitungs-Briefings &amp; Vorlesen:** Gesandboxte HTML-Briefings (`bin/publish-page` + mitgelieferter `pocket-page`-Skill) mit 5-Sekunden-KPI-Kacheln, Leitartikel, Live-Regenradar inkl. Stundenprognose, einklappbaren Routinen/Quellen, In-App-Seitennavigation und **Vorlesen-Button** (lokale Piper- oder ChatGPT-Stimmen).
- **Smarte 3-Zonen-Freigaben &amp; Verlauf:** Push-Freigabekarten (`bin/ask-approval`) mit Auto-Freigabe für reine Leseaktionen, 1-Tipp-Regeln pro Bot, strikter roter Zone (Mail-Versand, Käufe, Löschungen) und Freigabe-Verlauf unter **Profil → Sicherheitsfreigaben**.
- **Interaktive Checklisten:** Abhakbare **Einkaufs- &amp; Aufgaben-Checklisten** (`[CHECKLIST: ...]`), die serverseitig gespeichert werden.
- **Spracheingabe &amp; iOS Kurzbefehle / Siri:** Direkt im Chat per Mikrofon diktieren oder deine Bots per **„Hey Siri“**, Action-Button oder CarPlay ansprechen.
- **Privater Bereich (Bot-Tresor):** Isoliere private Bots hinter einer serverseitig gehashten PIN – unsichtbar in der Hauptliste, ausgeschlossen aus Briefings und **serverseitig hart gegen Web-Push &amp; Siri gesperrt**.
- **Feinsteuerbare Push-Benachrichtigungen:** Master-Schalter + Einzelschalter pro Bot, Ungelesen-Zähler, In-App-Toast und App-Icon-Badge.
- **iPhone- &amp; iPhone-Duo-Komfort:** Wischen vom linken Rand zum Zurückgehen, Pull-to-Refresh, automatische Entwürfe pro Bot, Suche direkt im Chat, Antworten/Zitieren, konfigurierbare 1-Tipp-Schnellaktionen und 2-Spalten-Split-Screen auf breiten/faltbaren Displays.
- **Live-Status auf einen Blick:** Ein atmender Ring um den Avatar, solange ein Bot arbeitet: **orange** für dich, **grün** für einen anderen Bot, **violett** für eine Routine. Dazu eine Live-Leiste mit aktuellem Schritt und der Seite, auf der er gerade ist.
- **Bots arbeiten zusammen:** Übergabe-Karten („Nina → Mia“), ein **gemeinsamer Ordner** für dich und alle Bots, Zusammenfassung-Karten nach größeren Aufgaben und eine Aufgabenübersicht (jetzt aktiv, nächste Routinen, zuletzt gelaufen).
- **Live-Browser zum Mithelfen:** Im echten Browser der Bots zuschauen und helfen, per **„Ich bin fertig“** zurückgeben oder eine **Aufgabe vormachen** (Passwörter werden nie aufgezeichnet).
- **Ruhiges, modernes Design:** Animierte Menüs, gruppierte Listen, leise Töne bei Antworten, Schnellaktionen sowie Systemcheck und Absturz-Meldung für den Server.

---

## ⚡ Schnellinstallation

Installiere Hermes Bots auf deinem Linux-/macOS-Server (auf dem Hermes Agent läuft) mit einem einzigen Befehl:

```bash
curl -fsSL https://raw.githubusercontent.com/Strugglechen1337/Hermes-Bot/main/scripts/install.sh | bash
```

Was der Installer automatisch erledigt:
1. Prüft Node.js 20+ und Git.
2. Klont Hermes Bots nach `~/hermes-bots` (oder aktualisiert bestehende Installationen, ohne `.env` oder `.data/` anzufassen).
3. Baut Web-PWA und Node-BFF-Server (`npm ci && npm run build`).
4. Bindet strikt an `127.0.0.1:9135` und richtet einen `systemd --user`-Dienst inkl. `loginctl enable-linger` ein, sodass **Hermes Bots nach jedem Server-Neustart automatisch wieder hochfährt**.

---

## 🧰 Komplette Installation: App + Live-Browser der Bots

Frischer Hermes-Server, Schritt für Schritt: [`docs/INSTALL.de.md`](docs/INSTALL.de.md) · [English](docs/INSTALL.md).
**Von deiner KI erledigen lassen:** gib ihr [`docs/INSTALL-FOR-AI.md`](docs/INSTALL-FOR-AI.md), eine Anleitung mit Prüfungen, Sicherheitsregeln und Rückfragen an dich.

```bash
# App + die zwei Docker-Browser (Einkauf mit Logins, Recherche nur lesen) + privater Tailscale-Link + Prüfung, in einem Rutsch
curl -fsSL https://raw.githubusercontent.com/Strugglechen1337/Hermes-Bot/main/scripts/install.sh | bash
# auf einem leeren Rechner holt es auch Node.js und Docker:  ... | bash -s -- --install-deps
```

Danach legst du nur noch in der App deine Bots an und trägst deinen KI-Schlüssel ein. Neue Bots bekommen den Recherche-Browser automatisch.

---

## 🔒 Tailscale empfohlen (Sicherste Einrichtung)

Für maximale Sicherheit empfehlen wir ausdrücklich **[Tailscale](https://tailscale.com/)** statt offener Router-Ports:

```bash
tailscale serve --bg --https=8444 http://127.0.0.1:9135
```

**Warum Tailscale ideal ist:**
- **Keine offenen Ports im Router:** Dein Server bleibt im öffentlichen Internet komplett unsichtbar.
- **Automatisches gültiges HTTPS:** Zwingend nötig für iOS-Home-Bildschirm-PWAs, Web-Push und Mikrofon-Zugriff.
- **Zugriff nur über dein privates Tailnet:** Nur deine eigenen angemeldeten Geräte (iPhone, iPad, PC/Mac) erreichen die Oberfläche.
- **Überlebt Neustarts:** `tailscale serve --bg` bleibt nach jedem Server-Reboot automatisch aktiv.

Öffne danach deine Adresse `https://<dein-server>.ts.net:8444` in **Safari auf dem iPhone** → **Teilen** → **„Zum Home-Bildschirm“**.

---

## 🤖 Unterstützte KI-Anbieter

Verbinde die meistgenutzten KI-Anbieter direkt in der App unter **Konto → KI-Anbieter &amp; API-Keys** (Write-Only in die geschützte `.env` auf deinem Server – Keys verlassen deinen Server nie zurück zum Browser):

| Anbieter | Env-Variable | Beliebte Modelle |
| --- | --- | --- |
| **OpenAI** | `OPENAI_API_KEY` | GPT-5, GPT-4.1, o3, o4-mini |
| **Anthropic Claude** | `ANTHROPIC_API_KEY` | Claude Sonnet 4.5, Claude Opus 4 |
| **Google Gemini** | `GEMINI_API_KEY` | Gemini 2.5 Pro, Gemini 2.5 Flash |
| **xAI Grok** | `XAI_API_KEY` | Grok 4, Grok 3, Grok Vision |
| **OpenRouter** | `OPENROUTER_API_KEY` | 200+ Modelle über einen Key |
| **DeepSeek** | `DEEPSEEK_API_KEY` | DeepSeek R1, DeepSeek V3 |
| **Mistral AI** | `MISTRAL_API_KEY` | Mistral Large, Codestral |
| **Groq** | `GROQ_API_KEY` | Ultra-schnelle Llama 4 &amp; Qwen |
| **Ollama (Lokal)** | `OLLAMA_BASE_URL` | 100 % lokale Modelle auf deinem Server |

Jeder Bot kann sein eigenes Modell plus automatischen Fallback (z. B. Anthropic-Fallback bei Limits) nutzen.

---

## 🔄 Auto-Updater

- **Update-Prüfung in der App:** Unter **Konto → Prüfen** siehst du sofort, ob eine neuere GitHub-Version verfügbar ist.
- **Sicheres 1-Befehl-Update** (lässt `.env`, `.data/` und alle Hermes-Profile unberührt):

```bash
cd ~/hermes-bots && bash scripts/update.sh
```

---

## 🎙️ iOS Kurzbefehle / Siri einrichten

1. Öffne in Hermes Bots **Konto → iOS Kurzbefehle / Siri → Einrichten** und kopiere den **Auth-Header**.
2. Lege in der Apple-App **Kurzbefehle** die Aktion **Inhalte von URL abrufen** an:
   - **URL:** `https://<dein-tailnet-host>:8444/api/pocket/shortcut`
   - **Methode:** `POST`
   - **Header:** `Authorization` → kopierten `Bearer ...`-Header einfügen
   - **JSON-Body:** `{"bot": "nova-chief", "text": "<Diktierter Text>"}`
3. Optional danach **Text sprechen** mit dem Feld `reply` – fertig!

---

## Entwicklung &amp; Tests

```bash
npm install
npm run typecheck
npm test
npm run build
```

## Sicherheitsmodell
- Hermes Agent bleibt die alleinige Quelle für Login, Bots, Chats, Gruppen und Routinen.
- Alle `/api/pocket/*`-Endpunkte prüfen die Hermes-Session (bzw. Constant-Time-Bearer-Token für `/api/pocket/shortcut`), erzwingen Same-Origin bei Schreibzugriffen und sperren `.env`, `config.yaml`, Datenbanken, Logs und Tresore hart aus.
- Briefings laufen in CSP-gesandboxten iframes ohne `allow-same-origin`.
