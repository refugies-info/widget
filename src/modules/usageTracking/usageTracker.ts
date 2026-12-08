import type { FastifyBaseLogger } from "fastify";
import type { UsageEventRepository } from "./usageEvent.repository.js";
import type { UsageEvent } from "./usageEvents.constants.js";

/** Counts the usage of a widget without the response waiting for it, nor failing because of it. */
export type TrackUsage = (publicId: string, events: UsageEvent[]) => void;

export const createUsageTracker = ({
  repository,
  enabled,
  log,
  now = () => new Date(),
}: {
  repository: UsageEventRepository | undefined;
  enabled: boolean;
  log: FastifyBaseLogger;
  now?: () => Date;
}): TrackUsage => {
  if (!enabled || !repository) return () => {};

  return (publicId, events) => {
    const enabledEvents = events.filter(({ event }) => event.enabled);
    if (enabledEvents.length === 0) return;

    const day = now().toISOString().slice(0, 10);
    repository
      .increment(publicId, day, enabledEvents)
      .catch((error: unknown) => log.warn({ data: { publicId }, err: error }, "[trackUsage]"));
  };
};
