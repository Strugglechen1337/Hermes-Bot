import { useState, useEffect } from "react";
import type { HermesProfile } from "../../shared/types";
import { getBotVisual } from "../lib/botTheme";
import {
  boardStatus,
  writeItems,
  toggleBoard,
  syncBoard,
} from "../lib/boardSync";
import { restore, log, stages, type Task } from "../lib/taskBoard";
import { ConfirmSheet } from "./ConfirmSheet";

interface PendingBoardConfirm {
  title: string;
  description: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void;
}

export function WorkBoard({
  initialSearch = "",
  profiles,
  assign,
  openBot,
}: {
  initialSearch?: string;
  openBot?: (bot: string, session?: string) => void;
  profiles: HermesProfile[];
  assign: (bot: string, text: string, task: string) => void;
}) {
  const [sync, setSync] = useState(boardStatus);
  const [items, setItems] = useState(restore);
  const [error, setError] = useState(false);
  const [filter, setFilter] = useState(initialSearch);
  const [title, setTitle] = useState("");
  const [owner, setOwner] = useState("");
  const [pendingConfirm, setPendingConfirm] = useState<PendingBoardConfirm | null>(null);
  const visible = (name: string) => profiles.some((p) => p.name === name);
  const labelOf = (name: string) => {
    const p = profiles.find((x) => x.name === name);
    return p ? getBotVisual(p).label : name;
  };
  const bot = visible(owner) ? owner : profiles[0]?.name;
  function save(next: Task[]) {
    const saved = writeItems(next);
    setError(!saved);
    if (saved) window.dispatchEvent(new Event("hp:board"));
    setItems(next);
  }
  useEffect(() => {
    const refresh = () => setItems(restore());
    window.addEventListener("hp:board", refresh);
    const update = () => setSync(boardStatus());
    window.addEventListener("hp:board-status", update);
    update();
    refresh();
    return () => {
      window.removeEventListener("hp:board", refresh);
      window.removeEventListener("hp:board-status", update);
    };
  }, []);
  return (
    <div className="today-card">
      {!sync.enabled && !sync.available && (
        <small>Auf diesem Gerät gespeichert</small>
      )}
      {sync.available && (
        <div className="board-sync">
          <label>
            <input
              type="checkbox"
              checked={sync.enabled}
              onChange={() => {
                setPendingConfirm({
                  title: sync.enabled
                    ? "Zur lokalen Liste wechseln?"
                    : "Geräte synchronisieren?",
                  description: sync.enabled
                    ? "Der Serverstand und ausstehende Änderungen bleiben getrennt erhalten."
                    : "Beim ersten Einschalten werden Aufgaben der sichtbaren Bots inklusive Notizen übernommen. Danach bleibt die lokale Liste getrennt.",
                  confirmLabel: sync.enabled ? "Lokal nutzen" : "Synchronisieren",
                  onConfirm: () => toggleBoard(profiles.map((p) => p.name)),
                });
              }}
            />{" "}
            Geräte synchronisieren
          </label>
          {sync.enabled && (
            <button
              className="btn sm"
              type="button"
              onClick={() => void syncBoard()}
            >
              Abgleichen
            </button>
          )}
          <small role="status">{sync.message}</small>
        </div>
      )}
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
              <option key={p.name} value={p.name}>
                {getBotVisual(p).label}
              </option>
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
      {(filter || items.filter((t) => visible(t.bot)).length > 3) && (
        <input
          className="input"
          type="search"
          aria-label="Aufgaben durchsuchen"
          placeholder="Aufgabe, Bot oder Notiz suchen"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
      )}
      {stages.map((stage, index) => {
        const list = items.filter(
          (t) =>
            visible(t.bot) &&
            t.stage === index &&
            [t.bot, labelOf(t.bot), t.title, t.result]
              .join(" ")
              .toLocaleLowerCase()
              .includes(filter.trim().toLocaleLowerCase()),
        );
        if (!list.length) return null;
        const Group = index === 3 && !filter.trim() ? "details" : "section";
        const Heading = Group === "details" ? "summary" : "h4";
        return (
          <Group key={stage} className="board-stage">
            <Heading>
              {stage} · {list.length}
            </Heading>
            {list.map((t) => {
              const change = (patch: Partial<Task>) => {
                const latest = restore();
                save(latest.map((i) => (i.id === t.id ? { ...i, ...patch } : i)));
              };
              return (
                <details key={t.id}>
                  <summary>
                    {labelOf(t.bot)} · {t.title}
                  </summary>
                  {openBot && t.session && (
                    <button
                      className="btn sm"
                      type="button"
                      onClick={() => openBot(t.bot, t.session)}
                    >
                      Zum Aufgabenchat
                    </button>
                  )}
                  {index !== 1 && profiles.length > 1 && (
                    <label>
                      Aufgabe neu zuweisen
                      <select
                        className="input"
                        value={t.bot}
                        onChange={(e) => {
                          const next = e.target.value;
                          if (next === t.bot) return;
                          const nextLabel = labelOf(next);
                          const curLabel = labelOf(t.bot);
                          setPendingConfirm({
                            title: `An ${nextLabel} übergeben?`,
                            description: `Die Aufgabe wird ${nextLabel} zugewiesen und wieder auf „Geplant“ gesetzt. Es wird keine Nachricht gesendet.`,
                            confirmLabel: "Neu zuweisen",
                            onConfirm: () =>
                              change({
                                bot: next,
                                stage: 0,
                                session: undefined,
                                submission: undefined,
                                history: [
                                  ...t.history,
                                  log(`${curLabel} → ${nextLabel}`),
                                ].slice(-500),
                              }),
                          });
                        }}
                      >
                        {profiles.map((p) => (
                          <option key={p.name} value={p.name}>
                            {getBotVisual(p).label}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <progress max={3} value={index} aria-label="Fortschritt" />
                  <select
                    className="input"
                    aria-label="Status"
                    value={index}
                    onChange={(e) => {
                      const nextStage = Number(e.target.value);
                      change({
                        stage: nextStage,
                        submission: undefined,
                        history: [...t.history, log(stages[nextStage])].slice(-500),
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
                    maxLength={16000}
                    placeholder="Ergebnis oder Notiz"
                    value={t.result}
                    onChange={(e) => change({ result: e.target.value })}
                  />
                  {t.history.map((line, i) => (
                    <small key={i}>{line}</small>
                  ))}
                  <div className="today-links">
                    <button
                      type="button"
                      onClick={() => {
                        if (t.stage === 1 || t.stage === 3) {
                          setPendingConfirm({
                            title: "Erneut als Entwurf öffnen?",
                            description: `„${t.title}“ wird als neuer Entwurf im Chat von ${labelOf(t.bot)} vorbereitet.`,
                            confirmLabel: "Als Entwurf öffnen",
                            onConfirm: () => assign(t.bot, t.title, t.id),
                          });
                          return;
                        }
                        assign(t.bot, t.title, t.id);
                      }}
                    >
                      Als Chatentwurf
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPendingConfirm({
                          title: "Aufgabe entfernen?",
                          description: `„${t.title}“ wird aus der Aufgabenliste entfernt.`,
                          confirmLabel: "Entfernen",
                          danger: true,
                          onConfirm: () => {
                            const latest = restore();
                            save(latest.filter((i) => i.id !== t.id));
                          },
                        });
                      }}
                    >
                      Entfernen
                    </button>
                  </div>
                </details>
              );
            })}
          </Group>
        );
      })}

      <ConfirmSheet
        open={Boolean(pendingConfirm)}
        title={pendingConfirm?.title || ""}
        description={pendingConfirm?.description || ""}
        confirmLabel={pendingConfirm?.confirmLabel || "Bestätigen"}
        danger={pendingConfirm?.danger}
        onCancel={() => setPendingConfirm(null)}
        onConfirm={() => {
          const action = pendingConfirm?.onConfirm;
          setPendingConfirm(null);
          action?.();
        }}
      />
    </div>
  );
}
