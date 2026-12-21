# Übergabe für v4.53.0 – Zusammenarbeit der Bots im Direktchat

**Stand auf `feat/team-453`** – Die Quellcodeanalyse ist abgeschlossen. Dieser Commit enthält nur die Übergabe. Für 4.53.0 gibt es noch keinen Anwendungscode, keine neuen Tests, keine Versionsänderung und kein Deployment.

## Einstieg

1. Lies `AGENTS.md`, `README.md` und `PROJECT.md`. Prüfe vor Änderungen `git worktree list`, `git status -sb`, `git fetch origin` und `git log --oneline --left-right origin/main...HEAD`.
2. Arbeite auf `feat/team-453` weiter. Bei parallelen Änderungen zuerst abgleichen. Einen älteren Worktree auf `feat/media-push` mit eigenen Änderungen unangetastet lassen. Keine alten Patches pauschal übernehmen.
3. Beginne mit einem Regressionstest für zwei gleichlautende Anfragen an verschiedene Bots und für dieselbe Anfrage in einer späteren Gesprächsrunde.

## Verifizierte Ausgangsversion

Beim Abschluss von [v4.52.0](https://github.com/Strugglechen1337/Hermes-Bot/releases/tag/v4.52.0) standen `main`, `feat/hermes-pocket-mvp` und der Tag auf `6fbfbe29bc99500e3fd45f62fbe785254a853f1f`. Typecheck, 417 Tests in 106 Dateien, Build und [Linux-CI](https://github.com/Strugglechen1337/Hermes-Bot/actions/runs/50813250193) waren grün. Beim damaligen Deployment waren Dienst und HTTP-Abruf (200) erfolgreich und die ausgelieferten JS- und CSS-Dateien stimmten mit dem Build überein. Für diese Übergabe wurde der Server nicht erneut geprüft.

Der Stand enthält die vorherigen Antigravity-Arbeiten, die obere Desktop-Navigation in Heute, das lokale Chatarchiv, Suchfilter, Desktop-Kürzel und bis zu acht Anhänge. Die mobile Heute-Ansicht beibehalten.

## Ziel und Grenzen

Im bestehenden Direktchat soll erkennbar sein, welcher Bot wen gefragt hat, wer geantwortet hat und wo der Status offen ist. Vorschlag für die Oberfläche ist eine kompakte Karte pro zusammengehöriger Anfrage mit Anzeigenamen, Status je Ziel und bei Bedarf aufklappbaren Details. Den zugänglichen Sprung zum Bot erhalten. Keine zusätzlichen Haupttabs, dauerhaften Knöpfe oder weiteren Polling-Schleifen.

## Befunde im Ausgangscode

| Stelle | Beobachtung und Konsequenz |
| --- | --- |
| `src/lib/botHandoff.ts:1–74`, `shared/types.ts:87` | `extractHandoffs` verarbeitet `message_agent` und normalisiert Aliase wie `@hermes` auf `default`. Nur Ziele und Text bleiben erhalten. Die vorhandene Test-ID `c1` geht verloren. Beide Typdefinitionen abgleichen. |
| `src/lib/hermesApi.ts:390–419` | `normalizeMessages` erhält die Tool-Aufrufe des Assistenten, verliert beim Ergebnis aber `tool_call_id`. Zuordnung vor dem Ausfiltern interner Zeilen prüfen. |
| `src/lib/unreadStore.ts:277`, `server/pushWatcher.ts:209` | Der Text „Your teammate answered.“ dient bereits zum Ausblenden interner Nachrichten. Das konkrete Antwortformat wurde nicht live verifiziert. Aus diesem Text allein lässt sich kein Ziel sicher ableiten. |
| `src/components/DirectChatView.tsx:1913–1986` | Der Abgleich mit der Historie entfernt Live-Einträge allein anhand des Nachrichtentexts über Gesprächsrunden hinweg. Nur der letzte Eintrag nahe dem Verlaufende steuert die Aktivitätsabfrage alle vier Sekunden. Nach Fehlern können alte Werte stehen bleiben. |
| `src/components/DirectChatView.tsx:2186–2206, 3485–3500, 3982–4002` | Live-Ereignisse werden anhand von Text und Zielen zusammengeführt. Das Tool-Ende löscht nur das aktive Tool. Mehrere Einzelkarten und eine zusätzliche Arbeitsanzeige können nebeneinander erscheinen. Nur die letzte Karte erhält Live-Status. |
| `src/components/HandoffCard.tsx`, `src/lib/hermesApi.ts:1150`, `server/botActivity.ts`, `src/styles/app.css:4124` | Aktivität betrifft das Profil insgesamt. Ein Bot kann parallel an einer Routine arbeiten. Weder Aktivität noch Leerlauf beweisen den Bearbeitungsstand der Anfrage. |
| `src/lib/chatCache.ts:162–181`, `src/lib/olderMessages.ts:23` | Der Vergleich berücksichtigt bei Übergaben nur die Anzahl. Geänderte Ziele oder Antworten können bei gleicher Anzahl unsichtbar bleiben. Beim Anpassen das Nachladen älterer Nachrichten absichern. |

## Empfohlene Umsetzung und offene Entscheidungen

1. Anhand bereinigter Testdaten klären, welche IDs und Einzelantworten Verlauf und Live-Ereignisse tatsächlich liefern. Optionale Aufruf-ID erhalten. Ergebnisse nur über eine eindeutige ID innerhalb derselben Sitzung und Gesprächsrunde zuordnen. Ohne ID höchstens für die Anzeige nach normalisierten Zielen und Text innerhalb derselben Runde abgleichen. Wiederholte echte Aufrufe bewahren.
2. „Antwort erhalten“ nur bei eindeutig zugeordnetem positivem Ergebnis zeigen. Das ist keine Bestätigung der Aufgabenerledigung. Bei Sammelantworten ohne eindeutiges Ziel keine Einzelantworten erfinden. Sonst „Status offen“ anzeigen. Bei Verbindungsverlust, neuer Runde oder Sitzungswechsel veraltete Live-Hinweise verwerfen.
3. Verlauf und Live-Karten zusammenführen. Allgemeine Aktivität getrennt halten und doppelte Arbeitsanzeigen vermeiden. Private Bots und interne Tool-Daten schützen. Bestehende Regeln für Ungelesen-Zähler und Push beibehalten. Keine Rohdaten, Zugangsdaten, Serverkonfigurationen oder persönlichen Nachrichten in Git übernehmen.

## Abnahme vor einem späteren Release

- `src/lib/botHandoff.test.ts`, Cache- und Paginationstests ergänzen. Komponenten mit simuliertem Verlauf und WebSocket prüfen. Fälle umfassen parallele Aufrufe, vertauschte Reihenfolge, Wiederholungen, fehlende IDs, unbekannte und private Ziele, Verbindungsabbruch und Sitzungswechsel.
- Über den normalen App-Einstieg bei 100 % Zoom mit 375 und 1596 px Breite prüfen. Lange Namen, mehrere Ziele, Tastaturbedienung und den Sprung zum Bot testen.
- Bei frischem Checkout `npm ci`, dann `npm run typecheck`, `npm test`, `npm run build` und `git diff --check` ausführen. Ergebnisse und verbleibende Grenzen festhalten.
- Diese Dokumentation allein nicht deployen. Keine echten Nachrichten oder Routinen für Tests auslösen. Vor einem späteren Release den aktuellen Auftrag und den Produktionsstand erneut abgleichen.
