import type { ApprovalRule } from "./approvalPolicy";
import { loadApprovalRules, saveApprovalRules } from "./approvalPolicy";
import { fetchServerUiPreferences, updateServerUiPreferences, type QuickPromptItem } from "./hermesApi";

/**
 * Quick commands and approval rules are kept as one list for all bots and devices, and saving replaces the
 * whole list. So every change starts from the server's current list, one after the other: a chat that could not
 * load it, or an older copy on this device, must never wipe what was added elsewhere.
 */
let queue: Promise<unknown> = Promise.resolve();
function inTurn<T>(job: () => Promise<T>): Promise<T> {
  const run = queue.then(job, job);
  queue = run.catch(() => undefined);
  return run;
}

/** Changes the quick commands of one bot and returns everybody's. Rejects (nothing saved) without a connection. */
export function changeQuickPrompts(
  bot: string,
  change: (list: QuickPromptItem[]) => QuickPromptItem[]
): Promise<Record<string, QuickPromptItem[]>> {
  return inTurn(async () => {
    const { quickPrompts } = await fetchServerUiPreferences();
    const all = { ...quickPrompts, [bot]: change(quickPrompts[bot] ?? []) };
    if (all[bot].length === 0) delete all[bot];
    return (await updateServerUiPreferences({ quickPrompts: all })).quickPrompts;
  });
}

/** Window event: the approval rules changed; `detail` is the new list. */
export const APPROVAL_RULES_CHANGED = "hp:approval-rules";

function applyRulesHere(rules: ApprovalRule[]): void {
  saveApprovalRules(rules);
  window.dispatchEvent(new CustomEvent(APPROVAL_RULES_CHANGED, { detail: rules }));
}

/** Changes the approval rules: at once on this device, then on the server for all devices. */
export async function changeApprovalRules(change: (rules: ApprovalRule[]) => ApprovalRule[]): Promise<void> {
  applyRulesHere(change(loadApprovalRules()));
  await inTurn(async () => {
    const prefs = await fetchServerUiPreferences();
    // Nothing was ever saved there: what this device knows is the only list.
    const next = prefs.updatedAt > 0 ? change(prefs.approvalRules) : loadApprovalRules();
    await updateServerUiPreferences({ approvalRules: next });
    applyRulesHere(next);
  });
}
