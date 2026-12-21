export interface Task {
  id: string;
  bot: string;
  title: string;
  stage: number;
  result: string;
  history: string[];
  submission?: string;
  session?: string;
}
export interface Snapshot {
  revision: string;
  items: Task[];
}
export function accountKey(value: unknown) {
  if (!value || typeof value !== "object") return "";
  const user = value as Record<string, unknown>;
  if (typeof user?.user_id !== "string" || !user.user_id.trim()) return "";
  return JSON.stringify([user.org_id || "", user.provider || "", user.user_id]);
}
export function parseTasks(data: unknown): Task[] {
  if (!Array.isArray(data) || data.length > 500) throw Error("tasks");
  const ids = new Set<string>();
  return data.map((t) => {
    const valid = (v: unknown, n: number) =>
      typeof v === "string" && v.length <= n;
    if (
      !t ||
      !valid(t.id, 100) ||
      !/^[a-zA-Z0-9_-]+$/.test(t.id) ||
      ids.has(t.id) ||
      !valid(t.bot, 64) ||
      !/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(t.bot) ||
      !valid(t.title, 500) ||
      !t.title.trim() ||
      !valid(t.result, 16000) ||
      !Number.isInteger(t.stage) ||
      t.stage < 0 ||
      t.stage > 3 ||
      !Array.isArray(t.history) ||
      t.history.length > 500 ||
      !t.history.every((s: unknown) => valid(s, 500)) ||
      (t.session !== undefined && !valid(t.session, 512)) ||
      (t.submission !== undefined && !valid(t.submission, 512))
    )
      throw Error("task");
    ids.add(t.id);
    return {
      id: t.id,
      bot: t.bot,
      title: t.title,
      stage: t.stage,
      result: t.result,
      history: t.history,
      session: t.session,
      submission: t.submission,
    };
  });
}
