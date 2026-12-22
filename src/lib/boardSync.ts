import {
  accountKey,
  parseTasks,
  type Task,
  type Snapshot,
} from "../../shared/board";
import { readPref, savePref } from "./localOptions";

type State = { base: Snapshot; items: Task[] };
const endpoint = "/api/pocket/board";
const equal = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);
export function mergeTasks(base: Task[], local: Task[], remote: Task[]) {
  const map = (list: Task[]) => new Map(list.map((t) => [t.id, t]));
  const original = map(base),
    mine = map(local),
    theirs = map(remote);
  const items: Task[] = [];
  for (const id of new Set([...mine.keys(), ...theirs.keys()])) {
    const a = original.get(id),
      b = mine.get(id),
      c = theirs.get(id);
    if (equal(b, a) || equal(b, c)) {
      if (c) items.push(c);
      continue;
    }
    if (equal(c, a)) {
      if (b) items.push(b);
      continue;
    }
    // Simultaneous changes: preserve both versions. Only the original tracks a submission.
    if (c) items.push(c);
    if (b)
      items.push({
        ...b,
        id: crypto.randomUUID(),
        title: ("Konfliktkopie · " + b.title).slice(0, 500),
        submission: undefined,
        session: undefined,
        history: [
          ...b.history,
          "Auf einem anderen Gerät geändert oder entfernt",
        ].slice(-500),
      });
  }
  return items;
}

let account = "",
  enabled = false,
  epoch = 0,
  running = false,
  message = "";
let timer: number | undefined;
let controller: AbortController | undefined;
const stateKey = () => "board.sync." + account;
const flag = () => "board.enabled." + account;
const notify = () => window.dispatchEvent(new Event("hp:board-status"));
const changed = () => window.dispatchEvent(new Event("hp:board"));
function status(text: string) {
  message = text;
  notify();
}
function readState(): State {
  const s = JSON.parse(readPref(stateKey(), "null"));
  if (!s) return { base: { items: [], revision: "" }, items: [] };
  return {
    base: { revision: s.base.revision, items: parseTasks(s.base.items) },
    items: parseTasks(s.items),
  };
}
function store(s: State) {
  if (!savePref(stateKey(), JSON.stringify(s))) throw Error("storage");
}
export function boardStatus() {
  return { available: !!account, enabled, message };
}
export function readItems(): Task[] {
  if (enabled) return readState().items;
  const local = JSON.parse(readPref("board", "[]"));
  if (!Array.isArray(local)) throw Error("invalid");
  return local.filter(
    (x) => x && typeof x.title === "string" && Array.isArray(x.history),
  );
}
export function writeItems(items: Task[]) {
  if (!enabled) return savePref("board", JSON.stringify(items));
  try {
    store({ ...readState(), items: parseTasks(items) });
    status("Änderungen vorgemerkt");
    queue(700);
    return true;
  } catch {
    status("Lokaler Speicher oder Aufgabenlimit erreicht");
    return false;
  }
}
function queue(ms = 0) {
  if (!enabled) return;
  window.clearTimeout(timer);
  timer = window.setTimeout(() => void syncBoard(), ms);
}
export function configureBoard(user: Parameters<typeof accountKey>[0]) {
  const next = accountKey(user);
  if (account === next) return;
  reset();
  account = next;
  enabled = !!account && readPref(flag()) === "1";
  changed();
  notify();
  queue();
}
function reset() {
  ++epoch;
  controller?.abort();
  window.clearTimeout(timer);
  running = false;
  message = "";
}
export function toggleBoard(names: string[]) {
  if (!account) return;
  try {
    const next = !enabled;
    if (next && !readPref(stateKey())) {
      const local = parseTasks(
        readItems().filter((t) => names.includes(t.bot)),
      );
      store({ base: { revision: "", items: [] }, items: local });
    }
    if (!savePref(flag(), next ? "1" : "0")) throw Error("storage");
    reset();
    enabled = next;
    changed();
    notify();
    queue();
  } catch {
    status("Synchronisierung konnte nicht umgestellt werden.");
  }
}
export async function syncBoard() {
  if (!enabled || running) return;
  const token = epoch;
  running = true;
  const abort = new AbortController();
  controller = abort;
  const timeout = window.setTimeout(() => abort.abort(), 15000);
  let retry = false;
  try {
    const before = readState();
    const upload =
      !!before.base.revision && !equal(before.items, before.base.items);
    status(upload ? "Wird gespeichert …" : "Wird abgeglichen …");
    const res = await fetch(endpoint, {
      credentials: "same-origin",
      cache: "no-store",
      signal: abort.signal,
      ...(upload
        ? {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              account,
              revision: before.base.revision,
              items: before.items,
            }),
          }
        : {}),
    });
    if (token !== epoch) return;
    if (!res.ok && res.status !== 409) {
      if (res.status === 403 && upload) {
        const refused = (await res.json().catch(() => null)) as { error?: string; ids?: unknown } | null;
        if (token !== epoch) return;
        const ids = new Set(Array.isArray(refused?.ids) ? refused.ids : []);
        if (refused?.error === "private_profile" && ids.size > 0) {
          // A bot was made private meanwhile: its tasks stay on the server, only this public copy lets go of them.
          // Everything else keeps its local changes and is uploaded on the next try.
          const current = readState();
          store({
            base: { ...current.base, items: current.base.items.filter((t) => !ids.has(t.id)) },
            items: current.items.filter((t) => !ids.has(t.id)),
          });
          changed();
          status("Änderungen vorgemerkt");
          retry = true;
          return;
        }
      }
      status(
        res.status === 401
          ? "Erneut anmelden"
          : res.status === 403
            ? "Konto oder privaten Bot prüfen"
            : res.status === 413
              ? "Aufgabenlimit erreicht"
              : "Abgleich fehlgeschlagen · lokal gespeichert",
      );
      return;
    }
    const data = await res.json();
    if (token !== epoch) return;
    if (
      data.account !== account ||
      typeof data.revision !== "string" ||
      !data.revision
    )
      throw Error("response");
    const base = { items: parseTasks(data.items), revision: data.revision };
    const current = readState();
    if (!equal(current.base, before.base)) {
      retry = true;
      return;
    }
    const items =
      upload && res.ok
        ? current.items
        : mergeTasks(before.base.items, current.items, base.items);
    if (items.length > 500) {
      status("Zu viele Aufgaben für den Abgleich");
      return;
    }
    if (!equal(current.base, base) || !equal(current.items, items))
      store({ base, items });
    if (!equal(current.items, items)) changed();
    retry = !equal(items, base.items);
    status(
      retry
        ? "Änderungen vorgemerkt"
        : "Synchronisiert · " +
            new Date().toLocaleTimeString("de-DE", {
              hour: "2-digit",
              minute: "2-digit",
            }),
    );
  } catch {
    if (token === epoch)
      status("Abgleich ausstehend · Verbindung oder Speicher prüfen");
  } finally {
    window.clearTimeout(timeout);
    if (token === epoch) {
      running = false;
      if (retry) queue(350);
    }
  }
}
export function watchBoard() {
  const refresh = () => {
    if (!document.hidden) queue();
  };
  const storage = (event: StorageEvent) => {
    if (account && event.key === "hp.option." + flag()) {
      reset();
      enabled = readPref(flag()) === "1";
      changed();
      notify();
      queue();
    } else if (event.key === "hp.option." + (enabled ? stateKey() : "board"))
      changed();
  };
  const poll = window.setInterval(refresh, 30000);
  window.addEventListener("online", refresh);
  window.addEventListener("storage", storage);
  document.addEventListener("visibilitychange", refresh);
  return () => {
    window.clearInterval(poll);
    window.removeEventListener("online", refresh);
    window.removeEventListener("storage", storage);
    document.removeEventListener("visibilitychange", refresh);
  };
}
