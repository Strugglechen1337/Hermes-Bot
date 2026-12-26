import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { loadApprovalRules, saveApprovalRules, type ApprovalRule } from "./approvalPolicy";
import * as api from "./hermesApi";
import { APPROVAL_RULES_CHANGED, changeApprovalRules, changeQuickPrompts } from "./sharedPrefs";

let server: api.ServerUiPreferences;
let online: boolean;
const rule = (id: string): ApprovalRule => ({ id, match: id, action: "allow" });

beforeEach(() => {
  online = true;
  server = {
    hiddenProfiles: [], approvalRules: [], vaultPinHash: null, quickPrompts: {}, hidePushPreview: false,
    pagesMonthlyCleanup: true, chatThemes: [], activeChatTheme: null, updatedAt: 1,
  };
  vi.spyOn(api, "fetchServerUiPreferences").mockImplementation(async () => {
    if (!online) throw new Error("offline");
    return structuredClone(server);
  });
  vi.spyOn(api, "updateServerUiPreferences").mockImplementation(async (patch) => {
    server = { ...server, ...structuredClone(patch), updatedAt: server.updatedAt + 1 };
    return structuredClone(server);
  });
});
afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

it("changes only the quick commands of one bot", async () => {
  server.quickPrompts = { lea: [{ label: "L", prompt: "l" }] };
  const [first, second] = await Promise.all([
    changeQuickPrompts("mika", (list) => [...list, { label: "A", prompt: "a" }]),
    changeQuickPrompts("mika", (list) => [...list, { label: "B", prompt: "b" }]),
  ]);
  expect(first.mika).toHaveLength(1);
  expect(second.mika.map((q) => q.label)).toEqual(["A", "B"]);
  expect(server.quickPrompts.lea).toHaveLength(1);
  await changeQuickPrompts("mika", () => []);
  expect(Object.keys(server.quickPrompts)).toEqual(["lea"]);
});

it("saves nothing when the current list cannot be loaded, and works again afterwards", async () => {
  online = false;
  await expect(changeQuickPrompts("mika", (l) => [...l, { label: "A", prompt: "a" }])).rejects.toThrow("offline");
  expect(api.updateServerUiPreferences).not.toHaveBeenCalled();
  online = true;
  await expect(changeQuickPrompts("mika", (l) => [...l, { label: "A", prompt: "a" }])).resolves.toHaveProperty("mika");
});

it("keeps rules that another device added and tells the open settings about it", async () => {
  server.approvalRules = [rule("vom-handy")];
  saveApprovalRules([]);
  const seen: string[][] = [];
  const onChange = (e: Event) => seen.push((e as CustomEvent<ApprovalRule[]>).detail.map((r) => r.id));
  window.addEventListener(APPROVAL_RULES_CHANGED, onChange);
  await changeApprovalRules((rules) => [...rules, rule("neu")]);
  window.removeEventListener(APPROVAL_RULES_CHANGED, onChange);
  expect(seen).toEqual([["neu"], ["vom-handy", "neu"]]);
  expect(server.approvalRules.map((r) => r.id)).toEqual(["vom-handy", "neu"]);
  expect(loadApprovalRules().map((r) => r.id)).toEqual(["vom-handy", "neu"]);
});

it("hands over this device's rules when the server never had any", async () => {
  server.updatedAt = 0;
  saveApprovalRules([rule("alt")]);
  await changeApprovalRules((rules) => [...rules, rule("neu")]);
  expect(server.approvalRules.map((r) => r.id)).toEqual(["alt", "neu"]);
});
