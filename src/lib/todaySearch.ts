/** Other words people type for an action on Today; the action's own name always matches. */
const ACTION_WORDS: Record<string, string> = {
  Aufgaben: "todo board planen",
  Briefings: "seiten berichte archiv",
  Verbrauch: "kosten tokens limit",
  Einstellungen: "konto profil backup sicherung benachrichtigungen push töne update version siri kurzbefehle abmelden",
  Pakete: "sendungen lieferung tracking",
  Lesezeichen: "gemerkt merken",
  Dateien: "ordner geteilt uploads",
  Connectoren: "verbindungen mcp plugins",
  Gruppen: "gruppenchat",
  Routinen: "automatisch zeitplan cron",
  Feed: "tipps neuigkeiten",
  "KI-Anbieter": "modelle api key schlüssel chatgpt",
  Tresor: "passwörter zugangsdaten geheimnis",
  "Chat-Hintergründe": "hintergrund design aussehen wallpaper",
};

export function actionMatchText(name: string): string {
  return `${name} ${ACTION_WORDS[name] ?? ""}`.trim();
}

/** Every typed word must occur in the text, in any order ("emma browser" finds "Browser · Emma"). */
export function matchesSearch(text: string, term: string): boolean {
  const hay = text.toLowerCase();
  return term.toLowerCase().split(/\s+/).filter(Boolean).every((word) => hay.includes(word));
}

export const BROWSER_WORDS = "browser live desktop computer webseite";

/** True once a word of the term starts like a browser word (3+ letters): only then the server is asked. */
export function asksForBrowser(term: string): boolean {
  const known = BROWSER_WORDS.split(" ");
  return term.toLowerCase().split(/\s+/).some((word) => word.length >= 3 && known.some((k) => k.startsWith(word)));
}
