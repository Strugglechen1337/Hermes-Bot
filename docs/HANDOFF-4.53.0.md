# Übergabe für v4.53.0 – Zusammenarbeit der Bots im Direktchat

**v4.78.7 (30.12.2026):** Rohtexte der Routinen waren auf Handy und PC im Chat sichtbar. Ursache: Hermes markiert die stille Antwort `[SILENT]` als versteckt, die App verwarf die Zeile beim Laden, die Übergabe sah unbeantwortet aus. Jetzt merkt `normalizeMessages` das als `answered_silently` an der Nachricht; wirkt auch auf alte Verläufe.

**Serveränderung 30.12.2026 (ohne Codeänderung):** Die Morgenläufe von Lea (Zeitung) und Lena (Termine) liefern nicht mehr in Novas Bot-Chat (`deliver: local`). Nova liest beide Ausgaben ohnehin als Datei; im Chat bleibt nur die Morgennachricht mit Seitenlink.

## Nachtrag Morgenbriefing (Claude, 27.12.2026)

Auf Wunsch des Users umgebaut. Die App selbst ist unverändert (weiter v4.78.6), der Dienst wurde nicht neu gestartet. Im Repo geändert ist nur `bin/publish-page`; alles andere sind Skripte und Routinen auf dem Server und bleibt dort.

**Arbeitsteilung:** Der Briefing-Bot schreibt nur noch Termine, Mails, Pakete, Leitartikel, Nachrichten und IT-Punkte als Entwurf. `~/.hermes/scripts/briefing_veroeffentlichen.py` ergänzt aus Serverdaten Wetter, Regenradar mit Vorhersage für den ganzen Tag, Mülltonnen, Gericht des Tages, fällige Haushaltsaufgaben, Supermarkt-Angebote und Technik. Es entfernt Leermeldungen und Routinenlisten, klappt „Kurz gemeldet“, „Technik“ und „Quellen“ ein, prüft die Vollständigkeit (Code 2 = nicht veröffentlicht, mit Liste der Lücken) und veröffentlicht einmal pro Tag (Merker `~/.hermes/data/cockpit-briefing/veroeffentlicht.json`, eine zweite Ausgabe nur mit `--erneut`). Der Auftrag der Routine ist neu geschrieben, die früheren Zusätze sind eingearbeitet. **Zum Testen immer `--probe ORDNER`**, sonst gehen Seite und Push wirklich raus.

**Datenquellen:** `cockpit-briefing-export.service` (Timer 04:50 und 05:10) schreibt zusätzlich Wetter, Müll, Gericht und Haushalt in `status.json`. Die Speicherwarnung zur Sicherung erscheint nur noch, wenn sie neu ist, sich um mindestens 2 Punkte verschlechtert oder unter 5 % fällt (`gemeldet.json`). Neu im selben Dienst: ein Angebots-Skript (Name steht in der Unit) holt den Wochenprospekt direkt aus der öffentlichen Prospektanzeige des Marktes und legt je Prospekt eine Seite mit allen Angeboten an, ohne Push. Fällt die Quelle aus, läuft das Briefing ohne Angebote weiter. Das bisherige Angebots-Skript bekam leere Listen, weil in der Abfrage `publisherId` fehlte; behoben. Die Daten nennen nicht, wenn ein Angebot nur regional gilt; betroffene Werbeseiten sind mit „evtl. nur regional“ gekennzeichnet.

**Routinen:** Der Kalender-Bot beendet seinen Morgenüberblick mit einer Zeile „Morgen: …“, die im Briefing auftauchen muss. Die eigene Angebots-Nachricht am Montag um 07:00 ist pausiert (nicht gelöscht), weil die Angebote jetzt im Briefing stehen.

**`bin/publish-page`:** Einträge können `rows` enthalten (`[{"label", "detail", "value"}]`, höchstens 40), das ergibt eine Preisliste mit dem Wert rechts. Rubriken zählen diese Zeilen einzeln. Abstände unter der Regenvorhersage korrigiert. Auf dem Server nur die geänderten Zeilen nachgezogen.

**Geprüft:** 26 Tests auf dem Server (`~/.hermes/scripts/tests/test_briefing_*.py`), Probelauf beider Bots mit den neuen Aufträgen, Montagsausgabe mit echten Angeboten in vier Breiten, Doppel-Sperre und Ablehnung bei Lücken über den echten Weg mit abgeschotteten Ordnern. **Noch offen:** der erste echte Lauf am 28.12. um 05:15. Alter Stand: `~/backups/morgenbriefing-20261227/`.

## Nachtrag v4.78.6 (Claude, 26.12.2026)

Die zwei offenen Punkte aus v4.78.5 sind erledigt:

- **Ersatzmodelle** (`ModelPickerSheet.tsx`, `withAnthropicFallback` in `src/lib/usageLimits.ts`): „Für alle Bots aktivieren“ liest zuerst die Liste jedes Bots und hängt Anthropic hinten an. Wer schon ein Anthropic-Modell hat, bleibt unverändert. Kann die Liste eines Bots nicht gelesen werden, wird dort nichts gespeichert und der Bot genannt. Auch der einzelne Schalter geht jetzt vom gespeicherten Stand aus.
- **Zusatzangaben bleiben** (`server/proxy.ts`, `withSavedFallbackSettings`): Felder wie `base_url` oder `key_env` gehen beim Speichern nicht mehr verloren. Sie werden nur auf dem Server ergänzt und nie an die App geschickt. Eine Liste darf jetzt 20 statt 5 Einträge haben.
- **Gleichzeitig speichern** (`src/lib/sharedPrefs.ts`, `server/preferences.ts`): Die App schickt mit, auf welchem Stand (`basedOn` = `updatedAt`) eine Liste beruht. Hat inzwischen ein anderes Gerät gespeichert, antwortet der Server mit 409 `preferences_changed`; die App lädt neu und wiederholt die Änderung, höchstens sechsmal. Das gilt für Schnell-Aktionen, Freigabe-Regeln, ausgeblendete Bots und Chat-Hintergründe. Neue gemeinsame Listen bitte ebenfalls über `sharedPrefs.ts` ändern. Eine noch offene alte App-Version schickt `basedOn` nicht und speichert wie bisher.

Geprüft: 768 Tests, Typecheck und Build grün. In einer lokalen Testkopie mit erfundenen Daten haben zwei Browser im selben Moment gespeichert, beide Einträge waren danach da. Offener Vorschlag: keine Content-Security-Policy.

## Nachtrag v4.78.5 (Claude, 26.12.2026)

**Komplette Durchsicht** von Server, App und Hilfsprogrammen. Keine Sicherheitslücke gefunden, `npm audit` ohne Fund. Behoben:

- **Medien eines Bots** (`server/media.ts`): Interne Ordner unter `cache/` (`pruned`, `uv`, `spillover`, `web` …) und Textdateien außerhalb von `documents`, `generated`, `images`, `scratch` erscheinen nicht mehr. Die Suche brach bisher nach 250 Dateien ab, bevor sortiert wurde; neue Dateien konnten deshalb fehlen. Grenze jetzt 5000.
- **Pakete** (`shared/packages.ts`): eine gemeinsame Regel für „ist angekommen“. „Wird morgen zugestellt“, „nicht zugestellt“ oder „Sendungsdaten empfangen“ zählen nicht mehr als zugestellt, stornierte Bestellungen fallen aus der Übersicht.
- **Tresor** (`removeVaultItemEverywhere`): Löschen fragt einmal nach und entfernt auch die Kopien bei den anderen öffentlichen Bots. Klappt das bei einem Bot nicht, bleibt der Eintrag sichtbar, damit man es erneut versuchen kann. Private Bots bleiben unberührt, Einträge fremder Passwort-Manager haben keinen Löschknopf.
- **Schnell-Aktionen und Freigabe-Regeln** (`src/lib/sharedPrefs.ts`): Jede Änderung geht vom aktuellen Stand auf dem Server aus. Vorher konnte ein Chat mit altem Stand die Einträge anderer Bots überschreiben, und eine im Chat gemerkte Regel fehlte in den offenen Einstellungen. Die Lücke bei zwei Geräten in derselben Sekunde ist seit v4.78.6 geschlossen.
- **Push** (`server/push.ts`): War das Netz kurz weg (DNS, keine Route), folgt ein zweiter Versuch nach 20 Sekunden und ein dritter nach 2 Minuten. Antworten des Push-Dienstes und abgerissene Verbindungen werden nicht wiederholt, sonst käme die Meldung doppelt.
- **Kleineres:** Zeitpläne im Chatfenster „Routinen“ auf Deutsch, Mail-Ansicht zeigt bei schnellem Wechsel nicht mehr den vorigen Bot, sehr lange Gruppenchats laden vollständig, Namensfeld beim zweiten Bot-Import, Vorlesen überspringt Checklisten ganz, `publish-feed` und `find-login` sind nach einer Neuinstallation ausführbar.

Offen gelassen (nur Vorschlag): keine Content-Security-Policy. „Für alle Bots aktivieren“ ist seit v4.78.6 behoben.

## Nachtrag v4.78.4 (Claude, 26.12.2026)

Rest des App-Rundgangs, geprüft an einer lokalen Kopie mit erfundenen Daten (nachgebildetes Hermes-Gateway, vier Größen: iPhone Duo mit 84 px Rand, 390×844, 850×889, 1440×900). Behoben: „Teilen“ im Gruppenchat ist nur noch ein Symbol wie die Knöpfe daneben (`GroupsView.tsx`), „Routinen“ passt in die schmale Seitenleiste (`.tabbar.inline`, bis 1000 px Fensterbreite), kleine Tabellen scrollen auf dem Handy nicht mehr unnötig seitlich (`.md-table td` ohne Mindestbreite). Briefings (`bin/publish-page`): sehr lange Wörter brechen um, und die Reiter schieben nicht mehr die ganze Seite zur Seite; gilt für neu veröffentlichte Seiten. Achtung beim Einspielen: Auf dem Server können in `bin/` eigene Anpassungen stehen (z. B. der Ort fürs Regenradar), dort deshalb nur die geänderten Zeilen nachziehen, nicht die Datei ersetzen.

## Nachtrag v4.78.3 (Claude, 26.12.2026)

**Funde aus dem Alltags-Check:** Hermes schickt zu gespeicherten Messaging-Zugängen eine Vorschau mit den ersten und letzten vier Zeichen, auch beim Passwort. Der BFF entfernt sie jetzt (`server/credentialPreviews.ts`), die E-Mail-Ansicht zeigt nur „gesetzt“ oder „nicht gesetzt“. „Als Nächstes“ auf Heute lässt Routinen aus, die mindestens stündlich laufen (`runsConstantly`); gibt es nur solche, erscheinen sie weiter. Ein ausgeschalteter Mail-Kanal heißt „Chat per Mail aus“ statt „Deaktiviert“, weil Mail-Routinen davon unabhängig laufen. Zeilen in Einstellungen mit zweizeiligem Hinweis haben oben und unten Abstand (`.ui-row`). Zwei Feed-Tests hingen an einem festen Datum und wären ab dem 26.12. gescheitert; `saveFeedStore` nimmt die Uhrzeit jetzt als Parameter.

## Nachtrag v4.78.2 (Claude, 25.12.2026)

**Durchsicht der Karten im Chat:** Vier Fehler behoben. Dieselbe Frage im selben Wortlaut erscheint jetzt auch beim zweiten Mal, alte unbeantwortete Fragen tauchen nicht nach Wochen wieder auf (`isRecentAsk`), die Karte zu `VERIFY_REQUEST` kommt auch beim späteren Öffnen (`findOpenVerify`), und ihre Antwort geht offline in den Ausgang statt verloren.

## Nachtrag v4.78.0 (Claude, 25.12.2026)

**Zuständigkeiten:** Die Anleitung aller Bots hat den Abschnitt „Wer macht was“ (Termine, Einkauf, Mails, Nachrichten, Recherche, IT, Code, Überblick). Wer nicht zuständig ist, gibt einmal weiter und nennt dem Nutzer den Bot. Neue Kalendereinträge auf weitergereichten Auftrag macht der Kalender-Bot sofort, Ändern und Löschen sowie alles aus Mails nur nach 1-Tipp-Freigabe. `find-login` gibt Zugänge aus `~/.hermes/pocket-login-owners.json` nur dem dort genannten Bot. Auf dem Server von Hand angepasst: Terminhinweise aus Mails gehen an den Kalender-Bot statt an den Nachrichten-Bot, dazu die Termin-Skills des Standard- und des Kalender-Bots. **4.78.1:** Private Bots wussten bisher nicht, dass sie privat sind, und hätten Aufgaben weitergegeben. Ihre Anleitung beginnt jetzt mit dieser Regel (`PRIVATE_BOT_RULE`), auch nach dem Umschalten in der App. Die Kürzungsgrenze von Hermes für `SOUL.md` liegt bei den eingesetzten Modellen bei rund 65.000 Zeichen, die Dateien haben höchstens etwa 43.000.

## Nachtrag v4.77.1 (Claude, 25.12.2026)

**Eigener Browser für den Kalender-Bot** (`scripts/browser-add-own.sh`, CDP 9226, Desktop 3021): Portal-Anmeldungen liegen nicht mehr im gemeinsamen Recherche-Browser, und eine Seite, die auf den Nutzer wartet, wird dort nicht von anderen Bots verdrängt. Update, Sicherung, Tab-Aufräumer und Live-Ansicht erkennen eigene Browser von selbst. Das Skript nutzt jetzt die festgelegten Images aus `compose.yaml` und beendet den Browser-Helfer (`browser_harness.daemon`) des Bots, der sonst am alten Browser hängen bleibt. Wichtig: Die Trennung gilt für die Browser, sie ist keine Sandbox. Ältere Sicherungen des Recherche-Browsers können frühere Sitzungen noch enthalten, bis sie nach sieben Läufen verfallen.

## Nachtrag v4.77.0 (Claude, 25.12.2026)

**Browser übernehmen:** Die Karte zu `[BROWSER_HELP: …]` erschien bisher nur, wenn der Chat beim Eintreffen offen war, verschwand beim Öffnen des Browsers und fehlte in Gruppen. `BrowserHelpCard.tsx` wird jetzt aus den gespeicherten Nachrichten gefunden und bleibt bis zur Rückmeldung. Die Anleitung aller Bots hat dafür eine eigene Regel (Tab offen lassen, nie selbst lösen, danach ohne Rückfrage fertig machen). Bekannte Grenze: Der Tab-Aufräumer behält im Recherche-Browser nur den neuesten Tab; öffnet inzwischen ein anderer Bot einen neueren, muss der Bot die Seite neu öffnen.

## Nachtrag Browser-Update (Claude, 25.12.2026, ohne neue App-Version)

Der wöchentliche Timer `hermes-browser-update.timer` war seit dem 11.12. gestoppt, und die Compose-Dateien waren inzwischen auf feste Digests umgestellt, womit das alte `update.sh` ins Leere lief. `deploy/hermes-browser/update.sh` ist neu:
- schreibt den neuen Digest in `compose.yaml` und jede `compose.own-*.yaml`, geht nie auf ein älteres Image zurück
- prüft jeden Browser einzeln, stellt bei Fehlern Datei und Image wieder her, bricht ab und schickt eine Mitteilung
- `backup.sh` sichert jetzt alle Browser-Profile, vorher nur den Einkaufs-Browser

Getestet mit `test-update.sh` (8 Fälle) und einem echten Wegwerf-Browser (Update und erzwungenes Zurücksetzen). Dauerhafte Cookies bleiben erhalten, reine Sitzungs-Cookies gehen beim Neustart verloren: Manche Seiten verlangen danach eine neue Anmeldung. Der Timer ist wieder aktiv (So 04:30).

**Versionsnummer:** Das Image nutzt Chromium aus Debian. Dessen Nummer liegt hinter Google Chrome, die Sicherheitskorrekturen werden zurückportiert. Maßgeblich ist der Debian Security Tracker, nicht die Nummer.

## Nachtrag v4.76.2 (Claude, 25.12.2026)

Vierte feste Schutz-Ausnahme auf Wunsch des Nutzers: Termine bei Dritten (Arzt, Amt, Werkstatt …) bucht, verschiebt oder sagt ein Bot nur nach dem Ja zu genau diesem Termin ab. Suchen bleibt frei, der eigene Kalender auch. Der Standard-Bot (`~/.hermes/SOUL.md`) wurde von Hand nachgezogen.

## Nachtrag v4.76.1 (Claude, 25.12.2026)

Ein Bot meldete eine Browser-Anmeldung als gescheitert, obwohl sie geklappt hatte: `wait_for_load()` kehrte nach unter einer Sekunde zurück, die Seite lud noch. Browser und Schutz der Website waren in Ordnung. Die Anleitung schreibt jetzt vor: nach jedem Absenden bis zu 20 Sekunden prüfen, einen Code sofort abfragen und vor einer Fehlmeldung die Startseite ansehen.

## Nachtrag v4.76.0 (Claude, 25.12.2026)

**Anlass:** Ein Bot sollte Inhalte einer PIN-geschützten Seite ins Briefing übernehmen. Statt den Nutzer nach der PIN zu fragen, fragte er einen anderen Bot, der einen dritten, bis das Hermes-Limit von 4 Nachrichten pro Bot-Kette griff. Ursache war die eigene Anleitung („keine Anmeldungen, keine Zugangsdaten eingeben“, „bei Bedarf Team-Bots fragen“).

**Neu:**
- **Erst suchen, dann fragen:** `bin/find-login` durchsucht die `.env` des Bots und 1Password. Die Anleitung aller Bots schreibt den Ablauf vor: suchen, nutzen, fragen, weitermachen.
- **Eine Karte, ein Feld:** `SecretCard.tsx` ersetzt `ManualSecretCard`. Kein Schlüsselname, keine Auswahl. Mit verbundenem 1Password zusätzlich „Liegt in 1Password“.
- **Einmal für alle:** `shared: true` speichert für alle nicht privaten Bots. Namen, die Hermes selbst auswertet (`custom: false` in `GET /api/env`), werden nie verteilt.
- **Nichts geht verloren:** Vorher erschien die Karte nur, wenn der Chat beim Fragen offen war, und in Gruppen gar nicht. Die Rückmeldung an den Bot läuft jetzt über den normalen Versand und wartet offline im Postausgang.

**Deploy:** `bin/find-login` mitkopieren (ausführbar). Danach für jeden Bot `hermes -p <bot> sessions refresh-prompts`, sonst arbeiten laufende Chats mit der alten Anleitung weiter.

**Live geprüft (25.12.2026):** Seite lädt mit „Gateway aktiv“. Zwei echte Bots suchten einen nicht vorhandenen Zugang, fragten mit passender Beschreibung über `SECRET_REQUEST` und starteten keine Bot-Kette. Die Anleitung des Standard-Bots (`~/.hermes/SOUL.md`) gleicht `guidanceSync` nicht ab; der Abschnitt „Zugänge“ wurde dort von Hand ergänzt und muss bei künftigen Änderungen nachgezogen werden.

**1Password:** `op` ist auf dem Server installiert, der Schlüssel des Nutzers ist gültig und an alle nicht privaten Bots verteilt. `find-login` nimmt nur den Schlüssel aus der eigenen `.env` des Bots; private Bots kommen so nicht an 1Password. Ein neu angelegter Bot bekommt den Schlüssel erst, wenn er noch einmal gespeichert wird.

**1Password live geprüft (25.12.2026):** Ein Bot fand den ersten echten Eintrag, meldete sich damit einmal an der PIN-geschützten Seite an und las sie. Leerzeichen am Anfang oder Ende eines Eintragsnamens stören nicht mehr.

## Nachtrag v4.75.0 (Claude, 24.12.2026)

**Keine Wiederholungen unter neuem Titel** (Wunsch des Nutzers). `publishFeedItem()` lehnt einen Tipp ab, dessen Titel einem Tipp der letzten 7 Tage sehr ähnelt (`isSameTopic()`: mindestens zwei gemeinsame Wörter und 75 % des kürzeren Titels), egal was aus der ersten Karte wurde. Der Bot bekommt `skipped: true` mit Begründung und kann ein anderes Thema wählen. Hinweise, Termine und Mails werden nie gesperrt. **Geprüft:** Tests; an 36 echten Tipps hätte die Regel 6 abgefangen, alle zu Recht. **Grenzen:** Verglichen werden nur Titel, ganz andere Worte für dasselbe Thema rutschen durch; eine Erinnerung am Tag selbst zu einem schon gezeigten Ausflug kommt nicht mehr.

## Nachtrag v4.74.0 (Claude, 24.12.2026)

**Feed-Karten verschwinden nach ihrem Termin** (Wunsch des Nutzers), egal ob Favorit, „Drin gelassen“ oder unentschieden. Die Karten haben kein Datumsfeld; `server/feedExpiry.ts` liest den letzten Tag aus Badge, Titel und Kasten („SO · 27. DEZ“, „2.–10. JAN“, „BIS 4. JAN“, „HEUTE“, „SA + SO“) sowie „bis <Datum>“ im Text. „Ab/seit/startet“ zählt nicht als Ende, ohne Jahr gilt das nächstliegende. Im Zweifel bleibt die Karte. Unentschiedene Hinweise und Mails laufen nie nach Datum ab (Sicherheitswarnungen!), favorisierte bleiben mindestens zwei Tage und bis zu ihrem Datum. „Heute“ ohne Datum gilt nicht für Ideen. Weggewischte Karten bleiben für die Doppelt-Prüfung in der Datei. Der Auftrag zum Füllen bittet die Bots um das Datum im Badge; die Bot-Anleitungen auf dem Server sind unverändert. **Geprüft:** Tests und Erkennung an allen echten Karten.

## Nachtrag v4.73.0 (Claude, 24.12.2026)

**Zeitlich begrenzte Favoriten verschwinden von selbst** (Wunsch des Nutzers: alles nach rechts wischen können, ohne dass alte Paket-Karten liegen bleiben). Hinweise, Termine und Mails (`ALWAYS_WANTED` in `server/feed.ts`) verlassen die Favoriten zwei Tage nach dem Wischen; gezählt wird ab `likedAt`, bei Favoriten aus älteren Versionen ab `createdAt`. `loadFeedStore()` lässt sie weg, beim nächsten Speichern sind sie auch aus der Datei. Sie zählen beim Füllen nicht mehr als Geschmack (`likedTopics()`). Tipps, Ideen, Angebote, Lokales und Wochenende bleiben, bis der Nutzer sie entfernt. Unentschiedene und „Drin gelassene“ Karten laufen wie bisher nach 7 Tagen ab. **Grenze:** Ob ein Paket wirklich angekommen ist, weiß der Feed nicht; es zählt nur die Zeit.

## Nachtrag v4.72.0 (Claude, 22.12.2026)

**Eigener Bildstil** (Wunsch des Nutzers). Beim Stil „Eigener“ (`own`) zählt nur der eingetippte Text: kein vorgegebener Stil, kein gewürfeltes Aussehen, keine Variation. Der Text ist dann Pflicht und darf 500 Zeichen lang sein. Einziger fester Zusatz: Personen in Badekleidung sind klar erwachsen. Gilt für Profilbild, Gruppenbild und Hintergrund. **Geprüft:** Tests, Oberfläche mit Beispieldaten (466×678, 375×812). **Nicht geprüft:** echte Bilder.

## Nachtrag v4.71.0 (Claude, 22.12.2026)

**Aus Instagram & Co. an einen Bot teilen** (Wunsch des Nutzers). Ein iOS-Kurzbefehl im Teilen-Menü schickt Link und optionalen Satz an `POST /api/pocket/share` (`server/share.ts`, gleicher Schlüssel wie der Siri-Kurzbefehl). Der Text landet im normalen Chat des Bots, die Anfrage ist sofort fertig (202, Klartext), die Antwort meldet der vorhandene Push-Watcher. Je Bot eine Warteschlange (höchstens 10). Neuer Versuch nur, wenn Hermes vor dem Senden ablehnt (`hermes-refusal-reason:`), sonst nie, damit nichts doppelt ankommt; Fehler kommen als Push. Private Bots antworten wie unbekannte. Anleitung: `ShareGuide.tsx` unter Konto → „Teilen, Kurzbefehle & Siri“. **Geprüft:** Tests, Oberfläche mit Beispieldaten (466×678, 375×812), Aufruf auf dem Server mit leerem Text (bricht vor dem Senden ab). **Nicht geprüft:** echter Kurzbefehl auf dem iPhone, echte Zustellung an einen Bot. **Grenzen:** Der Bot bekommt nur den Link, nicht das Video; ein Neustart des Dienstes verwirft Wartendes.

## Nachtrag v4.70.3 (Claude, 22.12.2026)

**Frauen auf Profilbildern sind immer schlank, und die Gesichter unterscheiden sich stärker** (Wunsch des Nutzers). `randomLooks()` würfelt zusätzlich Nase, Lippen, Augenbrauen und ein besonderes Merkmal; der Auftrag verlangt ausdrücklich eine klar andere Person. Eingetipptes hat weiter Vorrang. **Geprüft:** Tests. **Nicht geprüft:** echte Bilder.

## Nachtrag v4.70.2 (Claude, 22.12.2026)

**Frauen auf Profilbildern sind immer Mitte 20** (Wunsch des Nutzers), in jedem Stil; bei Männern bleibt das Alter zufällig. Legt der Stil nicht fest, wer zu sehen ist, nennt der Auftrag beide Fälle (`randomLooks()`). Ein eingetipptes Alter hat weiter Vorrang. **Geprüft:** Tests. **Nicht geprüft:** echte Bilder.

## Nachtrag v4.70.1 (Claude, 22.12.2026)

**Profilbilder zeigen jedes Mal eine andere Person.** Der Auftrag an das Bildmodell beschrieb die Person kaum, deshalb kam immer derselbe Durchschnittstyp heraus. `randomLooks()` (`shared/imageStyles.ts`) würfelt jetzt je Vorschlag Haare, Haut, Augen, Gesicht und Alter aus (bei „Männer“ auch den Bart); innerhalb einer Runde wiederholen sich Haarfarbe, Gesicht und Alter nicht. Der eingetippte Text hat Vorrang. Gruppenbilder und Hintergründe sind unverändert.

**Geprüft:** Tests für Würfeln, Vorrang des Textes und drei verschiedene Personen je Auftrag. **Nicht geprüft:** echte Bilder; wie genau sich das Bildmodell an die Vorgaben hält, zeigt erst der Alltag.

## Nachtrag v4.70.0 (Claude, 22.12.2026)

**Mitteilung, sobald die KI-Bilder fertig sind.** Ist das Fenster zu oder das Handy gesperrt, meldet sich der Server per Push. Ein Tipp öffnet genau das Bildfenster mit den Vorschlägen, auch auf einem anderen Gerät.

- **Server** (`server/imageGen.ts`): Der Auftrag trägt `owner` und `name` (bei privaten Bots nicht, sie melden sich nie). Jede Abfrage `GET ?job=` heißt „es schaut jemand zu“. Endet ein Auftrag und holt in den 8 Sekunden nach der letzten Abfrage niemand das Ergebnis ab, geht genau eine Mitteilung raus, auch bei einem Fehlschlag. Weder der eingetippte Wunsch noch die Antwort des Bots stehen darin. `DELETE ?job=` schaltet sie ab; das schickt die App, wenn ein Bild übernommen wird, während andere noch entstehen. Bewusst ohne `bot`-Feld: Es würde den Bot als ungelesen markieren und den Chat öffnen.
- **App:** Eine verborgene App darf deshalb nicht weiterfragen (`askIfVisible` in `src/lib/imageJobs.ts`). `src/lib/appLink.ts` liest alle Links in die App an einer Stelle: Startadresse, gemerktes Ziel des Service Workers und die Nachricht `hp:open-link`. `usePictureWindow(owner)` in `src/lib/resumePoint.ts` öffnet ein Bildfenster von außen; sind gerade die Einstellungen eines anderen Bots offen, wartet es, bis sie geschlossen sind. Das Bildfenster verspricht die Mitteilung nur, wenn dieses Gerät Mitteilungen bekommt.
- **Service Worker** (`public/sw.js`): `hermes-images-…` hält sich an Nachtruhe, Bündelung und „lautlos“.
- **Dabei gefunden und behoben:** Die Mitteilung zum Feed (`/?tab=feed`) führte nur zur Startseite, die zu fehlgeschlagenen Routinen (`/?tab=routines`) in den Chat des Bots. Beide öffnen jetzt ihre Seite.

**Geprüft:** neue Tests für gesperrt, zugeschaut, kurz vor Schluss gesperrt, früh übernommen, Fehlschlag, privater Bot, Push aus, anderes Gerät, Nachtruhe und jedes Tippziel mit laufender und beendeter App; der Versandweg bis kurz vor den Push-Dienst; im Browser mit Beispieldaten (466 × 678, 375 × 812 und breit) Bot, Gruppe, Hintergrund, Feed und Routinen, auch über andere offene Fenster hinweg. **Nicht geprüft:** eine echte Mitteilung auf dem echten Handy (zum Testen wird keine versendet). Startet der Dienst neu, während Bilder entstehen, gehen sie weiterhin verloren, und es kommt keine Mitteilung.

## Nachtrag v4.69.0 (Claude, 22.12.2026)

**Handy sperren kostet keinen Fortschritt mehr.** Beim Sperren trennt iOS jede Verbindung, bei Speichermangel startet die App neu. Bisher beendete die erste fehlgeschlagene Abfrage die Bild-Anzeige, und die Auftragsnummer war weg, obwohl der Server weitermalte.

- **KI-Bilder** (`src/lib/imageJobs.ts`, `ImageGenSheet.tsx`, `server/imageGen.ts`): Der letzte Auftrag wird je Besitzer (`avatar:<bot>`, `group:<raum>`, `background`) 24 Stunden im Browser gemerkt. Fehlgeschlagene Abfragen bedeuten nur „noch einmal fragen“; beim Entsperren wird sofort gefragt. Die App vergibt die Nummer selbst, eine Wiederholung startet deshalb keinen zweiten Auftrag. Fertige Bilder liefert der Server auch nach einem Neustart (von der Platte). Laufende Bilder gehen bei einem Neustart des Dienstes weiterhin verloren.
- **Wiederöffnen** (`src/lib/resumePoint.ts`): Wird die App verborgen, während ein Bot arbeitet, eine Nachricht wartet oder Bilder entstehen, merkt sie sich die Stelle (bewusst per `useLayoutEffect`, also im selben Moment wie die Anzeige; mit `useEffect` ging ein sofort danach gesperrtes Handy leer aus). Der nächste Start innerhalb von 60 Minuten macht dort weiter; eine angetippte Mitteilung geht vor. Private Bots werden nie vermerkt, ihr Bildtext wird nicht gespeichert.
- **Chat mitten in einer Antwort** (`liveTurn.ts`: `partialAnswer`, `answerSoFar`): Text, Werkzeug und Schritt kommen aus `session.events.since`. `inflight` aus `session.resume` enthält den Text des ganzen Zugs in einem Stück und dient nur noch als Ersatz; vorher klebten Zwischensätze aneinander.
- **Neuer Chat mit Übergabe** wartet nach langem Sperren noch 20 Sekunden auf die Zusammenfassung.

**Anzeige (zugeklapptes iPhone Duo):** Seit v4.68.0 lag die Leiste über dem Nachrichtenmenü; ein Tipp darauf verließ den Chat. Das Menü hängt jetzt am `body` (Portal) und passt mit „Mehr Emojis“ auch auf niedrige Bildschirme. Zentrale, Briefing-Ansicht (Knöpfe unter der Uhr) und Live-Browser lassen den Streifen rechts frei. In Gruppen steht „Name sucht im Web…“ statt „profil: web_search…“.

**Geprüft:** neue Tests für Sperren, Neustart, verlorene und wiederholte Anfragen, private Bots, Gruppen, Hintergründe und Server; im Browser mit Beispieldaten (466 × 678 und 375 × 812) Bot-, Gruppen- und Hintergrundbild, Bot-Chat und Gruppe mit gekappter Verbindung und Neuladen. **Nicht geprüft:** echtes Gerät, echter Bild-Auftrag.

## Nachtrag v4.68.0 (Claude, 22.12.2026)

**Leiste auch im Chat (zugeklapptes iPhone Duo):** Die Hauptleiste liegt jetzt in `src/components/MainTabbar.tsx` statt in `App.tsx` und wird auch neben einem offenen Chat gerendert (Klasse `in-chat`). Sichtbar ist sie dort nur bei `side-rail` und geschlossener Tastatur, sonst blendet `app.css` sie aus. Ein Tipp schließt zuerst den Chat (`onLeaveChat`: `handleSelectBot(null)` und `handleSelectRoom(null)`), damit Verlaufseintrag und Push-Ziel wie beim Zurück-Pfeil aufgeräumt werden. Entwürfe bleiben erhalten. Damit ist der rechte Streifen auf Hauptseiten, in Fenstern und im Chat genutzt.

**Geprüft:** neuer Test `MainTabbar.test.tsx`; im Browser mit Beispieldaten Bot-Chat und Gruppenchat (466 × 678), Wechsel auf andere Seiten, Zurück-Taste, Entwurf, Fenster über der Leiste, Gegenprobe 375 × 812 und 1280 × 800. **Nicht geprüft:** echtes Gerät.

## Nachtrag v4.67.0 (Claude, 22.12.2026)

**Leiste unter der Uhr (zugeklapptes iPhone Duo, Hochformat):** Heute, Bots, Feed, Gruppen und Routinen stehen bei `side-rail` senkrecht im rechten Streifen, ab 168 px von oben (`RAIL_CLOCK_BOTTOM_PX` plus etwas Abstand), statt unten zu schweben. Die Seiten bekommen dafür den Platz unten. Nur CSS am Ende von `app.css`; andere Bildschirme sind unverändert.

**Noch nicht umgestellt:** Der Chat zeigt keine Leiste und lässt den Streifen rechts weiter frei.

**Geprüft:** alle fünf Hauptseiten mit nachgebildeten Maßen (466 × 678 und 466 × 540), Leiste bei Tastatur ausgeblendet, Gegenprobe 375 × 812. **Nicht geprüft:** echtes Gerät.

## Nachtrag v4.66.1 (Claude, 22.12.2026)

**Fenster auf dem zugeklappten iPhone Duo:** Das Gerät meldet rechts 84 pt über die ganze Höhe als belegt (466 × 678 pt), tatsächlich sitzen dort nur Kamera, Uhr und Akku bis etwa 156 pt von oben. `src/lib/sideRail.ts` setzt die Klasse `side-rail`, wenn nur eine Seite reserviert ist (im Querformat normaler iPhones sind es beide). Im Hochformat nutzen Fenster dann die volle Breite; Griff und Titelzeile bleiben beim Scrollen stehen und enden unterhalb der Uhr, damit nichts darunter durchläuft. Nur wenn ein Fenster bis zur Uhr reicht (`beside-clock`, gemessen in `Sheet.tsx`), hält die Titelzeile Abstand. Andere Handys und Querformat sind unverändert.

**Noch nicht umgestellt:** Startseiten, Chat, Eingabezeile und untere Leiste halten den Streifen weiter frei.

**Geprüft:** Tests und Ansicht mit nachgebildeten Maßen (Fenster lang, kurz, mit Tastatur; Gegenprobe ohne Streifen und mit beiden Seiten). **Nicht geprüft:** echtes Gerät.

## Nachtrag v4.66.0 (Claude, 22.12.2026)

**Bilder erzeugen (Profil, Gruppe, Hintergrund):** Statt starrer Felder gibt es einen Fortschrittsbalken und waberndes Licht in der Akzentfarbe. Der Server meldet jedes Bild, sobald es fertig ist (`images` wächst, solange der Auftrag läuft); es erscheint an seinem festen Platz und lässt sich sofort übernehmen. Hermes meldet keinen Fortschritt innerhalb eines Bildes, deshalb bewegt sich der Balken nach Zeit (typisch 40 s, an einem echten Lauf gemessen) und macht mit jedem fertigen Bild einen echten Schritt (`imageProgress` in `src/lib/imageGen.ts`). Bei „Bewegung reduzieren“ steht das Wabern still.

**Geprüft:** Tests und Ansicht mit Beispieldaten in Handybreite. **Nicht geprüft:** echter Bildauftrag mit der neuen Version, echtes Telefon.

## Nachtrag v4.65.3 (Claude, 22.12.2026)

**Nachbesserung zu 4.65.2 (Chat):** Lädt der gespeicherte Verlauf nicht, während der Bot gerade schreibt, zeigt der Chat jetzt trotzdem den bisher geschriebenen Text. Der normale Abgleich holt den Verlauf auch während der Antwort nach (`historyFailedRef` in `syncLatestMessages`); vorher pausierte er nach den ersten Sekunden bis zum Ende der Antwort. Ein Test deckt beides ab.

## Nachtrag v4.65.2 (Claude, 22.12.2026)

**Zurück im Feed:** Aus Favoriten, „Drin gelassen“ oder einer Kategorie führt ein Pfeil oben links zurück zu allen Karten, ebenso ein weiterer Tipp auf den Feed-Reiter (`homeSignal` von `App.tsx` an `FeedView`).

**Fehlerdurchsicht 4.61.0–4.65.0, neun Punkte behoben, jeder mit Test:**
- Chat: Lädt der gespeicherte Verlauf nicht, obwohl die Live-Verbindung steht, fragt die App nicht mehr pausenlos nach. Der Chat gilt als geöffnet, ein Hinweis erscheint, und der normale Abgleich holt den Verlauf nach (`historyFailedRef`). Lehnt Hermes das Öffnen ab, wartet die App 5 s (`ATTACH_RETRY_MS`).
- Chat: Nachgelieferte Antwortteile bekommen eindeutige Schlüssel (`freshKey` in `liveTurn.ts`) und erscheinen nicht mehr doppelt.
- Feed-Server: 60 offene Karten zusätzlich zu den Favoriten; viele Favoriten verdrängen keine neuen Karten mehr.
- Feed: Bewertungen werden je Karte gespeichert (`keepalive`, höchstens 15 s), auch beim sofortigen Verlassen. Ein fehlgeschlagenes Laden zeigt „Feed nicht geladen“ mit „Erneut laden“. Die Karte klebt nicht mehr an der Maus.
- Gruppen: Kein „Löschen“ an Nachrichten, die schon unterwegs sind.
- Routinen: Der Filter bleibt sichtbar, solange er aktiv ist.

**Geprüft:** Tests, Typprüfung und Ansicht mit Beispieldaten (Handy- und PC-Breite). **Nicht geprüft:** echtes Telefon.

## Nachtrag v4.65.1 (Claude, 22.12.2026)

Kompaktmodus repariert (nur CSS, `today.css`): Der alte Abstand an `.msg-row` kam zum Zeilenabstand dazu, der Chat wurde dadurch lockerer statt enger. Jetzt 4 px zwischen Nachrichten (vorher 14 px am Handy, normal 8 px) und etwas flachere Blasen. Die Bot-Liste reagiert erstmals auf den Schalter (53 statt 75 px je Zeile, Tippfläche weiter 44 px), „Heute“ auch am großen PC. Mit Beispieldaten bei 375 und 1280 px gemessen; ohne Kompaktmodus sind alle Werte gleich geblieben.

## Nachtrag v4.65.0 (Claude, 22.12.2026)

Der Feed ist jetzt ein Kartenstapel zum Wischen, wie bei Tinder: rechts = finde ich gut (Favorit), links = nicht mehr, Mitte = drin lassen. Am PC per Klick auf die drei Knöpfe oder durch Ziehen mit der Maus.

- **Ein Aufruf je Urteil:** PATCH `{id, verdict}` (like, less, keep, none, remove) setzt den ganzen Zustand der Karte. „Rückgängig“ ist derselbe Aufruf mit dem alten Zustand. Die alten Felder liked/dismissed und DELETE bleiben für noch offene ältere App-Stände.
- **Lernen:** „Nicht mehr“ speichert `Weniger: <Kartentitel>` in den Wünschen, die die Feed-Routine schon liest. Fast gleiche Titel nimmt der Server nicht mehr an und antwortet dem Bot mit `skipped`. Favoriten stehen im Auftrag von „Neu füllen“ als gutes Beispiel.
- **Ausnahme:** Termine, Mails und Hinweise werden links nur als erledigt abgelegt und kommen immer durch.
- **Bewusst so:** Neue Karten tauschen die vordere Karte nicht aus. Schlägt das Speichern fehl, kommt die Karte zurück. Wünsche und abgelehnte Themen haben getrennte Obergrenzen von je 20.
- **Geprüft:** Tests für Oberfläche und Schnittstelle, dazu Browser mit Beispieldaten bei 320, 375 und 1280 px. Nicht geprüft: echtes Handy, echter Füll-Lauf mit abgelehnten Themen.

## Nachtrag v4.64.0 (Claude, 22.12.2026)

„Gemerkt“ ist auf Wunsch des Nutzers entfernt: `BookmarksSheet`, `server/bookmarks.ts` samt Route `/api/pocket/bookmarks`, „Merken“ im Nachrichten-Menü, Lesezeichen-Treffer in der Suche und der Eintrag in der Heute-Suche. Vorher auf dem Server geprüft: Es gab keine gespeicherten Einträge, also auch kein Datenverlust. Ersatz ist „Anpinnen“ im Chat. Die Zentrale ist jetzt eine kurze Liste aus `UiRow` (Briefings, Aufgaben, Pakete, Ordner, Connectoren) statt eines Kachelrasters.

Entschieden: Bildgenerator und abhakbare Listen bleiben, weil sie keinen festen Platz belegen. Der offene Punkt aus v4.63.0 ist damit erledigt.

Geprüft mit Beispieldaten bei 375 px: alle fünf Einträge der Zentrale öffnen das richtige Ziel, Nachrichten-Menü ohne „Merken“, Anpinnen funktioniert.

## Nachtrag v4.63.0 (Claude, 22.12.2026)

Oberfläche entschlackt, ohne dass eine Funktion wegfällt. Konto-Blatt: aus neun aufklappbaren Abschnitten plus Hintergrund-Zeile wurden sechs in den Gruppen Allgemein, Bots, Zugänge, App. `TodayOptions` ist aufgeteilt in `ViewOptions` (Ansicht inkl. Chat-Hintergrund) und `ModelOptions` (Modelle & Gedächtnis inkl. automatischer Zuweisung). „Chats erneuern“ vereint Auto-Übergabe und „Neuer Chat für alle Bots“, „Töne & Mitteilungen“ die beiden alten Abschnitte. Feed: eine Zeile Kategorien, Wünsche/Neu füllen/Neu laden hinter dem Regler-Knopf. Routinen: Liste zuerst, Modell-Marke nur bei Abweichung vom Bot-Modell, Empfehlungen als eine Zeile darunter; der Pausen-Hinweis steht jetzt im Blatt „Neue Routine“. Direktchat: `ChatLiveStatusBar` ist die einzige Aktivitätsanzeige und ersetzt beim Antworten die Zeile mit Modell und Schnell-Aktionen (gleiche Höhe, nichts springt); ihr Stopp-Knopf erscheint nur, wenn schon Text im Feld steht. Ohne Schnell-Aktionen liegt „Schnell-Aktion anlegen“ im Plus-Menü.

Geprüft mit Beispieldaten bei 320, 375 und 1280 px, nicht mit echten Bots und nicht auf einem Telefon.

Offen, Entscheidung beim Nutzer: „Gemerkt“ und die abhakbaren Listen wurden auf dem Server noch nie benutzt, der Bildgenerator zuletzt am 29.11.2026. Vor dem Entfernen fragen.

## Nachtrag v4.62.0 (Claude, 22.12.2026)

**Chat wie ein Messenger (Senden, Mitlesen, Verbindung).** Grundlage war das Verhalten im Hermes-Quellcode: `prompt.submit` und `groups.send` sind über `submission_id`/`event_id` wiederholbar, `session.attach` gibt es nicht, und `execution_generation`/`admission_id` stehen neben dem Payload.

- **Neu `src/lib/liveTurn.ts`:** alles, was nur das Gerät weiß (gerade gesendet, laufende Antwort, Text vor einem Werkzeug), und wie es mit dem gespeicherten Verlauf zusammengeführt wird (`mergeLiveTail`). Zuordnung über `display_metadata.submission_id`, nicht über Textvergleich. Ersetzt `keepStreamingAnswer`.
- **Mehrere Nachrichten hintereinander:** Antworten stehen unter ihrer eigenen Frage, nichts erscheint doppelt. Wartende Nachrichten zeigen „Kommt als Nächstes dran“.
- **Offline senden:** Text geht immer (auch am iPhone), wartet als blasse Blase und wird von selbst gesendet. „Versand nicht bestätigt“ gibt es nicht mehr: Es wird mit derselben Nummer wiederholt, höchstens 8 Versuche. Gilt auch für Gruppen (`useOutbox` mit `group:<id>`).
- **Nach Verbindungsabbruch oder App-Wechsel:** `hermesWs.catchUp` holt über `session.events.since` genau die verpassten Ereignisse, danach `session.resume`. Ereignisse werden je Sitzung über `seq`/`replay_epoch` nur einmal angewendet. Fehlt etwas, wird neu geladen.
- **Chat mitten in einer Antwort öffnen:** Der bisherige Text wird aus den letzten Ereignissen wiederhergestellt (`partialAnswer`).
- **Stopp-Knopf:** nutzt die Nummer der laufenden Antwort; bei `stale_generation` wird sie einmal nachgefragt.
- **„schreibt…“ bleibt nicht mehr hängen:** nach 30 s Stille fragt die vorhandene Abfrageschleife einmal bei Hermes nach (keine neue Schleife).
- **`server/wsBridge.ts`:** Ping alle 20 s. Eine tote Handy-Verbindung wird erkannt, die Hermes-Verbindung gehalten und Unbestätigtes erneut geschickt. Puffer 8 MB statt 500 Ereignisse, darüber `session.replay_gap`.
- **Tempo:** Der Eingabetext liegt außerhalb des Chat-Zustands (`composerText.ts`, `ComposerTextarea.tsx`), ein Tastendruck zeichnet nur noch das Feld neu. Der Verlauf erscheint, sobald er da ist, statt auf `session.resume` zu warten.
- **Tests:** neu `liveTurn.test.ts`, `DirectChatView.sending.test.tsx`, `composerText.test.tsx`, dazu Verbindung und Bridge. Server-Tests laufen jetzt ohne Browser-Umgebung. Zusätzlich im Browser mit Beispieldaten geprüft: Abbruch, offline, verlorene Bestätigung, Stopp, Gruppen. Mit echten Bots wurde nichts gesendet.

**Offen:** Funktionen und Oberfläche durchgehen und entschlacken; ganze Funktionen nur nach Rückfrage entfernen.

## Nachtrag v4.61.0 (Claude, 22.12.2026)

Bugfix-Runde 3, damit ist docs/HANDOFF-4.60.2-bugfixes.md vollständig abgearbeitet. Bewusste Abweichungen von der Liste: Gruppen-Vorschauen lesen je Raum die neuesten 30 Nachrichten statt nur zu filtern, damit ein lebhafter Raum einen ruhigen nicht verdrängt; useHandoffs unterscheidet zwei gleiche Fragen über ihre Anzahl statt über die ID, weil sich die ID beim Speichern ändert; beim Drehen mit offener Tastatur kommt die volle Höhe aus den Bildschirmmaßen. Neue Tests: Doppeltippen, Diktat, Weiterleitungen, fehlerhafte Anfragen, verschachtelte browser-Blöcke. Offen: auf einem echten iPhone prüfen (Drehen mit Tastatur, Audio bei Stummschaltung, 2FA nach App-Wechsel).

## Nachtrag v4.60.3 (Claude, 22.12.2026)

Bugfix-Runde 2 (privater Bereich). Eine zentrale Sperre in src/App.tsx (lockedBotName) gilt für jeden Weg in einen privaten Chat: Link, Push, Lesezeichen, Suche, Aufgabe. Solange die Servereinstellungen fehlen (prefsReady), bleibt der Bereich zu; bei einem Fehler wird alle 5 Sekunden neu geladen. PIN setzen oder entfernen gilt erst, wenn der Server es gespeichert hat. Bei updatedAt > 0 gewinnt immer der Server, auch bei Gelöschtem. „Sichtbar“ braucht eine Live-Verbindung, weil sonst die Markierung in profile.yaml stehen bliebe. Bewusste Abweichung: Freigaben ausgeblendeter (nicht privater) Bots werden außerhalb von Heute weiter angezeigt, sonst bliebe der Bot unbemerkt stehen. Mit erfundenen Beispieldaten im Browser geprüft: Direktlink fragt nach der PIN, Entsperren öffnet den Chat, Schließen ohne PIN zeigt nur die Liste, „Neuer privater Bot“ öffnet auch von einem anderen Tab. Ortsangaben und ein Name in Beispielen wurden neutralisiert. Offen: Runde 3.

## Nachtrag v4.60.2 (Claude, 22.12.2026)

Bugfix-Runde 1 aus docs/HANDOFF-4.60.2-bugfixes.md: Chat, Anhänge, Reconnect und Server-Stabilität. Von Antigravity begonnen, danach geprüft und korrigiert. Im übernommenen Stand geändert: Beim Aufwachen wird eine laufende Antwort behalten, aber nie doppelt gezeigt (keepStreamingAnswer); nach einem Reconnect bleiben nur Abfragen stehen, die über die aktuelle Verbindung noch beantwortet werden können (liveRequestIdsRef); wird ein Bot privat, meldet das Board die betroffenen Aufgaben-IDs, und alle anderen lokalen Änderungen bleiben erhalten; alte Pins werden auf den neuen Schlüssel umgestellt. Fester Serverpfad und Ortsangaben sind aus dem Feed-Auftrag entfernt (sie stehen aber noch in der Git-Historie). Offen: Runde 2 und 3 derselben Datei.

## Nachtrag v4.59.2 (Claude, 22.12.2026)

**Morgenbriefing:** Hermes reicht das Ergebnis einer Routine als eigene Nachricht (`[Cronjob "…" output — …]`) an den Bot weiter. Enthielt sie eine Seite, stand der ganze Rohtext bis zur Antwort des Bots (2 bis 16 Sekunden) im Chat. Jetzt bleibt er verborgen (`src/lib/routineHandover.ts`) und erscheint nur, wenn die Seite sonst verloren ginge, der Bot einen Fehler meldet oder nach 5 Minuten keine Antwort da ist. Halbfertige Karten-Kürzel bleiben beim Mitlesen ebenfalls weg, und die Vorschau in der Botliste überspringt Rohtexte.

**Feed und Push geprüft (nur gelesen, kein Test-Push):** Die Feed-Routine lief zuletzt planmäßig um 07:30 und 16:30 Uhr. Alle protokollierten Pushes seit 18.12. wurden von den Push-Diensten angenommen. Manche Bots senden selbst über `bin/send-push`; der Watcher schickt dann absichtlich keinen zweiten. Das Server-Protokoll nennt jetzt auch diese Pushes und die Fälle, in denen wegen offener App keiner gesendet wurde.

## Nachtrag v4.59.1 (Claude, 21.12.2026)

server/routeAuth.test.ts liest alle /api/pocket/*-Routen aus dem Server-Quelltext und ruft sie ohne Anmeldung, mit abgelaufener Anmeldung und mit erfundenen Schlüsseln auf (erwartet 401/405). Dazu kommen Änderungen von fremden Webseiten, der Live-Browser und die WebSocket-Verbindung. Neue Routen sind automatisch dabei; bewusst öffentliche gehören in PUBLIC_ROUTES. Ergebnis: keine Route ohne Anmeldung erreichbar. Dabei behoben: Eine gehaltene WebSocket-Verbindung gibt es nur zurück, solange die Anmeldung noch gilt (lehnt das Gateway ab, wird sie geschlossen; bei Störung bleibt sie erhalten). group-previews nimmt nur noch GET an. Damit erledigt: der offene Punkt „Test für jede Route ohne Anmeldung“ aus v4.59.0. Weiter offen: Messung auf einem echten Handy; Review von Push, Sprachausgabe, Bildgenerierung und dem Rest der WebSocket-Verbindung.

## Nachtrag v4.59.0 (Claude, 21.12.2026)

Suche auf Heute: findet Aktionen auch über andere Wörter (src/lib/todaySearch.ts), z. B. „kosten“ → Verbrauch, dazu neu KI-Anbieter, Tresor und Chat-Hintergründe. Wer „browser“ tippt, bekommt „Browser · Bot“ für jeden Bot mit Live-Browser; das öffnet den Chat mit dem Browser darüber. Neu dafür: GET /api/pocket/browser-desktop?bots=a,b (nur angemeldet, Regeln für private Bots unverändert), gefragt wird nur bei einem Browser-Wort. Geprüft: Die Abfrage neuer Nachrichten läuft bereits gesammelt für alle Bots, dort ist kein Umbau nötig. Offen: Messung auf einem echten Handy; automatischer Test, der jede Route ohne Anmeldung aufruft; Review von Push, Sprachausgabe, Bildgenerierung und WebSocket.

## Nachtrag v4.58.7 (Claude, 21.12.2026)

Desktop: Bots und Gruppen zeigen schon Liste und Chat nebeneinander, Heute hat zwei Spalten, der Feed ist ein Kachelraster. Nur Routinen zog sich über die volle Breite. Jetzt steht die Seite mittig (720–880 px), die Kopfzeile bündig darüber, wie bei Heute. Handy unverändert. Stand nach dieser Prüfrunde (Sicherheit, Performance, Umbau, Desktop): keine offenen Punkte. Möglicher nächster Schritt, wenn gewünscht: weitere Teile aus DirectChatView lösen (Nachrichten-Menü, Verlaufsliste).

## Nachtrag v4.58.6 (Claude, 21.12.2026)

Umbau: DirectChatView von 5179 auf 5051 Zeilen. Schnell-Aktionen, Chat-Verlauf und Weiterleiten sind eigene Komponenten (QuickPromptEditorSheet, ChatSessionsSheet, ForwardToBotSheet), mit Tests. Das Verhalten ist unverändert, im Browser geprüft. Das Chat-Menü bleibt drin, weil es an zu vielen Stellen des Chats hängt (nutzt bereits ChatActions).

## Nachtrag v4.58.5 (Claude, 21.12.2026)

Performance gemessen (Produktions-Build, Beispieldaten): Start ca. 198 KB komprimiert, erste Anzeige lokal ca. 0,12 s, keine blockierenden Aufgaben beim Tabwechsel oder Chat-Öffnen, Anmeldeprüfung am Server ca. 2 ms. Auffällig war nur das Abfragen im Leerlauf. Die Liste „Als Nächstes“ auf Heute prüft die Bot-Aktivität jetzt alle 10 statt 4 Sekunden (15 → 6 Anfragen pro Minute). Das offene Aufgaben-Blatt bleibt bei 4 Sekunden.

## Nachtrag v4.58.4 (Claude, 21.12.2026)

Sicherheit: Server-Review. In Ordnung: Anmeldung auf jeder Route, Pfadprüfungen, Schutz der Link-Vorschau vor internen Adressen, SQL-Maskierung, Sandbox für Bot-Seiten und geteilte Dateien. Behoben: Die Medienroute hätte Zugangsdateien im Bot-Ordner ausgeliefert, etwa google_token.json, google_client_secret.json oder shared/nous_auth.json, nur für Angemeldete. Jetzt werden Namen mit token/secret/credential/oauth/_auth_ usw. abgelehnt, ebenso der Ordner state-snapshots.

## Nachtrag v4.58.3 (Claude, 21.12.2026)

Tastatur: gemeinsamer Hook useModalDialog – Escape schließt nur den obersten Dialog, Fokus wandert hinein und zurück, Tab bleibt im Dialog. Gilt für alle Blätter (Sheet), Bild-/Profilbild-/Gruppenbild-Ansicht, Medien-Galerie und Seitenansicht. Am Desktop springt ein per Tastatur geöffneter Chat ins Eingabefeld. Geprüft mit Beispieldaten: echtes Foto im Chat (inline + vergrößern), Menü nach langem Drücken in Chat und Gruppe, Hover, Blätter.

## Nachtrag v4.58.2 (Claude, 21.12.2026)

Rest der CSS aufgeräumt, ohne sichtbare Änderung: 31 wirkungslose Angaben entfernt (von einer späteren Regel mit exakt gleichem Selektor überschrieben, Fallbacks für neuere CSS-Funktionen behalten) und die Regeln zweier nicht mehr genutzter Klassen. Danach 0 wirkungslose Angaben, 0 ungenutzte Klassen. Geprüft: alle Elemente (Position, Größe, 40 Eigenschaften) in 9 Ansichten bei 375 und 1440 px, alte und neue CSS direkt hintereinander – identisch.

## Nachtrag v4.58.1 (Claude, 21.12.2026)

CSS aufgeräumt ohne sichtbare Änderung: Die Tab-Leiste war an vier Stellen in zwei Dateien definiert (inkl. zweier gegensätzlicher `!important`); jetzt je eine Regel, kein `!important`. Geprüft mit Vorher/Nachher-Aufnahmen aller Tab-Leisten-Elemente (36 Eigenschaften inkl. Position und Größe) bei 375, 360 und 1440 px auf Heute/Bots/Feed: identisch.

## Nachtrag v4.58.0 (Claude, 21.12.2026)

Lesbarkeit und Desktop-„Heute“: Schriftgröße und Kontrast aller sichtbaren Texte gemessen. Kontrast war fast überall gut; nur pausierte Routinen waren zu blass (jetzt lesbar, weiterhin gedimmt). Tab-Namen und Uhrzeiten im Chat 10,7 → 11,5 px, alle Tab-Namen passen weiter. Desktop „Heute“: neue Karte „Deine Bots“ in der linken Spalte (Chefin, angepinnte, dann weitere öffentliche Bots, max. 8; keine neue Abfrage, keine privaten Bots, auf dem Handy ausgeblendet). Gruppen-Tab: bei ein bis zwei Gruppen ein kurzer Satz, wofür Gruppen gut sind.

## Nachtrag v4.57.1 (Claude, 21.12.2026)

Testausgabe aufgeräumt: keine act()-Warnungen mehr (fünf Tests warten ihre Vorschau-/Push-Abfragen ab), der Push-Test prüft seine Log-Zeile statt sie auszugeben. `.gitattributes`: `* text=auto eol=lf` – überall LF, auch unter Windows (Inhalt unverändert, Index war schon LF). Nach jedem Deploy lädt jetzt ein Chrome ohne Fenster die Live-Seite über einen SSH-Tunnel; Login mit „Gateway aktiv“ muss erscheinen, sonst bricht das Release ab (lokales Release-Skript).

## Nachtrag v4.57.0 (Claude, 21.12.2026)

Backups werden jetzt zurückgelesen (`tar -tzf`): ein kaputtes oder leeres Archiv gilt als fehlgeschlagen statt still als ok. Systemcheck zeigt „lesbar geprüft (N Einträge)“, „Backup jetzt“ meldet „fertig und lesbar geprüft“. Echtes Server-Backup von heute Nacht geprüft: lesbar, 7 Stände. Außerdem nur lesend am echten Gateway geprüft: Die Felder von `bot_delivery.list` (ID-Format, Zustände, `waiting_on`, `unknown_outcome`) passen zu `parseLiveDeliveries`; zum Prüfzeitpunkt keine offene Anfrage. Nichts gesendet.

## Nachtrag v4.56.0 (Claude, 21.12.2026)

GUI kompakter: Modell/Limit und Schnell-Aktionen in einer Zeile über der Eingabe (weicher Rand rechts). Feed: Filter mit weichem Rand, kurzer Platzhalter. Gruppenchat: Aktionen nur als Symbole und nur unter der neuesten Bot-Nachricht (Rest per langem Tippen), Platzhalter ohne Gruppennamen (lange Namen machten die Eingabe dreizeilig), Teilnehmer mit Bot-Namen statt Profil-IDs. Desktop „Heute“: Zähler überdecken die Tab-Beschriftung nicht mehr. Geprüft mit erweiterten Beispieldaten bei 375 px und 1440 px (Feed mit Bild, Gruppe mit Teilnehmern, neue Nachrichten seit dem letzten Öffnen). Ein Scrollsprung im Test kam von einer unrealistischen Nachrichten-ID (6.5) in den Testdaten, nicht von der App.

## Nachtrag v4.55.2 (Claude, 21.12.2026)

Oberflächen-Check bei 375 px mit Beispieldaten (lokaler Ersatzserver, nicht im Repo, kein Zugriff auf echte Daten): Heute, Bots, Feed, Gruppen, Routinen, Direktchat (Markdown, Tabelle, langer Link, lange eigene Nachricht, Anfrage-Karte, Aktionsleiste, Eingabe), Chat-Menü, Zentrale, Pakete, Konto & Verbindung, Bot-Einstellungen, Chat-Platzhalter. Keine Überlappungen oder Überläufe gefunden. Einzige Korrektur: Platzhalter-Titel mittig wie im echten Chat. Hinweis: Eine Anfrage aus einer früheren Runde zeigt bewusst nur „Status offen“, der Live-Status wird nur für die aktuelle Runde abgefragt. Anmeldung bleibt wie sie ist: Hermes hält Geräte 30 Tage ab letzter Nutzung angemeldet (fest im Hermes-Code), vom Nutzer so bestätigt.

## Nachtrag v4.55.1 (Claude, 21.12.2026)

Performance-Runde Teil 2: Abfragen pausieren bei versteckter App (Browser-Status im Chat, Feed-Kuratierung, Aufgaben-Blatt; OAuth-Abfrage und WS-Ping laufen bewusst weiter). Sanftes Scrollen beachtet „Bewegung reduzieren“, „Transparenz reduzieren“ schaltet die Glas-Unschärfe ab. 29 ungenutzte CSS-Regeln entfernt (Skript prüft Kommentare/Klammern). Bewusst nicht gemacht: `content-visibility` für Nachrichten (Scrollsprünge beim Nachladen älterer Nachrichten). Unschärfe sitzt nur auf festen/kurz eingeblendeten Ebenen und bleibt. Offen: Oberflächen-Check aller Ansichten bei 375 px.

## Nachtrag v4.55.0 (Claude, 21.12.2026)

Performance-Runde Teil 1: Streaming gebündelt (`src/lib/streamDeltas.ts`, höchstens alle 32 ms ein Update statt eines pro Textstück; andere Ereignisse übernehmen vorher den Puffer). Text-Auswertungen pro Nachricht zwischengespeichert (`src/lib/memoByText.ts`). Direktchat wird nachgeladen (Vorab-Laden im Leerlauf, Platzhalter `ChatSkeleton`): Haupt-Bundle 137 → 93 KB gzip. Offen aus dieser Runde: Unschärfe-Effekte reduzieren, Abfragen im Hintergrund pausieren, `content-visibility` für lange Chats, Bewegung reduzieren, CSS aufräumen, Oberflächen-Check aller Ansichten bei 375 px.

## Nachtrag v4.54.2 (Claude, 21.12.2026)

Erledigt: `useHandoffs`-Hook ausgelagert (`src/lib/useHandoffs.ts`, DirectChatView −180 Zeilen). Direktchat-Komponententest mit simulierter Verbindung (`src/components/DirectChatView.handoff.test.tsx`, Fake-`hermesWs` + `fetch`-Stub). Gegenprobe: Mit abgeschalteter Live-Erkennung bzw. abgeschaltetem Sitzungsfilter schlagen die Tests fehl. Einzige Verhaltensänderung: Private Chats fragen auch keine Bot-Aktivität mehr ab. Aus der Liste offener Punkte sind damit nur noch übrig: `bot_delivery.list` wurde nie gegen das Live-Gateway aufgerufen (nur nach Quelltext umgesetzt).

## Nachtrag v4.54.1 (Claude, 21.12.2026)

Langsamer Backup-Test geklärt: In der Git-Bash steht Gits GNU-`tar` vor `C:\Windows\System32\tar.exe` im PATH. GNU-`tar` deutete den absoluten Archivpfad `D:\…` als Rechner „D“ (DNS-Versuch ~2,8 s, dann Fehler, dann zweiter Versuch mit `--force-local`). Unter PowerShell (bsdtar) trat das nicht auf, daher wirkte es sporadisch. Behoben durch relativen Archivnamen mit `cwd` = Backup-Ordner. Test: GNU-`tar` 58 s → 2,3 s, bsdtar 0,6 s; unter voller Parallel-Last ~5,7 s, daher eigenes Limit 30 s für diesen Test. Gesamtsuite läuft wieder mit Standard-Zeitlimit grün.

## Nachtrag v4.54.0 (Claude, 21.12.2026)

Live-Status pro Anfrage über Hermes `bot_delivery.list` (Quelle nur gelesen: `gateway/session_teammate_waits.py`, `bots/delivery_status.py`; dieselbe Abfrage nutzt die Hermes-Desktop-App alle 5 s). Aufruf `hermesWs.call("bot_delivery.list", { profile })`, die BFF reicht ihn unverändert durch, Hermes leitet per `profile` an den Bot weiter, ein Bot sieht nur eigene Anfragen. Neues Modul `src/lib/botDeliveries.ts`, Überlagerung `overlayLiveDeliveries` in `handoffStatus.ts`, Zuordnung nur per `delivery_id` aus der Quittung. Ersetzt die Aktivitätsabfrage für Ziele mit ID (weiterhin EINE Schleife); Aktivität bleibt Rückfall ohne ID, bei `unknown method` und nach drei Fehlern in Folge. **Nicht live gegen das echte Gateway aufgerufen** (dafür wäre eine angemeldete Sitzung nötig); bei Problemen greift der Rückfall. Beim nächsten echten Bot-zu-Bot-Auftrag prüfen, ob „In Warteschlange“/„Arbeitet daran“ erscheint. Weiter offen: `useHandoffs`-Hook und Komponententest von `DirectChatView` mit simuliertem WebSocket; `server/appBackup.test.ts` läuft auf dem Windows-Rechner derzeit ~58 s (Ursache ungeklärt, nicht durch diese Arbeit).

## Nachtrag v4.53.2 (Claude, 21.12.2026)

„Keine Rückmeldung“ kommt jetzt aus Hermes' eigener Rückmeldung (Wartezeit abgelaufen: `pending`/`queued`/`claimed` → `HandoffStatus.expired`); die 15-Minuten-Regel greift nur noch ohne Rückmeldung. Chips zeigen nur den Grund, das `aria-label` den vollen Text. Sichtprüfung bei 375 und 1596 px mit synthetischen Daten. Nächster Schritt: v4.54.0 mit Hermes `bot_delivery.list` für Live-Status pro Anfrage (siehe unten, falls schon begonnen).

## Nachtrag v4.53.1 (Claude, 21.12.2026)

**Strukturprüfung echter Daten** (nur lesend auf dem Server, ausschließlich Anzahlen, Feldnamen und Statuswerte, keine Texte, keine Namen): 235 `message_agent`-Aufrufe in allen Bot-Datenbanken, alle mit ID, alle 235 Tool-Zeilen mit passender `tool_call_id`. 16 ältere Tool-Zeilen sind kein JSON (`[message_agent] target=…`, gekürzte Form) und bleiben „Status offen“. Quittungen enthalten zusätzlich `target_state` (idle/working zum Zeitpunkt des Versands, wird nicht angezeigt). Rückmeldungen sind `user`-Zeilen mit `display_kind` `process_complete` oder leer, Text beginnt mit `[IMPORTANT: Background process …]`. Eine Sammelvariante `[IMPORTANT: N background process results arrived …]` wurde bisher nicht als intern erkannt; behoben in `unreadStore.ts`, `server/pushWatcher.ts`, `mediaLifecycle.ts`. Die Sessions-API liefert `tool_call_id` mit; Tool-Inhalte werden nur mit `tool_preview_chars` gekürzt (Pocket setzt das nicht).

**Neu:** Grund für offenen Status aus `target_state` der Rückmeldung (Allowlist), `ambiguous` bleibt offen („Zustellung unklar“), „Keine Rückmeldung“ für offene Anfragen aus früheren Runden älter als 15 Min. (`HANDOFF_STALE_MS`), Cache behält Status-Zeilen nur als IDs (`delivery_ack`, `delivery_outcomes`). Offen bleibt: Komponententest von `DirectChatView` mit simuliertem WebSocket, Auslagerung der Übergabe-Logik in einen Hook.

## Abschluss v4.53.0 (Claude, 21.12.2026) – ZUERST LESEN

**Umgesetzt und released.** Alle Punkte 1–5 unten („Offen“) sind erledigt: `HandoffCard` mit Status je Ziel, Zähler und aufklappbarer Anfrage; `DirectChatView` mit `resolveHandoffStatuses`, Live-Abgleich per Call-ID, Verwerfen bei neuer Runde/Verbindungsverlust/Sitzungswechsel, Aktivität nur an offenen Zielen der aktuellen Runde (separate Pill entfernt, bei Abfragefehler geleert); Cache-/Paging-Vergleich per Signatur (Anker: IDs nur verglichen, wenn beide Seiten sie kennen); Version 4.53.0, README/PROJECT.

**Prüfung:** `npm run typecheck`, `npm test` (436 Tests in 108 Dateien), `npm run build`, `git diff --check` grün. Neue Tests: `handoffStatus.test.ts`, `HandoffCard.test.tsx`, Ergänzungen in `botHandoff.test.ts`, `chatCache.test.ts`, `olderMessages.test.ts`. Sichtprüfung mit synthetischen Daten in einer temporären Vorschauseite (nicht im Repo) bei 375 px und 1596 px: lange Namen werden gekürzt, mehrere Ziele umbrechen, Tab-Reihenfolge und Fokus-Ring ok, „Anfrage anzeigen“ per Enter, private Chips deaktiviert.

**Verbleibende Grenzen:**
- Das Zusammenspiel mit echten Hermes-Zeilen ist nur gegen den gelesenen Hermes-Quellcode geprüft, nicht gegen echte Nachrichten (bewusst keine ausgelöst). Falls die Wake-up-Zeile die JSON-Ausgabe gekürzt oder anders verpackt liefert, bleibt die Karte ehrlich auf „Status offen“.
- Der lokale Chat-Cache speichert keine `tool`-Zeilen; direkt nach dem Öffnen aus dem Cache steht kurz „Status offen“, bis der Verlauf nachgeladen ist.
- Ohne `tool_call_id` (ältere Verläufe) gibt es nur „Status offen“.
- Kein Komponententest von `DirectChatView` mit simuliertem WebSocket (Datei ist sehr groß); die Live-Logik steckt dafür in reinen, getesteten Funktionen in `handoffStatus.ts`.

## Zwischenstand während der Arbeit (historisch)

Teilumsetzung (WIP) auf `feat/team-453`.

**Verifiziertes Hermes-Format** (nur gelesen im Hermes-Quellcode, `bots/dm_delivery.py`, `bots/dm_coordination.py`, `bots/dm_chain.py`, `bots/dm_outcome.py`, `hermes_cli/gateway_agent.py`; keine Nachrichten gelesen oder ausgelöst):
- Sofortiges Tool-Ergebnis von `message_agent` (Zeile `role: tool` mit `tool_call_id`) ist nur eine Quittung: Einzelziel `{"status":"queued","delivery_id":…,"to":…}`, Fehler `{"error":…}`, mehrere Ziele `{"status":…,"fan_out":[{"to":"@ziel","status":"queued","delivery_id":…} | {"to":"@ziel","error":…}]}`.
- Die spätere Rückmeldung kommt als eigene Zeile (Hintergrundprozess-Benachrichtigung) mit JSON `{"outcome":"…","status":"settled|queued|claimed|ambiguous|failed|cancelled","delivery_id":…,"reply"?:…}`, bei mehreren Zielen `{"outcome":…,"replies":[{"to","delivery_id","status","reply"?}],"settled","of"}`.
- Live-WS: `tool.start`/`tool.complete` tragen `tool_call_id` (oder `tool_id`), `name`, `args`; `tool.complete` zusätzlich `result` (String) und `is_error`.

**Erledigt (Code):**
- `shared/types.ts`: `HermesHandoff` (mit optionaler `callId`), `HermesDeliveryOutcome` (nur ID, Status, `replied`), `HermesChatMessage.tool_call_id` und `.delivery_outcomes`.
- `src/lib/botHandoff.ts`: `callId` bleibt erhalten, `parseDeliveryAck`, `extractDeliveryOutcomes` (Antworttext wird nie gespeichert), `cleanId`, `normalizeHandle`; `resolveHandoffTarget` zeigt private Bots als „Privater Bot“ ohne Profil (kein Sprung, keine Aktivität).
- `src/lib/hermesApi.ts` `normalizeMessages`: behält `tool_call_id`, extrahiert `delivery_outcomes`; versteckte Zeilen mit Rückmeldung werden zu leeren `tool`-Zeilen (nie gerendert).
- Neu `src/lib/handoffStatus.ts`: `resolveHandoffStatuses` (Zuordnung Aufruf → Quittung nur per `tool_call_id` in derselben Runde, Quittung → Rückmeldung nur per `delivery_id`; doppelte IDs bleiben „offen“), Live-Helfer `addLiveHandoff`, `applyLiveResult`, `pendingLiveHandoffs` (ohne ID Abgleich nach Zielen+Text nur in der letzten Runde, 1:1), `handoffSignature` für Cache/Paging.

**Offen (nächste Schritte):**
1. `HandoffCard.tsx` auf Status je Ziel umbauen (kompakt: Kopfzeile „Von → Ziele“ + Zähler „1/2 Antworten“, Chips je Ziel mit „Antwort erhalten / Ohne Antwort beendet / Nicht beantwortet / Status offen“, Anfrage-Text in `<details>`; Sprung-Button mit `aria-label`). Aktivität nur als Zusatz an offenen Chips der letzten Runde.
2. `DirectChatView.tsx` (~Z. 1913–1990, 2186–2206, 3485–3500, 3982–4002): `liveHandoffs` auf `LiveHandoff[]` umstellen, `tool_call_id`/`tool_id` aus Payload lesen, bei `tool.complete` für `message_agent` `applyLiveResult`; Live-Liste leeren bei neuer Nutzer-Nachricht und bei `wsState !== "connected"`; `resolveHandoffStatuses(messages)` per `useMemo`; separate Pill „X arbeitet gerade…“ entfernen (doppelte Anzeige); Aktivitätsabfrage nur für offene Ziele der letzten Runde, bei Fehler `setBotActivity({})`.
3. `chatCache.ts` `areMessageListsEquivalent` und `olderMessages.ts` `sameAnchorMessage`: `handoffSignature` statt Anzahl vergleichen.
4. Tests: `botHandoff.test.ts` (erwartet jetzt `callId: "c1"`), neue `handoffStatus.test.ts` (gleichlautende Anfragen an verschiedene Bots, gleiche Anfrage in späterer Runde, vertauschte Reihenfolge, fehlende IDs, doppelte IDs, Fan-out, private/unbekannte Ziele), Cache-/Paging-Tests.
5. Version 4.53.0 (package.json + `scripts/write-version.mjs`), PROJECT.md/README-Eintrag, typecheck/test/build, Sichtprüfung 375 px und 1596 px, dann Release nach den Regeln in PROJECT.md.

---

**Ursprünglicher Stand auf `feat/team-453`** – Die Quellcodeanalyse ist abgeschlossen. Dieser Commit enthielt nur die Übergabe.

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
