import type { ApprovalRule } from "./approvalPolicy";
import { loadApprovalRules, saveApprovalRules } from "./approvalPolicy";
import {
  ApiError,
  fetchServerUiPreferences,
  updateServerUiPreferences,
  type QuickPromptItem,
  type ServerUiPreferences,
} from "./hermesApi";

/**
 * Quick commands, approval rules, hidden bots and chat backgrounds are lists shared by all devices, and saving
 * replaces the whole list. So every change starts from the server's current list, one after the other: a chat that
 * could not load it, or an older copy on this device, must never wipe what was added elsewhere.
 */
let queue: Promise<unknown> = Promise.resolve();
function inTurn<T>(job: () => Promise<T>): Promise<T> {
  const run = queue.then(job, job);
  queue = run.catch(() => undefined);
  return run;
}

/** Builds the change on the server's current state, and once more if another device saved in between. */
function change(build: (current: ServerUiPreferences) => Partial<ServerUiPreferences>): Promise<ServerUiPreferences> {
  return inTurn(async () => {
    for (let attempt = 1; ; attempt++) {
      const current = await fetchServerUiPreferences();
      try {
        return await updateServerUiPreferences(build(current), current.updatedAt);
      } catch (err) {
        if (attempt >= 6 || !(err instanceof ApiError) || err.code !== "preferences_changed") throw err;
      }
    }
  });
}

/** Changes the quick commands of one bot and returns everybody's. Rejects (nothing saved) without a connection. */
export async function changeQuickPrompts(
  bot: string,
  edit: (list: QuickPromptItem[]) => QuickPromptItem[]
): Promise<Record<string, QuickPromptItem[]>> {
  const saved = await change(({ quickPrompts }) => {
    const all = { ...quickPrompts, [bot]: edit(quickPrompts[bot] ?? []) };
    if (all[bot].length === 0) delete all[bot];
    return { quickPrompts: all };
  });
  return saved.quickPrompts;
}

/** Changes which bots are hidden and returns the list for all devices. */
export async function changeHiddenProfiles(edit: (names: string[]) => string[]): Promise<string[]> {
  return (await change((current) => ({ hiddenProfiles: edit(current.hiddenProfiles) }))).hiddenProfiles;
}

/** Changes the saved chat backgrounds and returns the list for all devices. */
export async function changeChatThemes(
  edit: (themes: ServerUiPreferences["chatThemes"]) => ServerUiPreferences["chatThemes"]
): Promise<ServerUiPreferences["chatThemes"]> {
  return (await change((current) => ({ chatThemes: edit(current.chatThemes) }))).chatThemes;
}

/** Window event: the approval rules changed; `detail` is the new list. */
export const APPROVAL_RULES_CHANGED = "hp:approval-rules";

function applyRulesHere(rules: ApprovalRule[]): void {
  saveApprovalRules(rules);
  window.dispatchEvent(new CustomEvent(APPROVAL_RULES_CHANGED, { detail: rules }));
}

/** Changes the approval rules: at once on this device, then on the server for all devices. */
export async function changeApprovalRules(edit: (rules: ApprovalRule[]) => ApprovalRule[]): Promise<void> {
  applyRulesHere(edit(loadApprovalRules()));
  const saved = await change((current) => ({
    // Nothing was ever saved there: what this device knows is the only list.
    approvalRules: current.updatedAt > 0 ? edit(current.approvalRules) : loadApprovalRules(),
  }));
  applyRulesHere(saved.approvalRules);
}
