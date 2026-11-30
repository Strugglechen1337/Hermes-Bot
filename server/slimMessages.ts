/**
 * Hermes sends every stored message with the model's internal bookkeeping attached: encrypted reasoning
 * blobs (`codex_reasoning_items`), provider message items, raw API content and id lists. The app never shows
 * or sends them back, yet for a long chat they were most of the transfer (about 0.8 of 1.3 MB for 500
 * messages). The app's own fields (id, role, content, reasoning text, tool calls, timestamps …) stay as they are.
 */
export const HEAVY_MESSAGE_KEYS = [
  "codex_reasoning_items",
  "codex_message_items",
  "reasoning_details",
  "api_content",
  "absorbed_message_uids",
  "tool_call_uids",
] as const;

function slimMessage(msg: unknown): unknown {
  if (!msg || typeof msg !== "object" || Array.isArray(msg)) return msg;
  const out: Record<string, unknown> = { ...(msg as Record<string, unknown>) };
  for (const key of HEAVY_MESSAGE_KEYS) delete out[key];
  return out;
}

/** A copy of `holder` whose `messages` list is slimmed, or null when there is nothing to slim. */
function slimHolder(holder: unknown): Record<string, unknown> | null {
  if (!holder || typeof holder !== "object" || Array.isArray(holder)) return null;
  const obj = holder as Record<string, unknown>;
  if (!Array.isArray(obj.messages)) return null;
  return { ...obj, messages: obj.messages.map(slimMessage) };
}

/** REST body of `/api/sessions/<id>/messages`: the slimmed JSON, or null to pass the original through. */
export function slimMessagesBody(text: string): string | null {
  try {
    const parsed: unknown = JSON.parse(text);
    const slim = slimHolder(parsed);
    return slim ? JSON.stringify(slim) : null;
  } catch {
    return null;
  }
}

/** A WebSocket reply carrying a session snapshot (`result.messages`): the slimmed frame, or null. */
export function slimWsFrame(frame: Record<string, unknown> | null): string | null {
  if (!frame || !("result" in frame)) return null;
  const slim = slimHolder(frame.result);
  return slim ? JSON.stringify({ ...frame, result: slim }) : null;
}
