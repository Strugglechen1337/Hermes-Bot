import { useState, useEffect } from "react";
import type { HermesProfile } from "../../shared/types";
import { savePref } from "../lib/localOptions";
import { restore, log, stages, type Task } from "../lib/taskBoard";
export function WorkBoard({
  profiles,
  assign,
}: {
  profiles: HermesProfile[];
  assign: (bot: string, text: string, task: string) => void;
}) {
  const [items, setItems] = useState(restore);
  const [error, setError] = useState(false);
  const [title, setTitle] = useState("");
  const [owner, setOwner] = useState("");
  const visible = (name: string) => profiles.some((p) => p.name === name);
  const bot = visible(owner) ? owner : profiles[0]?.name;
  function save(next: Task[]) {
    setError(!savePref("board", JSON.stringify(next)));
    setItems(next);
  }
  useEffect(() => {
    const refresh = () => setItems(restore());
    window.addEventListener("hp:board", refresh);
    return () => window.removeEventListener("hp:board", refresh);
  }, []);
  return (
    <div className="today-card">
      <h3>Aufgabenboard</h3>
      <p className="settings-hint">
        Auf diesem Gerät. Im Chat senden. Bei eindeutiger Zuordnung wechselt die
        Aufgabe nach der Antwort zur Prüfung.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!bot || !title.trim()) return;
          save([
            {
              id: crypto.randomUUID(),
              title: title.trim(),
              bot,
              stage: 0,
              result: "",
              history: [log(stages[0])],
            },
            ...items,
          ]);
          setTitle("");
        }}
      >
        <input
          className="input"
          maxLength={500}
          placeholder="Neue Aufgabe"
          aria-label="Neue Aufgabe"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <div className="today-links">
          <select
            className="input"
            aria-label="Zuständiger Bot"
            value={bot || ""}
            onChange={(e) => setOwner(e.target.value)}
          >
            {profiles.map((p) => (
              <option key={p.name}>{p.name}</option>
            ))}
          </select>
          <button disabled={!bot || !title.trim()}>Planen</button>
        </div>
      </form>
      {error && (
        <p role="alert">
          Speichern fehlgeschlagen. Änderungen sind nur vorübergehend sichtbar.
        </p>
      )}
      {stages.map((stage, index) => {
        const list = items.filter((t) => visible(t.bot) && t.stage === index);
        return (
          <section key={stage}>
            <h4>
              {stage} · {list.length}
            </h4>
            {list.map((t) => {
              const change = (patch: Partial<Task>) =>
                save(items.map((i) => (i === t ? { ...t, ...patch } : i)));
              return (
                <details key={t.id}>
                  <summary>
                    {t.bot} · {t.title}
                  </summary>
                  <progress max={3} value={index} aria-label="Fortschritt" />
                  <select
                    className="input"
                    aria-label="Status"
                    value={index}
                    onChange={(e) => {
                      const stage = Number(e.target.value);
                      change({
                        stage,
                        submission: undefined,
                        history: [...t.history, log(stages[stage])],
                      });
                    }}
                  >
                    {stages.map((s, i) => (
                      <option key={s} value={i}>
                        {s}
                      </option>
                    ))}
                  </select>
                  <textarea
                    className="input"
                    placeholder="Ergebnis oder Notiz"
                    value={t.result}
                    onChange={(e) => change({ result: e.target.value })}
                  />
                  {t.history.map((line, i) => (
                    <small key={i}>{line}</small>
                  ))}
                  <div className="today-links">
                    <button onClick={() => assign(t.bot, t.title, t.id)}>
                      Als Chatentwurf
                    </button>
                    <button
                      onClick={() => {
                        if (confirm("Aufgabe entfernen?"))
                          save(items.filter((i) => i !== t));
                      }}
                    >
                      Entfernen
                    </button>
                  </div>
                </details>
              );
            })}
          </section>
        );
      })}
    </div>
  );
}
