/**
 * Hermes sends a preview of every saved messaging credential ("«redacted:abcd...wxyz»"), passwords included.
 * The app only ever says whether a value is set, so the previews never leave the server.
 * Returns null when there is nothing to change (or the body is not what we expect).
 */
export function dropCredentialPreviews(body: string): string | null {
  if (!body.includes('"redacted_value"')) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return null;
  }
  return JSON.stringify(parsed, (key, value) => (key === "redacted_value" ? null : value));
}
