import { Check, Copy } from "lucide-react";
import { useState } from "react";

/** How to build the Shortcut that sends a link from any app's share sheet to a bot. */
export function ShareGuide({ token, bots }: { token: string; bots: string[] }) {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = (id: string, text: string) => {
    void navigator.clipboard
      ?.writeText(text)
      .then(() => {
        setCopied(id);
        window.setTimeout(() => setCopied((now) => (now === id ? null : now)), 1800);
      })
      .catch(() => undefined);
  };
  const button = (id: string, label: string, text: string) => (
    <button type="button" className="btn sm" onClick={() => copy(id, text)}>
      {copied === id ? <Check size={13} /> : <Copy size={13} />}
      {copied === id ? "Kopiert" : label}
    </button>
  );

  return (
    <details className="share-guide">
      <summary>Aus Instagram &amp; Co. an einen Bot teilen</summary>
      <ol>
        <li>
          Apple-App <b>Kurzbefehle</b> öffnen, <b>+</b> tippen und den Kurzbefehl „An Hermes“ nennen. Unter <b>ⓘ</b>{" "}
          <b>Im Share-Sheet anzeigen</b> einschalten.
        </li>
        <li>
          Aktion <b>Liste</b>: je Zeile ein Bot. Möglich sind: {bots.join(", ")}.
        </li>
        <li>
          Aktion <b>Aus Liste auswählen</b>.
        </li>
        <li>
          Aktion <b>Nach Eingabe fragen</b>: „Was soll der Bot damit tun?“ Leer lassen geht auch.
        </li>
        <li>
          Aktion <b>Inhalte von URL abrufen</b> mit dieser Adresse:
          <div>{button("url", "Adresse kopieren", `${window.location.origin}/api/pocket/share`)}</div>
          Darin <b>Methode</b> auf <b>POST</b> stellen und unter <b>Header</b> eintragen: Schlüssel{" "}
          <code>Authorization</code>, als Wert:
          <div>{button("key", "Schlüssel kopieren", `Bearer ${token}`)}</div>
          Unter <b>Haupttext</b> (JSON) drei Textfelder: <code>bot</code> = Ausgewähltes Objekt, <code>note</code> =
          Angeforderte Eingabe, <code>text</code> = Kurzbefehleingabe.
        </li>
        <li>
          Aktion <b>Mitteilung anzeigen</b> mit <b>Inhalte der URL</b>.
        </li>
      </ol>
      <p>
        Danach im Reel auf <b>Teilen</b> und <b>An Hermes</b> tippen. Der Bot bekommt den Link, nicht das Video. Der
        Schlüssel ist geheim: Gib den fertigen Kurzbefehl nicht weiter.
      </p>
    </details>
  );
}
