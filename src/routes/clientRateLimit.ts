import type { FastifyReply, FastifyRequest } from "fastify";
import { readClientIp } from "../modules/rateLimit/clientIp.js";
import type { RateLimiter } from "../modules/rateLimit/rateLimiter.js";

export const replyTooManyRequests = (reply: FastifyReply, retryAfterSeconds: number) =>
  reply.code(429).header("Retry-After", retryAfterSeconds).send({ error: "Too Many Requests" });

/** Runs before anything is read: a rejected request neither costs a query nor uses a widget quota. */
export const createClientRateLimit =
  (rateLimiter: RateLimiter, trustedProxyHops: number) =>
  (replyRejected: typeof replyTooManyRequests = replyTooManyRequests) =>
  async (request: FastifyRequest, reply: FastifyReply) => {
    const ip = readClientIp(
      request.headers["x-forwarded-for"],
      request.socket.remoteAddress ?? request.ip,
      trustedProxyHops,
    );
    const decision = await rateLimiter.checkClient(ip);
    if (!decision.allowed) return replyRejected(reply, decision.retryAfterSeconds);
  };

export type ClientRateLimit = ReturnType<typeof createClientRateLimit>;
