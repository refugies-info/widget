import type { Db } from "mongodb";
import { buildTrafficUpdate, startsActivityPeriod } from "./traffic.js";
import { type WidgetConfig, widgetConfigSchema } from "./widgetConfig.schema.js";

export interface WidgetConfigRepository {
  findByPublicId: (publicId: string) => Promise<WidgetConfig | null>;
  recordTraffic: (publicId: string, now: Date) => Promise<void>;
}

export const createWidgetConfigRepository = (db: Db): WidgetConfigRepository => ({
  findByPublicId: async (publicId) => {
    const document = await db.collection("widget_config").findOne({ publicId });
    return document ? widgetConfigSchema.parse(document) : null;
  },
  recordTraffic: async (publicId, now) => {
    const { filter, update } = buildTrafficUpdate(publicId, now);
    const previous = await db.collection("widget_config").findOneAndUpdate(filter, update, {
      returnDocument: "before",
      projection: { lastTrafficAt: 1 },
    });
    if (!previous || !startsActivityPeriod(previous.lastTrafficAt, now)) return;

    await db.collection("widget_activity_logs").insertOne({
      widgetId: previous._id,
      action: "traffic_detected",
      payload: previous.lastTrafficAt ? { previousTrafficAt: previous.lastTrafficAt } : {},
      createdAt: now,
    });
  },
});
