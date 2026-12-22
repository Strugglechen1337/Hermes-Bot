import { it, expect, vi, afterEach } from "vitest";
import { renderHook, act, cleanup } from "@testing-library/react";
import { loadOfflineQueue, saveOfflineQueue } from "./chatEnhancements";
import { failedAttempt, useOutbox } from "./useOutbox";
import { quiet } from "./localOptions";
const item = { text: "test", session: "a", createdAt: 1, id: "sub-1" };
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  localStorage.clear();
});
it("persists more than twelve entries and skips private profiles", () => {
  const items = Array.from({ length: 25 }, (_, i) => ({
    ...item,
    id: String(i),
  }));
  expect(saveOfflineQueue("alpha", items)).toBe(true);
  expect(loadOfflineQueue("alpha")).toEqual(items);
  expect(saveOfflineQueue("private", items, true)).toBe(false);
  expect(loadOfflineQueue("private")).toEqual([]);
});
it("waits for the right session, survives disconnect before timer and removes only on ack", async () => {
  vi.useFakeTimers();
  saveOfflineQueue("alpha", [item]);
  const send = { current: vi.fn(async () => {}) };
  const hook = renderHook(
    ({ session, ready }) => useOutbox("alpha", false, session, ready, send),
    { initialProps: { session: "b", ready: true } },
  );
  await act(async () => vi.advanceTimersByTimeAsync(500).then(() => {}));
  expect(send.current).not.toHaveBeenCalled();
  hook.rerender({ session: "a", ready: true });
  hook.rerender({ session: "a", ready: false });
  hook.rerender({ session: "a", ready: true });
  await act(async () => vi.advanceTimersByTimeAsync(500).then(() => {}));
  expect(send.current).toHaveBeenCalledWith("test", item);
  expect(loadOfflineQueue("alpha")).toEqual([item]);
  act(() => hook.result.current.remove(item.id));
  expect(loadOfflineQueue("alpha")).toEqual([]);
});
it("bounds retries and retains submission id", () => {
  let next = failedAttempt(item, true);
  expect(next.retryAt).toBeGreaterThan(Date.now());
  expect(next.paused).toBe(false);
  for (let i = 0; i < 7; i++) next = failedAttempt(next, true);
  expect(next.paused).toBe(true);
  expect(next.id).toBe(item.id);
  expect(failedAttempt(item, false).paused).toBe(true);
});
it("observes overnight quiet time", () => {
  expect([21, 22, 6, 7].map((h) => quiet("night", h))).toEqual([
    false,
    true,
    true,
    false,
  ]);
});

it("repeats an unconfirmed submission on its own under the same id", async () => {
  vi.useFakeTimers();
  const pending = failedAttempt(item, true);
  saveOfflineQueue("alpha", [pending]);
  const send = { current: vi.fn(async () => {}) };
  renderHook(() => useOutbox("alpha", false, "a", true, send));
  await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
  expect(send.current).toHaveBeenCalledWith(item.text, pending);
});
it("does not let a refused message hold up the next one", async () => {
  vi.useFakeTimers();
  const next = { ...item, id: "sub-2", text: "danach" };
  saveOfflineQueue("alpha", [failedAttempt(item, false), next]);
  const send = { current: vi.fn(async () => {}) };
  renderHook(() => useOutbox("alpha", false, "a", true, send));
  await act(async () => { await vi.advanceTimersByTimeAsync(500); });
  expect(send.current).toHaveBeenCalledTimes(1);
  expect(send.current).toHaveBeenCalledWith("danach", next);
});
it("keeps the send timer running across unrelated cross-tab storage events", async () => {
  vi.useFakeTimers();
  saveOfflineQueue("alpha", [item]);
  const send = { current: vi.fn(async () => {}) };
  renderHook(() => useOutbox("alpha", false, "a", true, send));
  act(() => {
    vi.advanceTimersByTime(250);
    window.dispatchEvent(new StorageEvent("storage", { key: "hp.option.reading" }));
  });
  await act(async () => { await vi.advanceTimersByTimeAsync(150); });
  expect(send.current).toHaveBeenCalledOnce();
});
it("reloads and isolates outbox items when switching profiles or entering a private bot", () => {
  saveOfflineQueue("alpha", [item]);
  saveOfflineQueue("beta", [{ ...item, id: "sub-2", text: "beta-msg" }]);
  const send = { current: vi.fn(async () => {}) };
  const hook = renderHook(
    ({ profile, priv }) => useOutbox(profile, priv, "a", false, send),
    { initialProps: { profile: "alpha", priv: false } },
  );
  expect(hook.result.current.items.map((i) => i.id)).toEqual(["sub-1"]);
  expect(hook.result.current.volatile).toBe(false);

  hook.rerender({ profile: "beta", priv: false });
  expect(hook.result.current.items.map((i) => i.id)).toEqual(["sub-2"]);

  hook.rerender({ profile: "secret", priv: true });
  expect(hook.result.current.items).toEqual([]);
  expect(hook.result.current.volatile).toBe(true);
});
