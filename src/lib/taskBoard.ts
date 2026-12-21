import { readPref, savePref } from "./localOptions";
export const stages = ["Geplant", "In Arbeit", "Freigabe", "Erledigt"];
export type Task = {
  id: string;
  bot: string;
  title: string;
  stage: number;
  result: string;
  history: string[];
  submission?: string;
  session?: string;
};
export function restore(): Task[] {
  try {
    const items = JSON.parse(readPref("board", "[]"));
    return Array.isArray(items)
      ? items.filter(
          (x) => x && typeof x.title === "string" && Array.isArray(x.history),
        )
      : [];
  } catch {
    return [];
  }
}
export const log = (label: string) =>
  new Date().toLocaleString("de-DE") + " · " + label;
export function trackTask(
  taskId: string,
  bot: string,
  session: string,
  submission: string,
) {
  const tasks = restore();
  const task = tasks.find((t) => t.id === taskId && t.bot === bot);
  if (!task) return;
  task.stage = 1;
  task.session = session;
  task.submission = submission;
  task.history.push(log("Vom Gateway angenommen"));
  if (savePref("board", JSON.stringify(tasks)))
    window.dispatchEvent(new Event("hp:board"));
}
export function finishTask(
  session: string,
  submission: string,
  failed: boolean,
) {
  if (!session || !submission) return;
  const tasks = restore();
  const task = tasks.find(
    (t) =>
      t.session === session && t.submission === submission && t.stage === 1,
  );
  if (!task) return;
  task.stage = 2;
  task.history.push(
    log(
      failed
        ? "Fehler · Chat prüfen"
        : "Antwort eingetroffen · Ergebnis prüfen",
    ),
  );
  delete task.submission;
  if (savePref("board", JSON.stringify(tasks)))
    window.dispatchEvent(new Event("hp:board"));
}
