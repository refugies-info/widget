import type { Db } from "mongodb";
import type { UsageEvent } from "./usageEvents.constants.js";

export interface UsageEventRepository {
  increment: (publicId: string, day: string, events: UsageEvent[]) => Promise<void>;
}

export const createUsageEventRepository = (db: Db): UsageEventRepository => ({
  increment: async (publicId, day, events) => {
    // One upsert per distinct counter: a repeated value must not race with itself
    const counts = new Map<string, { type: string; value: string; count: number }>();
    for (const { event, value } of events) {
      const key = `${event.name}\u0000${value}`;
      const counter = counts.get(key) ?? { type: event.name, value, count: 0 };
      counter.count += 1;
      counts.set(key, counter);
    }

    await db.collection("widget_events").bulkWrite(
      [...counts.values()].map(({ type, value, count }) => ({
        updateOne: {
          filter: { publicId, day, type, value },
          update: { $inc: { count } },
          upsert: true,
        },
      })),
      { ordered: false },
    );
  },
});
