<div align="center">
  <img src="public/icon-512.png" alt="Hermes Bots" width="128" height="128" style="border-radius: 30px;" />
  <h1>Hermes Bots</h1>
  <p><em>Dein Hermes Agent für die Hosentasche.</em></p>
  <p>Private, mobile PWA &amp; BFF-Oberfläche für deinen selbstgehosteten Hermes Agent</p>

  <p>
    <a href="README.md"><strong>🇬🇧 Read English Version</strong></a> ·
    <a href="#-screenshots--einblicke">📸 Einblicke</a> ·
    <a href="#-alle-funktionen">✨ Funktionen</a> ·
    <a href="#-schnellinstallation-von-hand-oder-per-ki">⚡ 1-Zeilen- &amp; KI-Install</a> ·
    <a href="#-tailscale-empfohlen-sicherste-einrichtung">🔒 Tailscale</a> ·
    <a href="#-unterstützte-ki-anbieter">🤖 KI-Anbieter</a>
  </p>

  <p>
    <img alt="Version" src="https://img.shields.io/badge/Version-4.78.5-f59e0b?style=flat-square" />
    <img alt="Node" src="https://img.shields.io/badge/Node-20%2B-34d399?style=flat-square" />
    <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5-38bdf8?style=flat-square" />
    <img alt="CI" src="https://github.com/Strugglechen1337/Hermes-Bot/actions/workflows/ci.yml/badge.svg" />
    <img alt="Tailscale Empfohlen" src="https://img.shields.io/badge/Tailscale-Empfohlen-6366f1?style=flat-square" />
  </p>
</div>

## Neu in 4.62.0 – 4.78.0

- **Chats laufen wie ein Messenger (`4.62.0`):** Deine Nachricht erscheint sofort und bleibt an ihrem Platz, mehrere schnelle Nachrichten behalten ihre Reihenfolge, offline Geschriebenes geht raus, sobald die Verbindung zurück ist, eine verlorene Bestätigung führt nicht mehr zu doppeltem Senden, und eine Antwort läuft nach einem Verbindungsabbruch ohne Lücke weiter. Tippen bleibt auch in langen Chats flüssig. Das gilt auch für Gruppen.
- **Ruhigere Oberfläche (`4.63.0`):** Statt zehn gibt es in den Konto-Einstellungen noch sechs aufklappbare Zeilen in klaren Gruppen. Der Feed beginnt mit einer Zeile Kategorien; Wünsche und „Neu füllen“ liegen hinter einem Knopf. Routinen zeigen zuerst die Liste. Im Chat sagt eine einzige, immer gleich hohe Zeile, was der Bot gerade tut, und es gibt nur noch einen Stopp-Knopf.
- **„Gemerkt“ entfernt (`4.64.0`):** Wichtige Nachrichten pinnst du stattdessen im Chat an. Die Zentrale ist jetzt eine kurze Liste: Briefings, Aufgaben, Pakete, Ordner und Connectoren.
- **Feed zum Wischen (`4.65.0`):** Immer eine große Karte. Nach rechts (oder Herz) heißt „finde ich gut“: Sie liegt in den Favoriten, und es kommt mehr in dieser Art. Nach links heißt „nicht mehr“, „Drin lassen“ hebt sie für später auf. Am PC geht alles per Klick oder durch Ziehen mit der Maus, und jeder Schritt lässt sich zurücknehmen. Termine, Mails und Hinweise werden nur als erledigt abgelegt.
- **Kompaktmodus wirkt überall (`4.65.1`):** Nachrichten im Chat und die Bot-Liste rücken jetzt wirklich enger zusammen; im Chat bewirkte der Schalter bisher das Gegenteil.
- **Zurück aus den Favoriten und neun Fehler behoben (`4.65.2`, `4.65.3`):** Ein Pfeil oben links oder ein weiterer Tipp auf „Feed“ führt zurück zu allen Karten. Gewischtes bleibt gespeichert, auch wenn du sofort weitergehst oder eine Anfrage hängt, der Feed sagt, wenn er nicht geladen werden konnte, und nach einem Verbindungsabbruch erscheinen keine Antwortteile mehr doppelt.
- **Bildern beim Entstehen zusehen (`4.66.0`):** Während die KI Profilbilder oder Hintergründe erzeugt, füllt sich ein Balken, und in den leeren Feldern wabert Licht. Jedes Bild erscheint, sobald es fertig ist, und lässt sich sofort übernehmen.
- **Volle Breite auf dem zugeklappten iPhone Duo (`4.66.1`):** Fenster lassen rechts keinen leeren Streifen mehr frei; nur die Titelzeile neben der Uhr hält Abstand und bleibt beim Scrollen stehen.
- **Leiste unter der Uhr auf dem zugeklappten iPhone Duo (`4.67.0`):** Heute, Bots, Feed, Gruppen und Routinen stehen senkrecht im Streifen rechts; unten ist mehr Platz für den Inhalt.
- **Leiste auch im Chat auf dem zugeklappten iPhone Duo (`4.68.0`):** ein Tipp führt vom Bot- oder Gruppenchat auf jede Hauptseite; ein angefangener Text bleibt erhalten.
- **Handy sperren kostet keinen Fortschritt mehr (`4.69.0`):** KI-Bilder werden auf dem Server fertig und sind nach dem Entsperren, nach dem Schließen des Fensters und nach einem Neustart der App wieder da; ein Chat oder eine Gruppe mit arbeitenden Bots öffnet sich von selbst wieder und zeigt Werkzeug und Schritt.
- **Mitteilung, sobald die Bilder fertig sind (`4.70.0`):** Schließ das Fenster oder sperr das Handy, während die KI Bilder macht. Eine Mitteilung sagt dir, wenn sie fertig sind, und ein Tipp darauf führt direkt zu ihnen, auf jedem deiner Geräte. Solange du zuschaust oder wenn du schon eins übernommen hast, kommt keine; private Bots senden nie eine. Auch Mitteilungen zum Feed und zu fehlgeschlagenen Routinen öffnen jetzt ihre Seite.
- **Jedes Mal eine andere Person (`4.70.1`–`4.70.3`):** Für jeden Vorschlag beim Profilbild werden Haare, Haut, Augen, Gesicht und Alter ausgewürfelt, damit die KI nicht immer dasselbe Gesicht malt. Frauen sind immer schlank und Mitte 20. Was du selbst eintippst, hat Vorrang.
- **An einen Bot teilen (4.71.0):** Ein iOS-Kurzbefehl im Teilen-Menü schickt einen Link aus Instagram, YouTube, Safari und anderen in den normalen Chat eines Bots, auf Wunsch mit einem Satz dazu. Der Kurzbefehl ist sofort fertig, die Antwort kommt als Push.
- **Eigener Bildstil (4.72.0):** Beim Stil „Eigener“ zählt nur deine Beschreibung, bei Profilbild, Gruppenbild und Hintergrund.
- **Favoriten räumen sich selbst auf (4.73.0):** Hinweise wie Pakete, Termine und Mails verschwinden zwei Tage nach dem Herz von selbst aus den Favoriten und gelten nicht als Wunsch nach mehr davon. Tipps und Ideen bleiben, bis du sie entfernst.
- **Vorbei heißt weg (4.74.0):** Steht auf einer Feed-Karte ein Termin oder eine Frist, verschwindet sie nach dem letzten Tag von selbst, auch aus den Favoriten. Karten ohne Datum bleiben.
- **Weniger Wiederholungen (4.75.0):** Ein Tipp, der einer Karte der letzten 7 Tage sehr ähnelt, kommt nicht noch einmal unter neuem Titel. Hinweise, Termine und Mails kommen immer an.
- **Zugänge ohne Nachdenken (4.76.0):** Jeder Bot sucht einen Zugang zuerst selbst: in dem, was du schon eingegeben hast, und in 1Password, falls verbunden. Findet er nichts, erscheint eine Karte mit einem Feld, auch in Gruppen und wenn du den Chat erst später öffnest. Einmal eingeben reicht für alle Bots (private ausgenommen).
- **Browser übernehmen (4.77.0):** Kommt ein Bot an einem Robotertest oder etwas anderem nicht vorbei, das nur ein Mensch darf, erscheint eine Karte „Browser übernehmen“. Sie bleibt, bis du fertig bist, auch in Gruppen und wenn du den Chat erst später öffnest. Danach macht der Bot die Aufgabe von selbst zu Ende.
- **Jede Aufgabe hat einen Bot (4.78.0):** Termine, Einkauf, Mails, Nachrichten, Recherche, IT und Code haben je einen zuständigen Bot. Die anderen geben die Aufgabe einmal weiter und sagen dir, wer sie übernimmt. Ein Zugang kann einem Bot vorbehalten sein.

## Neu in 4.61.0

- **Große Fehlerrunde (`4.60.2`–`4.61.0`):** Offene 2FA-Abfragen und Freigaben überstehen einen App-Wechsel, laufende Antworten gehen beim Aufwachen weder verloren noch erscheinen sie doppelt, Pins und Reaktionen bleiben erhalten, gelikte Feed-Karten werden nie gelöscht.
- **Privater Bereich dicht:** Jeder Weg in einen privaten Chat (Link, Push, Lesezeichen, Suche) fragt zuerst nach der PIN, auch auf einem neuen Gerät; Abmelden sperrt sofort.

## Neu in 4.60.1

- **Zuverlässigere iOS- &amp; Desktop-Push-Nachrichten:** Der Service Worker (`sw.js`) ruft bei jedem eingehenden Push wieder immer `showNotification()` auf (verhindert iOS-Safari-Abosperren nach 3 stillen Pushes sowie verschluckte Nachrichten bei veraltetem `visibilityState` auf dem Sperrbildschirm) und fängt `pushsubscriptionchange` ab; der Server sendet mit `urgency: "high"` und 24-Stunden-TTL und überspringt Test-Pushes oder Freigaben am PC nicht mehr; beim Öffnen aktualisiert die App `/sw.js` und stellt widerrufene iOS-Abos automatisch wieder her.

## Neu in 4.60.0

- **Fotos & Dateien im Gruppenchat:** Gruppenräume unterstützen jetzt bis zu 8 Foto- oder Datei-Anhänge (Dateiauswahl oder Einfügen aus der Zwischenablage) über `/api/chat/file-upload`, zeigen sie direkt als `MEDIA:`-Vorschau für alle Bots im Raum an und geben lokale Vorschaubilder sofort wieder frei.
- **Ausgeblendete Feed-Karten bleiben weg:** Mit `×` ausgeblendete Feed-Karten werden jetzt die vollen 7 Tage vor erneutem Anlegen mit demselben Titel geschützt, statt beim nächsten Feed-Lauf wieder aufzutauchen.

## 1Password verbinden (optional)

1. Das Kommandozeilenprogramm von 1Password (`op`, ab 2.18) aus der offiziellen Paketquelle von 1Password auf dem Server installieren.
2. In 1Password einen eigenen Tresor nur für die Bots anlegen und nur die Zugänge hineinlegen, die sie nutzen dürfen. Jeder nicht private Bot kann alles darin lesen.
3. Auf 1Password.com ein Dienstkonto (Service Account) mit **Nur-Lese-Zugriff** auf diesen Tresor anlegen und den Schlüssel (`ops_…`) kopieren. 1Password zeigt ihn nur einmal; Tresore und Rechte lassen sich später nicht ändern. Zugänge, die du später in den Tresor legst, werden ohne weiteres Zutun gefunden.
4. Im Chat mit einem Bot **+ → Geheimnis** öffnen, den Schlüssel einfügen und speichern. Die App erkennt ihn von selbst.

`bin/find-login "<Dienst>"` sucht danach an beiden Stellen. Auf der Platte merkt es sich nur Namen, nie Werte.

## Highlights aus 4.55.0 – 4.59.2

- **Schneller & ruhiger chatten (`4.55`–`4.56`, `4.59.2`):** Gebündeltes 32-ms-Streaming, nachgeladener Direktchat (kleineres Start-Bundle), pausierte Hintergrund-Polls im Hintergrund, Routine-Rohdaten blitzen nicht mehr vor der Bot-Antwort auf, und unfertige Karten-Tags bleiben beim Streaming unsichtbar.
- **Heute-Suche & Desktop-Feinschliff (`4.58`–`4.59`):** Synonym-Suche auf Heute inkl. direktem `Browser · <Bot>`-Start, „Deine Bots“-Karte und zentrierte Routinen-Spalte auf dem PC, vollständige Tastaturbedienung für alle Dialoge (`useModalDialog`) sowie besser lesbare kleine Texte & pausierte Routinen.
- **Geprüfte Backups & Routen-Schutz (`4.57`, `4.58.4`, `4.59.1`):** Backups werden nach dem Schreiben per `tar -tzf` auf Lesbarkeit geprüft, die Medien-Route blockt Login-/Token-Dateinamen und ein automatischer Test prüft Login- und Same-Origin-Schutz für jede einzelne `/api/pocket/*`-Route.

## Neu in 4.54.0

- **Live-Status pro Anfrage:** Solange ein Bot auf seine Kollegen wartet, zeigt jede Karte, was Hermes über genau diese Anfrage weiß: in Warteschlange, arbeitet daran oder wartet auf deine Freigabe bzw. Antwort im Chat des anderen Bots. Vorher war nur erkennbar, ob der andere Bot überhaupt beschäftigt ist.

## Neu in 4.53.2

- Bot-Karten zeigen „Keine Rückmeldung“, sobald Hermes meldet, dass die Wartezeit abgelaufen ist, und den Grund in kurzer Form, die auch aufs Handy passt.

## Neu in 4.53.1

- **Bot-Karten** zeigen, warum eine Anfrage noch offen ist, zum Beispiel „wartet auf Freigabe“ oder „nicht erreichbar“. Offene Anfragen aus einer früheren Unterhaltung heißen „Keine Rückmeldung“.
- Die Karten öffnen gleich mit ihrem Status statt kurz „Status offen“ anzuzeigen. Eine gesammelte Hintergrund-Meldung von Hermes gilt nicht mehr als deine Nachricht.

## Neu in 4.53.0

- **Zusammenarbeit der Bots** im Direktchat: Eine kompakte Karte pro Anfrage zeigt, wer wen gefragt hat, und den Status je Bot (Antwort erhalten, ohne Antwort beendet, nicht beantwortet, Status offen). Den Anfragetext klappst du bei Bedarf auf. Ein Tipp auf den Namen öffnet den jeweiligen Bot.
- **Ehrlicher Status:** „Antwort erhalten“ erscheint nur, wenn Hermes eine per ID eindeutig zugeordnete Rückmeldung liefert. Das ist keine Bestätigung, dass die Aufgabe erledigt ist. Ohne sichere Zuordnung steht dort „Status offen“. Antworttexte werden nicht gespeichert, private Bots erscheinen als „Privater Bot“.

## Neu in 4.52.0

- **Heute** bündelt auf dem PC die Navigation und beide Spalten oben. Auf dem Handy bleibt die Navigation unten.
- **Chat → Verlauf** filtert geladene Chats nach Titel und Vorschau. Unter **… → Lokal archivieren** kannst du ältere Chats ausblenden und im Archiv wiederherstellen. Nur Sitzungs-IDs werden pro Konto und Bot auf diesem Gerät gespeichert. Private Bots, Hauptchat und aktuell geöffneter Chat sind vom Archivieren ausgenommen.
- **Medien** bietet bei mehr als sechs Einträgen eine Dateisuche. Der Einzelchat nimmt bis zu acht Anhänge auf und meldet überzählige Dateien.
- **Desktop** nutzt Strg oder ⌘ plus Alt und F für die Chatsuche, H für den Verlauf oder M für Medien.

## Neu in 4.51.1 &amp; 4.51.0

- **Freundliche Bot-Namen &amp; In-App-Bestätigungen (`4.51.1`):** „Heute“, das Aufgaben-Board und die übergreifende Suche zeigen überall die lesbaren Bot-Namen statt interner Profil-IDs (finden in der Suche aber weiterhin beides), und Bestätigungen im Aufgaben-Board nutzen das ruhige In-App-`ConfirmSheet` statt nativer Browser-Popups.

- **BFF-Sicherheit & Tresor-Isolation:** Die statische Dateiauslieferung prüft aufgelöste Relativpfade (blockiert Sibling-Verzeichniswechsel und Symlinks), die Same-Origin-Prüfung nutzt `Referer` als Fallback bei fehlendem `Origin`, und globale Briefing- sowie Freigabelisten blenden private Bots strikt aus.
- **Kollisionsfreie Stores & Limits:** Reaktionen, Checklisten, Freigaben, UI-Einstellungen und Gedächtnis-Änderungen schreiben über eindeutige atomare Temp-Dateien, weisen Prototyp-Schlüssel (`constructor`/`prototype`/`__proto__`) ab, begrenzen Reaktionen je Sitzung und lehnen zu große Payloads frühzeitig mit `413` ab.

## Neu in 4.50.0

- **Stabilere Gruppenchats & Entwürfe:** Gruppenräume speichern Entwürfe über Tab-Wechsel und Verbindungsabbrüche hinweg, synchronisieren nach kurzen Netzwechseln oder beim Entsperren inkrementell ohne leeren Ladebildschirm und warnen bei unbestätigtem Versand (inkl. erhaltenem Antwort-Zitat) vor doppelten Bot-Runden.
- **Reconnect- & iOS-Feinschliff:** Bereits beantwortete oder abgebrochene Freigaben erscheinen nach einem mobilen Reconnect nicht erneut, die Offline-Warteschlange trennt Profile sauber und alle Auswahl-/Textfelder in Menüs sowie das Feed-Wunschfeld nutzen auf kleinen Bildschirmen 16 px gegen ungewollten iOS-Safari-Zoom.

## Neu in 4.49.0

- **Medien & Speicherverbrauch:** Lokale Vorschaubilder gesendeter Anhänge geben ihren Speicher frei, sobald der Serververlauf die Nachricht übernimmt. Beim Schließen von PDF-Leser, Mediengalerie, Audio-/Video-Playern, privatem Bereich oder beim Abmelden werden Canvas-, Decoder- und Vorlade-Speicher sofort freigegeben; Bilder dekodieren asynchron.
- **Hintergrundbenachrichtigungen ohne Duplikate:** Browser-Fallback und Server-Watcher stimmen normale Chat-Pushes ab, stille Antworten und Emoji-Bestätigungen lösen keinen Push aus, ein bereits sichtbares App-Fenster unterdrückt doppelte System-Banner auf demselben Gerät und gelesene Gruppen schließen ihre Benachrichtigung. Freigaben, 2FA-Codes und Rückfragen im Chat nutzen eigene Kennungen und bleiben auch in der Nachtruhe hörbar.

## Neu in 4.48.0

- **Versandstatus** zeigt bei der zuletzt abgeschickten Chatnachricht „Wird gesendet…“ und nach der Bestätigung durch das Gateway „Gesendet“. Das ist keine Lesebestätigung.
- **Verbindungsabbruch beim Senden** kann bedeuten, dass der Bot bereits arbeitet. Fehlt die Bestätigung, bleibt der Text in der Warteschlange stehen. Prüfe den Verlauf, bevor du den Versand wiederholst. Bei Anhängen erscheint ein Hinweis. Texte, die noch nicht gesendet wurden, werden nach dem Wiederverbinden weiterhin automatisch übertragen.
- **Lange Chats** verwenden bereits berechnete Sichtbarkeitsinformationen erneut. Ein hängender Verbindungsaufbau wird nach 15 Sekunden neu gestartet.

## Suche und Ansicht in 4.47.0

- **Heute → Überall suchen** öffnet ab zwei Zeichen die Suche in Bots, Chats, Aufgaben, Routinen, Briefings und gemeinsamen Dateien. Treffer für Aufgaben und Routinen öffnen die gefilterte Ansicht.
- **Tagesbericht** zeigt Fehler sofort. Andere Meldungen und erledigte Aufgaben lassen sich aufklappen.
- **Bots** zeigt offene Freigaben an. Auf einem Listeneintrag nach links wischen, um ihn anzuheften oder nach Bestätigung auszublenden. Zum Wiederherstellen im Konto die ausgeblendeten Bots einblenden.
- **Konto → Startseite & Ansicht** bietet drei Schriftgrößen für Chatnachrichten, vier Akzentfarben und eine optionale Vorschau für lange Bot-Antworten. Die Auswahl gilt auf diesem Gerät.

## Chat und Bot-Einstellungen

Im Chat öffnet **+** Anhänge, Browser und Geheimnisse. Unter **…** erreichst du Suche, Verlauf, Medien, Modell und Bot-Einstellungen. „Weitere Optionen“ enthält auch „Verlauf neu laden“. Tippe in den Bot-Einstellungen auf das Bild für die Fotoauswahl oder auf den Modellnamen zum Wechseln. Profiländerungen speichern nur die bearbeiteten Felder.

Beispielansichten mit Testdaten

<p align="center">
  <img src="docs/screenshots/chat-menu-462.png" width="270" alt="Chatmenü" />
  <img src="docs/screenshots/bot-profile-462.png" width="270" alt="Bot-Einstellungen" />
</p>

## Neu in 4.46.1

**Heute** zeigt bis zu zwei aktive Bots und die nächste Routine. Im Tagesbericht stehen Fehler ganz oben. Die vollständige Übersicht sowie die Aufgaben öffnen sich bei Bedarf. Unter **Konto → Startseite & Ansicht** kannst du direkt mit der Botliste starten. Dort findest du auch den Kompaktmodus. Benachrichtigungen und „Modelle & Gedächtnis“ haben eigene Bereiche im Konto. „Verlauf neu laden“ steht im Chatmenü.

Die folgenden Screenshots zeigen Beispieldaten.

<p align="center">
  <img src="docs/screenshots/today-446.png" width="270" alt="Heute" />
  <img src="docs/screenshots/report-446.png" width="270" alt="Tagesbericht" />
</p>

## Neu in 4.46.0

Aktiviere **Heute → Aufgaben → Geräte synchronisieren** auf jedem Gerät mit demselben Hermes-Konto. Die erste Aktivierung übernimmt Aufgaben sichtbarer Bots samt Notizen. Ausschalten wechselt zur getrennten lokalen Liste und erhält die Serverkopie. Offline-Änderungen werden vorgemerkt. Gleichzeitige Bearbeitungen erscheinen als Konfliktkopie. Über die Suche findest du Aufgaben, Bots und Notizen. Öffne den zugehörigen Chat oder weise eine Aufgabe außerhalb von „In Arbeit“ neu zu.

**Konto → Benachrichtigungen** bietet für System-Push eine gerätebezogene Bündelung und Nachtruhe von 22 bis 7 Uhr. Freigaben und Betriebswarnungen behalten die Standardeinstellungen. Die Unterstützung hängt von Browser und Betriebssystem ab.

## Neu in 4.45.0

Unter **Heute** findest du laufende Aktivitäten, Freigaben, den Tagesbericht, Modellinformationen und ein lokales Aufgabenboard. **Strg/Cmd + K** öffnet die Suche nach Bots und Funktionen. Über „Als Chatentwurf“ kannst du Aufgaben prüfen und absenden. Nach der Versandbestätigung wechselt der Status auf „In Arbeit“. Eindeutig zugeordnete Antworten erscheinen zur Prüfung. Du kannst den Status auch manuell setzen.

Die Warteschlange behält Texte bis zur Bestätigung und wiederholt vorübergehend fehlgeschlagene Übertragungen mit wachsendem Abstand. Private Entwürfe und private Offline-Nachrichten bleiben nur im geöffneten Chat. Aufgaben, Anzeigeoptionen und Warnschwellen liegen auf diesem Gerät. Die Schwellen beziehen sich auf gemeldete Kosten über 24 Stunden oder 30 Tage. Sie begrenzen die Abrechnung nicht.

<p align="center">
  <img src="docs/screenshots/hero-overview.svg" alt="Hermes Bots Mobil- und Split-Screen-Vorschau" width="100%" />
</p>

---

## Warum Hermes Bots?

**Hermes Bots** macht aus deinem selbstgehosteten **Hermes Agent** einen schnellen, nativen Mobile-Messenger für **iPhone, iPad, iPhone Duo / Foldables und Desktop** – während **100 % deiner Chats, Bots, Routinen, Medien, Browser-Logins und API-Keys privat auf deinem eigenen Server bleiben**.

<p align="center">
  <img src="docs/screenshots/features-grid.svg" alt="Hermes Bots Funktionsübersicht" width="100%" />
</p>

---

## 📸 Screenshots &amp; Einblicke

### Tageszeitungs-Briefings &amp; Vorlesen (`v4.29+`)
<p align="center">
  <img src="docs/screenshots/morning-newspaper.svg" alt="Morgenüberblick im Tageszeitungs-Layout mit KPI-Kacheln, Leitartikel, Live-Regenradar und Vorlesen-Button" width="100%" />
</p>

### Smarte 3-Zonen-Freigaben, Stimmen, Live-Browser &amp; Auto-Übergabe (`v4.27–v4.30`)
<p align="center">
  <img src="docs/screenshots/security-approvals-handover.svg" alt="Smarte 3-Zonen-Sicherheitsfreigaben, nächtliche Auto-Übergabe, Stimmen und Live-Docker-Browser" width="100%" />
</p>

---

## ✨ Alle Funktionen

### 💬 Mobiler Messenger &amp; Multi-Bot-Komfort
- **Chef-Bot &amp; angepinnte Bots:** Markiere deinen Haupt-Koordinator (★ Chef-Badge) und Lieblings-Bots ganz oben – automatisch über alle Geräte synchronisiert.
- **Split-Screen &amp; iPhone-Komfort:** Wischen vom linken Rand zum Zurückgehen, Pull-to-Refresh, automatische Entwürfe pro Bot, globale &amp; In-Chat-Suche, Antworten/Zitieren, Emoji-Reaktionen, angepinnte Nachrichten, 1-Tipp-Schnellaktionen und adaptiver 2-Spalten-Split-Screen für breite/faltbare Displays.
- **Live-Status auf einen Blick:** Atmende Avatar-Ringe zeigen sofort, was ein Bot gerade tut – **orange** für dich, **grün** für einen anderen Bot, **violett** für eine Routine – inklusive Live-Leiste mit aktuellem Arbeitsschritt.
- **Gruppen-Chats &amp; Teamwork:** Multi-Bot-Gruppenräume, Übergabe-Karten zwischen Bots, ein **gemeinsamer Ordner** für dich und alle Bots, abhakbare **Checklisten** (`[CHECKLIST: ...]`), wischbare **Such- &amp; Angebotskarten** und eine **Paket-Übersicht** (`Pakete`).
- **Inline-Medien, Videos &amp; Pinch-Zoom-PDFs:** Von Bots erzeugte Bilder (`MEDIA:/...`), Videos, Audio und Dateien laufen direkt im Chat – mit 1-Tipp-Kopieren, nativem iOS-Teilen, eigener **Medien-Galerie pro Bot** und scharfem Pinch-to-Zoom-PDF-Viewer.
- **Erinnerungen &amp; Schreibstil:** Sieh ein und lösche gezielt einzelne Bot-Erinnerungen (mit automatischem Server-Backup vor jeder Löschung) und passe Tonfall, Länge und Emojis je Bot an.

### 📰 Morgenbriefing als Tageszeitung (`bin/publish-page` + `pocket-page`-Skill)
- **Redaktionelles Zeitungs-Layout:** Mitgeliefertes `bin/publish-page` + `pocket-page`-Skill verwandeln JSON in eine ruhige Dark-Mode-Tageszeitung mit **2×2 KPI-Kacheln**, **Leitartikel**, Lesezeit-Anzeige und kuratierten Rubriken.
- **Live-Regenradar &amp; Stundenprognose:** Eingebettetes Windy-Live-Radar plus kompakte 4-Spalten-Regenleiste mit sauberer Quellenangabe direkt unter der Karte.
- **Einklappbare Routinen &amp; In-App-Seitenlinks:** Routinen und technische Statuschecks falten sich in saubere `<details>`-Akkordeons ein. Querverweise zwischen Briefings öffnen direkt in der App mit Zurück-Button – trotz strenger CSP-Sandbox.
- **Vorlesen-Button direkt im Briefing:** Lass dir dein Morgenbriefing beim Kaffee vorlesen (eingeklappte Routinen und Fußnoten werden automatisch übersprungen).

### 🎙️ Spracheingabe, ChatGPT- &amp; Piper-Stimmen, iOS Siri
- **Lokale `faster-whisper`-Spracheingabe:** Schnelles Diktieren direkt auf deinem Server mit automatischem **20-Minuten-Idle-Shutdown** (gibt im Leerlauf ~500 MB RAM frei; startet beim nächsten Mikrofon-Tipp wieder).
- **Sprachnachrichten &amp; eigene Stimmen pro Bot:** Sprich direkt mit deinen Bots und lass sie mit **ChatGPT-Stimmen** (`gpt-4o-mini-tts` via optionalem OpenAI-TTS-Key) oder **100 % lokalen Piper-Stimmen** (`scripts/install-voices.sh`) als automatischem Fallback antworten.
- **iOS Kurzbefehle / Siri:** Sprich deine Bots per **„Hey Siri“**, Action-Button oder CarPlay über einen geschützten Bearer-Token an (private Bots serverseitig gesperrt).

### 🛡️ Smarte 3-Zonen-Freigaben &amp; Privater Bereich
- **3-Zonen-Sicherheitsampel:**
  - 🟢 **Grün (Auto):** Reine Lese-Aktionen (Websuche, Dateien lesen, IMAP-Posteingang prüfen) laufen ohne nervige Rückfragen.
  - 🟡 **Gelb (Direkt / 1-Tipp-Regel):** Direkte Nutzeraufträge laufen ohne Doppel-Rückfrage; für unkritische Aktionen gibt es direkt den **1-Tipp-Button „Künftig für \<Bot\> erlauben“**.
  - 🔴 **Rot (Immer fragen):** E-Mail-Versand/Änderungen, Käufe/Bestellungen, Löschungen und System-/SSH-Pfade sind hart geschützt und fragen **immer** nach deiner Freigabe.
- **Push-Freigaben &amp; Verlauf:** Hintergrund-Bots fragen per `bin/ask-approval` über Push nach (`Freigeben` / `Ablehnen`), mit übersichtlichem Verlauf unter **Profil → Sicherheitsfreigaben**.
- **Privater Bereich (Bot-Tresor):** Isoliere sensible Bots hinter einer serverseitig gehashten PIN – unsichtbar in der Hauptliste, ausgeschlossen aus Briefings und **serverseitig hart gegen Web-Push, Siri &amp; gemeinsame Browser gesperrt**.

### 🌐 Live-Docker-Browser (geteilt &amp; isoliert)
- **Zwei vorkonfigurierte Container:** Ein persistenter **Einkaufs-Browser** (`:9223`, behält Shop-Logins) und ein reiner **Recherche-Browser** (`:9224`, automatisch für alle nicht-privaten Bots), inklusive wöchentlichem Update- und täglichem Backup-Timer.
- **Eigener Browser pro Bot:** Jeder Bot (auch private Bots) kann per Klick seinen eigenen, isolierten Chromium-Container bekommen.
- **Zuschauen, helfen &amp; vormachen:** Öffne den echten Browser direkt in der App, erledige 2FA-Logins selbst (Sessions überleben App-Wechsel auf iOS bis zu 170s), tippe auf **„Ich bin fertig“** oder führe eine Aufgabe einmal vor, damit der Bot sie als Skill lernt (Passwörter werden nie aufgezeichnet).

### 🔄 Nächtliche Auto-Übergabe, Backups &amp; Stabilität
- **Nächtliche Auto-Übergabe (`04:00 Uhr`):** Fasst ruhende, nicht-private Chats ab 500 Nachrichten automatisch per offizieller `hermes chat`-CLI zusammen und startet einen frischen, schnellen Chat (alter Verlauf bleibt erhalten) – überspringt aktive Chats (< 30 Min.), offene Freigaben, Rückfragen und private Bots. Schaltbar unter **Profil → Auto-Übergabe (Nachts)**.
- **Tägliche App- &amp; Bot-Konfig-Backups:** Automatische tägliche `.tgz`-Sicherungen (7 Tage rotierend, `0600`) für App-Daten, Shared-Ordner und Bot-Konfigs (ohne Zugangsdaten).
- **Saubere Live-Updates:** Fehlende `/assets/*`-Hashes liefern sauberes HTTP 404 und lösen auf iOS-PWAs automatisch einen einmaligen Reload aus.

---

## ⚡ Schnellinstallation (von Hand oder per KI)

### Option 1: Von Hand (1 Befehl)
Auf deinem Linux-/macOS-Server, auf dem **Hermes Agent** bereits läuft:

```bash
curl -fsSL https://raw.githubusercontent.com/Strugglechen1337/Hermes-Bot/main/scripts/install.sh | bash
```

Auf einem frischen Rechner ohne Node.js oder Docker holt das Skript beides direkt mit (Docker braucht `sudo`):

```bash
curl -fsSL https://raw.githubusercontent.com/Strugglechen1337/Hermes-Bot/main/scripts/install.sh | bash -s -- --install-deps
```

**Was der Installer automatisch einrichtet:**
1. Klont/aktualisiert Hermes Bots nach `~/hermes-bots` (lässt `.env` und `.data/` unberührt) und baut Web-PWA + Node-BFF (`npm ci && npm run build`).
2. Richtet den `systemd --user`-Dienst (`hermes-bots.service` + `loginctl enable-linger`) ein – strikt gebunden an `127.0.0.1:9135`, startet nach jedem Reboot automatisch.
3. Macht Bot-Werkzeuge ausführbar (`bin/publish-page`, `bin/send-push`, `bin/ask-approval`) und synchronisiert den mitgelieferten **`pocket-page`-Zeitungs-Skill** in `~/.hermes/skills/pocket-page` sowie alle bestehenden Bot-Profile (`scripts/sync-skills.sh`).
4. Installiert beide **Docker-Bot-Browser** (Einkauf + Recherche) inkl. wöchentlichem Update- und täglichem Backup-Timer (überspringbar mit `--no-browsers`).
5. Richtet privates HTTPS über **Tailscale Serve** (`:8444 → 127.0.0.1:9135`) ein und prüft zum Schluss alles mit `scripts/doctor.sh`.

### Option 2: Von deiner KI installieren lassen 🤖
Gib deinem KI-Agenten (Codex, Claude, Antigravity …) einfach dieses Repo und **[`docs/INSTALL-FOR-AI.md`](docs/INSTALL-FOR-AI.md)** – ein Schritt-für-Schritt-Playbook mit Vorab-Checks, Sicherheitsregeln, Rückfragen an dich und Abschlussprüfung.

Ausführliche Schritt-für-Schritt-Anleitungen: **[`docs/INSTALL.de.md`](docs/INSTALL.de.md)** · **[`docs/INSTALL.md`](docs/INSTALL.md)**

---

## 🔒 Tailscale empfohlen (Sicherste Einrichtung)

Für maximale Sicherheit empfehlen wir ausdrücklich **[Tailscale](https://tailscale.com/)** statt offener Router-Ports:

```bash
tailscale serve --bg --https=8444 http://127.0.0.1:9135
```

- **Keine offenen Ports im Router:** Dein Server bleibt im öffentlichen Internet unsichtbar.
- **Automatisches gültiges HTTPS:** Pflicht für iOS-Home-Bildschirm-PWAs, Web-Push und Mikrofon-Zugriff.
- **Zugriff nur im privaten Tailnet:** Nur deine eigenen angemeldeten Geräte erreichen die App.
- **Überlebt Neustarts:** `tailscale serve --bg` bleibt nach Reboots automatisch aktiv.

Danach `https://<dein-server>.ts.net:8444` in **Safari auf dem iPhone** öffnen → **Teilen** → **„Zum Home-Bildschirm“**.

---

## 🤖 Unterstützte KI-Anbieter

Direkt in der App unter **Konto → KI-Anbieter &amp; API-Keys** (Write-Only in die geschützte `.env` auf deinem Server – Keys verlassen deinen Server nie):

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
| **Ollama (Lokal)** | `OLLAMA_BASE_URL` | 100 % lokale Modelle auf deiner Hardware |

Jeder Bot kann sein eigenes Modell plus automatischen Fallback (z. B. Anthropic-Fallback bei Limits) nutzen.

---

## 🔄 Auto-Updater &amp; Systemcheck

- **Update-Prüfung in der App:** Unter **Konto → Prüfen** siehst du sofort, ob eine neuere GitHub-Version verfügbar ist.
- **Sicheres 1-Befehl-Update** (lässt `.env`, `.data/` und alle Hermes-Profile unberührt; aktualisiert auch Bot-Tools &amp; Skills):
  ```bash
  cd ~/hermes-bots && bash scripts/update.sh
  ```
- **Systemcheck jederzeit:** `bash ~/hermes-bots/scripts/doctor.sh` (oder in der App unter **Konto → Systemcheck**).

---

## 🎙️ iOS Kurzbefehle / Siri einrichten

1. Öffne in Hermes Bots **Konto → Teilen, Kurzbefehle & Siri → Einrichten** und kopiere den **Auth-Header**.
2. Lege in der Apple-App **Kurzbefehle** die Aktion **Inhalte von URL abrufen** an:
   - **URL:** `https://<dein-tailnet-host>:8444/api/pocket/shortcut`
   - **Methode:** `POST`
   - **Header:** `Authorization` → kopierten `Bearer ...`-Header einfügen
   - **JSON-Body:** `{"bot": "nova-chief", "text": "<Diktierter Text>"}`
3. Optional danach **Text sprechen** mit dem Feld `reply` – fertig!

**Teilen-Menü:** Die Anleitung mit Kopierknöpfen steht unter **Konto → Teilen, Kurzbefehle & Siri**. Der Kurzbefehl schickt `{"bot": "<Name>", "note": "<optional>", "text": "<Link>"}` mit demselben Header an `/api/pocket/share`.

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
