import type { FastifyInstance, FastifyRequest } from "fastify";

const TIME_WINDOW_MS = 60_000;

export type RateLimitDecision = { allowed: true } | { allowed: false; retryAfterSeconds: number };

/** Needs `@fastify/rate-limit` to be registered. */
export const createWidgetRateLimit = (app: FastifyInstance, maxPerMinute: number) => {
  const limit = app.createRateLimit({
    max: maxPerMinute,
    timeWindow: TIME_WINDOW_MS,
    keyGenerator: (request) => (request.params as { publicId: string }).publicId,
  });

  return async (request: FastifyRequest): Promise<RateLimitDecision> => {
    try {
      const result = await limit(request);
      return result.isAllowed || !result.isExceeded
        ? { allowed: true }
        : { allowed: false, retryAfterSeconds: Math.max(1, result.ttlInSeconds) };
    } catch (error) {
      app.log.warn({ error }, "[widgetRateLimit]");
      return { allowed: true };
    }
  };
};

export type WidgetRateLimit = ReturnType<typeof createWidgetRateLimit>;
