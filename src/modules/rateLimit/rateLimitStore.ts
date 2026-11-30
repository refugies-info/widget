import type { Redis } from "ioredis";

export interface RateLimitHit {
  count: number;
  resetInMs: number;
}

export interface RateLimitStore {
  /** Counts a request in the fixed window of the key, which starts with its first request. */
  hit: (key: string, windowMs: number) => Promise<RateLimitHit>;
}

const SWEEP_INTERVAL_MS = 60_000;

/** One count per instance: for the local server, or while no Redis is configured. */
export const createMemoryRateLimitStore = (now: () => number = Date.now): RateLimitStore => {
  const windows = new Map<string, { count: number; endsAt: number }>();
  let sweptAt = now();

  const sweep = (time: number) => {
    if (time - sweptAt < SWEEP_INTERVAL_MS) return;
    sweptAt = time;
    for (const [key, window] of windows) {
      if (window.endsAt <= time) windows.delete(key);
    }
  };

  return {
    hit: async (key, windowMs) => {
      const time = now();
      sweep(time);
      const current = windows.get(key);
      const window =
        current && current.endsAt > time ? current : { count: 0, endsAt: time + windowMs };
      window.count += 1;
      windows.set(key, window);
      return { count: window.count, resetInMs: window.endsAt - time };
    },
  };
};

const KEY_PREFIX = "widget:rate-limit:";

/** The count is shared by all the instances of the service. */
export const createRedisRateLimitStore = (redis: Pick<Redis, "multi">): RateLimitStore => ({
  hit: async (key, windowMs) => {
    const redisKey = `${KEY_PREFIX}${key}`;
    const results = await redis
      .multi()
      .set(redisKey, 0, "PX", windowMs, "NX")
      .incr(redisKey)
      .pttl(redisKey)
      .exec();
    if (!results) throw new Error("The Redis transaction was aborted");

    const failure = results.find(([error]) => error)?.[0];
    if (failure) throw failure;
    return { count: Number(results[1]?.[1]), resetInMs: Number(results[2]?.[1]) };
  },
});
