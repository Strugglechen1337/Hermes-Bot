import { useEffect, useState } from "react";
import { CalendarClock, ListChecks, ChevronRight } from "lucide-react";
import type { HermesCronJob, HermesProfile } from "../../shared/types";
import { getBotVisual } from "../lib/botTheme";
import { fetchCronJobs } from "../lib/hermesApi";
import { restore } from "../lib/taskBoard";

export type WorkSearch = (kind: "tasks" | "routines", term: string) => void;

export function WorkMatches({ term, profiles, open }: {
  term: string;
  profiles: HermesProfile[];
  open: WorkSearch;
}) {
  const [jobs, setJobs] = useState<HermesCronJob[]>([]);
  const [tasks, setTasks] = useState(restore);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    const update = () => setTasks(restore());
    window.addEventListener("hp:board", update);
    const timer = setTimeout(() => {
      void fetchCronJobs("all").then(list => {
        if (!cancelled) setJobs(list);
      }).catch(() => { if (!cancelled) setFailed(true); });
    }, 250);
    return () => {
      clearTimeout(timer);
      cancelled = true;
      window.removeEventListener("hp:board", update);
    };
  }, []);
  const visible = new Set(profiles.map(p => p.name));
  const labelOf = (name: string) => {
    const p = profiles.find(x => x.name === name);
    return p ? getBotVisual(p).label : name;
  };
  const matches = (text: string) => text.toLowerCase().includes(term.toLowerCase());
  const board = tasks.filter(t => visible.has(t.bot) && matches([t.bot, labelOf(t.bot), t.title, t.result].join(" ")));
  const routines = jobs.filter(j => {
    const bot = j.profile || j.profile_name || "default";
    return visible.has(bot) && matches([j.name, bot, labelOf(bot)].join(" "));
  });
  return (
    <div className="work-matches">
      {!!board.length && <button className="day-row" onClick={() => open("tasks", term)}>
        <ListChecks size={18}/><span>Aufgaben · {board.length}<small>{board[0].title}</small></span><ChevronRight size={16}/>
      </button>}
      {!!routines.length && <button className="day-row" onClick={() => open("routines", term)}>
        <CalendarClock size={18}/><span>Routinen · {routines.length}<small>{routines[0].name}</small></span><ChevronRight size={16}/>
      </button>}
      {failed && <button className="day-row" onClick={() => open("routines", term)}>Routinen konnten nicht geladen werden. In Routinen suchen</button>}
    </div>
  );
}
