import { it, expect, vi, afterEach } from "vitest";
import {
  mergeTasks,
  toggleBoard,
  readItems,
  writeItems,
  configureBoard,
  syncBoard,
  boardStatus,
} from "./boardSync";
import { accountKey } from "../../shared/board";
const task = {
  id: "one",
  bot: "alpha",
  title: "Report",
  stage: 0,
  history: [],
  result: "",
};
const user = { user_id: "one" };
const account = accountKey(user);
afterEach(() => {
  configureBoard(null);
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
it("merges independent changes and propagates remote and local deletions", () => {
  const other = { ...task, id: "two" };
  expect(mergeTasks([task, other], [task], [other])).toEqual([]);
  expect(mergeTasks([task], [task, other], [{ ...task, stage: 2 }])).toEqual([
    { ...task, stage: 2 },
    other,
  ]);
});
it("keeps a detached conflict copy for simultaneous edits", () => {
  const list = mergeTasks(
    [task],
    [{ ...task, result: "mine", submission: "s" }],
    [{ ...task, result: "theirs" }],
  );
  expect(list.map((t) => t.result)).toEqual(["theirs", "mine"]);
  expect(list[1].submission).toBeUndefined();
  expect(list[1].id).not.toBe(task.id);
});
it("only imports visible tasks, retries offline edits and keeps accounts separate", async () => {
  vi.useFakeTimers();
  const fetcher = vi
    .fn()
    .mockRejectedValueOnce(Error("offline"))
    .mockResolvedValueOnce(
      Response.json({ account, revision: "v1", items: [] }),
    )
    .mockResolvedValueOnce(
      Response.json({ account, revision: "v2", items: [task] }),
    );
  vi.stubGlobal("fetch", fetcher);
  writeItems([task, { ...task, id: "hidden", bot: "beta" }]);
  configureBoard(user);
  expect(boardStatus().enabled).toBe(false);
  toggleBoard(["alpha"]);
  await syncBoard();
  expect(readItems()).toEqual([task]);
  await syncBoard();
  await syncBoard();
  expect(JSON.parse(fetcher.mock.calls[2][1].body).items).toEqual([task]);
  writeItems([{ ...task, title: "private workspace" }]);
  configureBoard({ user_id: "two" });
  expect(boardStatus().enabled).toBe(false);
  expect(readItems().some((t) => t.title === "private workspace")).toBe(false);
  configureBoard(user);
  expect(readItems()[0].title).toBe("private workspace");
});
it("ignores an old response when the user has switched accounts", async () => {
  vi.useFakeTimers();
  configureBoard(user);
  toggleBoard(["alpha"]);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      configureBoard({ user_id: "another" });
      toggleBoard(["alpha"]);
      return Response.json({ account, revision: "v1", items: [task] });
    }),
  );
  await syncBoard();
  expect(readItems()).toEqual([]);
});
it("keeps typing while a save is in flight", async () => {
  vi.useFakeTimers();
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({ account, revision: "v1", items: [task] }),
    );
  vi.stubGlobal("fetch", fetcher);
  configureBoard(user);
  toggleBoard(["alpha"]);
  await syncBoard();
  const draft = { ...task, result: "first" };
  writeItems([draft]);
  fetcher.mockImplementationOnce(async () => {
    writeItems([{ ...draft, result: "second" }]);
    return Response.json({ account, revision: "v2", items: [draft] });
  });
  await syncBoard();
  expect(readItems()[0].result).toBe("second");
});
it("lets go of tasks of a bot that became private and keeps every other local change", async () => {
  vi.useFakeTimers();
  const secret = { ...task, id: "secret", bot: "beta" };
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ account, revision: "v1", items: [task, secret] }))
    .mockResolvedValueOnce(
      Response.json({ account, error: "private_profile", ids: ["secret"] }, { status: 403 }),
    );
  vi.stubGlobal("fetch", fetcher);
  configureBoard(user);
  toggleBoard(["alpha", "beta"]);
  await syncBoard();
  writeItems([{ ...task, title: "Changed" }, secret, { ...task, id: "new" }]);
  await syncBoard();
  expect(readItems().map((t) => [t.id, t.title])).toEqual([
    ["one", "Changed"],
    ["new", "Report"],
  ]);
});
