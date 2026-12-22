/** Friendly German label for the tool a bot is using right now. */
export function toolActivityLabel(tool: string): string {
  const t = tool.toLowerCase();
  if (t.includes("message_agent") || t === "dm" || t.includes("_dm")) return "fragt Teamkollegen…";
  if (t.includes("search") || t.includes("web") || t.includes("fetch")) return "sucht im Web…";
  if (t.includes("browser") || t.includes("page") || t.includes("navigate")) return "bedient den Browser…";
  if (t.includes("image") || t.includes("codex") || t.includes("draw")) return "erstellt ein Bild…";
  if (t.includes("mail") || t.includes("gmail") || t.includes("imap")) return "prüft E-Mails…";
  if (t.includes("cron")) return "prüft Routinen…";
  if (t.includes("write") || t.includes("patch") || t.includes("edit")) return "bearbeitet eine Datei…";
  if (t.includes("read") || t.includes("view") || t.includes("file")) return "liest Dateien…";
  if (t.includes("terminal") || t.includes("exec") || t.includes("bash")) return "führt einen Befehl aus…";
  return "arbeitet…";
}

/** What a bot in a group is doing right now. */
export function memberActivityLabel(activity: { status: string; tool?: string | null }): string {
  if (activity.status === "queued") return "ist gleich dran…";
  if (activity.status === "stopping") return "hört auf…";
  return activity.tool ? toolActivityLabel(activity.tool) : "schreibt…";
}

export interface AttachmentSuggestion {
  label: string;
  prompt: string;
}

/** One-tap instructions for a photo or file that was added without any text. */
export function attachmentSuggestions(hasImage: boolean): AttachmentSuggestion[] {
  return hasImage
    ? [
        { label: "Was ist das?", prompt: "Was siehst du hier? Erkläre es kurz." },
        { label: "Text abtippen", prompt: "Tippe den Text aus dem Bild ab." },
        { label: "Beleg ablegen", prompt: "Das ist ein Beleg. Lies Händler, Datum und Betrag aus und lege ihn im gemeinsamen Ordner ab." },
        { label: "Als Aufgabe merken", prompt: "Mach daraus eine Aufgabe oder Erinnerung für mich." },
      ]
    : [
        { label: "Zusammenfassen", prompt: "Fasse diese Datei kurz zusammen." },
        { label: "Beleg ablegen", prompt: "Das ist ein Beleg oder eine Rechnung. Lies Händler, Datum und Betrag aus und lege sie im gemeinsamen Ordner ab." },
        { label: "Wichtiges", prompt: "Was ist hier wichtig? Fristen, Beträge, offene Punkte." },
        { label: "Als Aufgabe merken", prompt: "Mach daraus eine Aufgabe oder Erinnerung für mich." },
      ];
}

/** "arbeitet für dich" / "arbeitet für Mia" / "führt eine Routine aus". */
export function workLabel(
  activity: { kind?: "user" | "bot" | "routine"; from?: string; routine?: string } | undefined,
  resolveBot: (handle: string) => string
): string {
  if (!activity) return "";
  if (activity.kind === "bot") return activity.from ? `arbeitet für ${resolveBot(activity.from)}` : "hilft einem Bot";
  if (activity.kind === "routine") return activity.routine ? `Routine: ${activity.routine}` : "führt eine Routine aus";
  return "arbeitet für dich";
}
