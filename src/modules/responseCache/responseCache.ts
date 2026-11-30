const FRESH_MS = 60_000;
const STALE_MS = 10 * FRESH_MS;
const MAX_ENTRIES = 500;

/**
 * In the memory of the instance. A fresh entry spares the database; a stale one is only meant to be
 * served instead of a 429.
 */
export const createResponseCache = (now: () => number = Date.now, maxEntries = MAX_ENTRIES) => {
  const entries = new Map<string, { value: unknown; storedAt: number }>();

  return {
    get: (key: string) => {
      const entry = entries.get(key);
      if (!entry) return undefined;

      const age = now() - entry.storedAt;
      if (age >= STALE_MS) {
        entries.delete(key);
        return undefined;
      }
      return { value: entry.value, fresh: age < FRESH_MS };
    },
    set: (key: string, value: unknown) => {
      entries.delete(key);
      entries.set(key, { value, storedAt: now() });
      // A Map iterates in insertion order: the first key is the oldest entry
      const [oldestKey] = entries.keys();
      if (entries.size > maxEntries && oldestKey !== undefined) entries.delete(oldestKey);
    },
  };
};

export type ResponseCache = ReturnType<typeof createResponseCache>;
