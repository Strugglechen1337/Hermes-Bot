/**
 * Caches a pure text parser by its input. A chat re-renders often (every streamed chunk), but finished
 * messages keep their text, so their cards, reactions and pages need parsing only once.
 * Results are shared: callers must not mutate them. Oldest entries go first past `max`.
 */
export function memoByText<T>(fn: (text: string) => T, max = 400): (text: string) => T {
  const cache = new Map<string, T>();
  return (text: string) => {
    const hit = cache.get(text);
    if (hit !== undefined || cache.has(text)) {
      // refresh recency
      cache.delete(text);
      cache.set(text, hit as T);
      return hit as T;
    }
    const value = fn(text);
    cache.set(text, value);
    if (cache.size > max) cache.delete(cache.keys().next().value as string);
    return value;
  };
}
