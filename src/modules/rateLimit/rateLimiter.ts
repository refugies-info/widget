import { hashClientIp } from "./clientIp.js";
import type { RateLimitStore } from "./rateLimitStore.js";

const WINDOW_MS = 60_000;

export interface RateLimits {
  ipPerMinute: number;
  widgetPerMinute: number;
}

export type RateLimitDecision = { allowed: true } | { allowed: false; retryAfterSeconds: number };

export const createRateLimiter = (
  store: RateLimitStore,
  limits: RateLimits,
  ipHashSecret: string,
  onStoreError: (error: unknown) => void,
) => {
  const check = async (key: string, limit: number): Promise<RateLimitDecision> => {
    try {
      const { count, resetInMs } = await store.hit(key, WINDOW_MS);
      return count <= limit
        ? { allowed: true }
        : { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil(resetInMs / 1000)) };
    } catch (error) {
      // The widgets must stay online when the store is down
      onStoreError(error);
      return { allowed: true };
    }
  };

  return {
    checkClient: (ip: string) => check(`ip:${hashClientIp(ip, ipHashSecret)}`, limits.ipPerMinute),
    checkWidget: (publicId: string) => check(`widget:${publicId}`, limits.widgetPerMinute),
  };
};

export type RateLimiter = ReturnType<typeof createRateLimiter>;
