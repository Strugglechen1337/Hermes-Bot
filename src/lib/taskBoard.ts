import type { Task } from "../../shared/board";
export type { Task } from "../../shared/board";
import { readItems, writeItems } from "./boardSync";
export const stages = ["Geplant", "In Arbeit", "Freigabe", "Erledigt"];
export function restore(): Task[] {
  try {
    return readItems();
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
  task.history = [...task.history, log("Vom Gateway angenommen")].slice(-500);
  if (writeItems(tasks)) window.dispatchEvent(new Event("hp:board"));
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
  task.history = task.history.slice(-500);
  delete task.submission;
  if (writeItems(tasks)) window.dispatchEvent(new Event("hp:board"));
}
