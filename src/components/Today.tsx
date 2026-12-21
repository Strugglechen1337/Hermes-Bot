import { useEffect, useState } from "react";
import {
  ArrowUpRight,
  Bell,
  BookOpen,
  ChartColumn,
  CheckCheck,
  Search,
  Sun,
  Settings2,
} from "lucide-react";
import type {
  HermesProfile,
  HermesModelOptionProvider,
} from "../../shared/types";
import type { ApprovalDto } from "../lib/hermesApi";
import { getBotVisual } from "../lib/botTheme";
import { TasksSheet } from "./TasksSheet";
import { WorkBoard } from "./WorkBoard";
import { MemorySheet } from "./MemorySheet";
import { readPref, savePref } from "../lib/localOptions";

export function Today({
  providers,
  profiles,
  avatars,
  approvals,
  openBot,
  assign,
  review,
  actions,
  unread,
}: {
  providers: HermesModelOptionProvider[];
  profiles: HermesProfile[];
  avatars: Record<string, string | null | undefined>;
  approvals: ApprovalDto[];
  openBot: (bot: string) => void;
  assign: (bot: string, text: string, task: string) => void;
  review: (id: string) => void;
  actions: Record<string, () => void>;
  unread: number;
}) {
  const [query, setQuery] = useState("");
  const [memory, setMemory] = useState("");
  const [mode, setMode] = useState(() => readPref("alerts", "sofort"));
  const [compact, setCompact] = useState(
    () => readPref("compact", "0") === "1",
  );
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(id);
  }, []);
  const hour = now.getHours();
  const match = (s: string) =>
    s.toLowerCase().includes(query.trim().toLowerCase());
  const target = profiles.find((p) => p.name === memory);
  const hits = [
    ...Object.entries(actions).map(([name, run]) => ({ name, run })),
    ...profiles.map((p) => ({
      name: getBotVisual(p).label + " · " + p.name,
      run: () => openBot(p.name),
    })),
  ].filter((x) => match(x.name));
  return (
    <section className="today">
      <div className="today-welcome">
        <small>
          <Sun size={15} />{" "}
          {now.toLocaleDateString("de-DE", {
            weekday: "long",
            day: "numeric",
            month: "long",
          })}
        </small>
        <h2>
          {hour < 5
            ? "Gute Nacht"
            : hour < 11
              ? "Guten Morgen"
              : hour < 18
                ? "Guten Tag"
                : "Guten Abend"}
        </h2>
        <div>
          {unread} ungelesene Nachrichten · {approvals.length} offene Freigaben
        </div>
        <div className="today-links">
          <button onClick={actions.Briefings}>
            <BookOpen size={16} /> Briefings
          </button>
          <button onClick={actions.Verbrauch}>
            <ChartColumn size={16} /> Verbrauch
          </button>
          <button onClick={actions.Einstellungen} aria-label="Einstellungen">
            <Settings2 size={16} />
          </button>
        </div>
      </div>
      <div className="today-search">
        <Search size={18} />
        <input
          id="today-search"
          type="search"
          placeholder="Bot oder Funktion finden"
          aria-label="Befehlspalette"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") hits[0]?.run();
            if (e.key === "Escape") setQuery("");
          }}
        />
      </div>
      {query.trim() && (
        <div className="today-card">
          {!hits.length && "Keine Treffer"}
          {hits.map((h) => (
            <button key={h.name} className="task-row" onClick={h.run}>
              {h.name}
              <ArrowUpRight size={16} />
            </button>
          ))}
        </div>
      )}
      {!!approvals.length && (
        <div className="today-card">
          <h3>
            <CheckCheck size={18} /> Freigaben
          </h3>
          {approvals.map((a) => (
            <button
              className="task-row"
              key={a.id}
              onClick={() => review(a.id)}
            >
              {a.bot} · {a.title}
              <ArrowUpRight size={16} />
            </button>
          ))}
        </div>
      )}
      <div className="today-grid">
        <div className="today-card">
          <TasksSheet
            inline
            open
            onClose={() => {}}
            profiles={profiles}
            avatars={avatars}
            onOpenBot={openBot}
          />
        </div>
        <div>
          <WorkBoard profiles={profiles} assign={assign} />
          <div className="today-card">
            <h3>Modelle & Gedächtnis</h3>
            {providers.length > 0 && (
              <details>
                <summary>Modellverfügbarkeit</summary>
                {providers.map((v) => (
                  <p key={v.slug}>
                    {v.name || v.slug}
                    <small>
                      {v.authenticated === false
                        ? "Anmeldung fehlt"
                        : (v.total_models ?? v.models?.length ?? 0) +
                          " Modelle im Katalog"}
                      {!!v.unavailable_models?.length &&
                        " · nicht verfügbar: " +
                          v.unavailable_models.join(", ")}
                    </small>
                  </p>
                ))}
              </details>
            )}
            {profiles.map((p) => (
              <button
                key={p.name}
                className="task-row"
                onClick={() => setMemory(p.name)}
              >
                <span className="task-row-main">
                  <strong>{getBotVisual(p).label}</strong>
                  <small>
                    {(typeof p.model === "string" && p.model) ||
                      "Standardmodell"}
                  </small>
                </span>
                <ArrowUpRight size={16} />
              </button>
            ))}
          </div>
          <div className="today-card">
            <h3>
              <Bell size={16} /> Anzeige & Hinweise
            </h3>
            <label>
              Chat-Hinweise in der App
              <select
                className="input"
                value={mode}
                onChange={(e) => {
                  setMode(e.target.value);
                  savePref("alerts", e.target.value);
                }}
              >
                <option value="sofort">Sofort</option>
                <option value="bundle">Gebündelt nach 1 Minute</option>
                <option value="night">Nachtruhe von 22 bis 7 Uhr</option>
                <option value="silent">Still</option>
              </select>
            </label>
            <p className="settings-hint">
              System-Push und Freigaben bleiben aktiv.
            </p>
            <label>
              <input
                type="checkbox"
                checked={compact}
                onChange={(e) => {
                  setCompact(e.target.checked);
                  savePref("compact", e.target.checked ? "1" : "0");
                  document.documentElement.classList.toggle(
                    "compact",
                    e.target.checked,
                  );
                }}
              />{" "}
              Kompaktmodus
            </label>
          </div>
        </div>
      </div>
      {target && (
        <MemorySheet
          key={target.name}
          open
          profile={target.name}
          label={getBotVisual(target).label}
          onClose={() => setMemory("")}
          peers={profiles
            .filter((p) => p.name !== target.name)
            .map((p) => p.name)}
        />
      )}
    </section>
  );
}
