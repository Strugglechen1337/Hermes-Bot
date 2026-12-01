---
name: pocket-page
description: Erstellt schön gestaltete Seiten im Tageszeitungs- und Magazin-Look (Tagesbriefing, News-Überblick, Bericht, Recherche, Plan, Dashboard) und sendet sie als antippbare Karte direkt in den Hermes-Bots-Chat.
---
# Seiten & Briefings direkt in den Chat senden (Hermes Bots)

Nutze diesen Skill, wenn der Nutzer ein **Briefing, Tagesbriefing / Tageszeitung, News-Überblick,
Bericht, Recherche-Ergebnis, Reiseplan, Vergleich, Wochenplan, Dashboard** oder allgemein eine
„Seite“ möchte – oder wenn deine Antwort für eine normale Chatnachricht zu lang und strukturiert wäre.

## Ablauf

1. Inhalte recherchieren (z. B. `web_search`, Browser, eigene Dateien). Nur echte,
   überprüfte Informationen verwenden und Quellen-Links angeben. Nichts erfinden.
2. Inhalt als JSON-Datei speichern (empfohlen – wird automatisch im Hermes-Bots-Zeitungsdesign gestaltet):

```bash
cat > /tmp/briefing.json <<'JSON'
{
  "eyebrow": "Morgenausgabe",
  "title": "Dein Morgenüberblick",
  "subtitle": "Wetter, Termine & deine persönliche Tageszeitung",
  "metrics": [
    { "icon": "🌡️", "label": "Wetter", "value": "12 °C · Trocken", "detail": "Höchstwert 16 °C", "tone": "ok" },
    { "icon": "📅", "label": "Heute", "value": "2 Termine", "detail": "10:00 Stand-up", "tone": "accent" },
    { "icon": "✉️", "label": "Mails", "value": "Alles ruhig", "detail": "0 wichtige Mails", "tone": "ok" },
    { "icon": "🏠", "label": "Zuhause", "value": "1 Hinweis", "detail": "Einkaufsliste aktiv" }
  ],
  "intro": "Kurzer, persönlicher Einstieg in 1–2 Sätzen.",
  "highlights": [
    "Knackiger Punkt 1 (keine langen Technik-/Lizenzhinweise hier!)",
    "Knackiger Punkt 2",
    "Knackiger Punkt 3"
  ],
  "lead": {
    "tag": "Leitartikel",
    "title": "Wichtigste Schlagzeile des Tages",
    "text": "3–4 informative Sätze zur Einordnung, Hintergründen und Relevanz.",
    "url": "https://quelle.example/artikel",
    "source": "quelle.example",
    "image": "https://quelle.example/bild.jpg"
  },
  "radar": {
    "lat": 52.5200,
    "lon": 13.4050,
    "zoom": 10,
    "label": "Live-Regenradar",
    "forecast": [
      { "time": "06–07", "rain": "0,0 mm", "prob": "0 %", "past": true },
      { "time": "07–08", "rain": "0,0 mm", "prob": "5 %" },
      { "time": "08–09", "rain": "0,2 mm", "prob": "20 %" },
      { "time": "09–10", "rain": "0,0 mm", "prob": "5 %" }
    ],
    "note": "Modellvorhersage (kein Radar).",
    "attribution": "Quelle: [Open-Meteo](https://open-meteo.com/) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)"
  },
  "sections": [
    {
      "icon": "📍",
      "title": "Lokal",
      "items": [
        {
          "title": "Schlagzeile",
          "text": "2–3 informative Sätze Zusammenfassung.",
          "url": "https://quelle.example/artikel",
          "source": "quelle.example",
          "tag": "Lokal"
        }
      ]
    },
    {
      "icon": "🤖",
      "title": "KI & Tech",
      "items": []
    },
    {
      "icon": "⏰",
      "title": "Aktive Routinen & Zeiten",
      "collapsed": true,
      "items": []
    }
  ],
  "footer": "Stand: heute früh · Quellen siehe Artikel-Links."
}
JSON
```

### Gestaltungs-Features im JSON (alle optional, frei kombinierbar)
- **`metrics`** (bis 6 Kacheln, ideal 4): Der 5-Sekunden-Überblick ganz oben (`tone`: `"ok"`, `"warn"` oder `"accent"`).
- **`highlights`** (*Auf einen Blick*): 3–5 kurze, lesbare Tagespunkte – **niemals** mit Regen-Beipackzetteln, Zeitstempel-Erklärungen oder Lizenztexten vollstopfen!
- **`lead`** (oder `"featured": true` an einem Artikel): Prominenter **Leitartikel** mit großer Zeitungs-Überschrift und optionalem Titelbild.
- **`radar.forecast` + `radar.note` + `radar.attribution`**: Kompakte stündliche Regenprognose direkt unter dem Live-Radar inklusive sauberer Quellen-/Lizenzzeile.
- **`sections[].collapsed: true`**: Einklappbares Akkordeon (`<details>`) für lange oder technische Zusatzblöcke (z. B. *Aktive Routinen & Zeiten*, *Quellen & Technik*).
- **Interne Verlinkung auf andere Pocket-Seiten:** Immer als relativen Pfad `/api/pocket/pages/<id>` angeben (niemals `http://127.0.0.1:9135/...`). Hermes Bots öffnet sie direkt in der App mit Zurück-Button.

Alternativ: `--markdown datei.md` oder `--html datei.html`.

3. Veröffentlichen:

```bash
__INSTALL_DIR__/bin/publish-page --bot "<dein-profilname>" \
  --title "Dein Morgenüberblick" \
  --summary "Kurze 1-Satz-Vorschau für Chat & Push" \
  --json /tmp/briefing.json
```

4. Das Skript gibt genau eine Zeile aus, z. B.
   `[POCKET_PAGE: dein-morgenueberblick-20261201-a1b2c3 | Dein Morgenüberblick | Kurze Vorschau]`.
   **Setze diese Zeile unverändert ans Ende deiner Chat-Antwort.** Hermes Bots zeigt
   daraus automatisch eine antippbare Vorschaukarte, die die Seite im Vollbild öffnet.

## Routinen / geplante Briefings

Bei geplanten Aufgaben (z. B. jeden Morgen ein Briefing) zusätzlich `--notify` anhängen,
damit eine Push-Benachrichtigung kommt. Die `[POCKET_PAGE: …]`-Zeile trotzdem in
die Antwort schreiben.

## Weiterleiten an andere Bots

Wenn du eine Seite für einen anderen Bot erstellst und per `message_agent` übergibst:
- Veröffentliche die Seite direkt selbst mit `__INSTALL_DIR__/bin/publish-page` und schicke die ausgegebene Zeile `[POCKET_PAGE: id | Titel | Kurzbeschreibung]` unverändert mit.
- Der empfangende Bot übernimmt diese `[POCKET_PAGE: ...]`-Zeile oder verlinkt die Seite intern via `/api/pocket/pages/<id>`.

## Regeln

- Niemals Passwörter, Tokens, Kartendaten oder andere Geheimnisse in Seiten schreiben.
- Bilder nur als direkte `https://`-Bild-URLs aus seriösen Quellen.
- Mobil & redaktionell denken: klare Schlagzeilen, informative 2–3-Satz-Anrisse, wichtigste Infos zuerst, Technik-Hinweise einklappen.
- Die Seite ist privat: Sie wird nur in Hermes Bots nach Anmeldung angezeigt.
