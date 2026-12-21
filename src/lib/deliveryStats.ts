type Stat = { ms: number; ok: boolean };
const recent: Stat[] = [];
export function recordDelivery(ms: number, ok: boolean) {
  recent.push({ ms, ok });
  if (recent.length > 100) recent.shift();
}
const durations: number[] = [];
export function recordReply(ms: number) {
  durations.push(ms);
  if (durations.length > 100) durations.shift();
}
export function deliveryStats() {
  const successes = recent.filter((s) => s.ok);
  return {
    reply: durations.length
      ? (
          durations.reduce((a, b) => a + b, 0) /
          durations.length /
          1000
        ).toFixed(1)
      : null,
    total: recent.length,
    failed: recent.length - successes.length,
    mean: successes.length
      ? Math.round(
          successes.reduce((sum, s) => sum + s.ms, 0) / successes.length,
        )
      : null,
  };
}
