import type { Db } from "mongodb";
import { describe, expect, it, vi } from "vitest";
import { buildTrafficUpdate, shouldRecordTraffic, startsActivityPeriod } from "./traffic.js";
import { createWidgetConfigRepository } from "./widgetConfig.repository.js";

const now = new Date("2026-11-26T12:00:00.000Z");

describe("shouldRecordTraffic", () => {
  it("records the first visit", () => {
    expect(shouldRecordTraffic(undefined, now)).toBe(true);
  });

  it("records one visit per hour at most", () => {
    expect(shouldRecordTraffic(new Date("2026-11-26T11:00:01.000Z"), now)).toBe(false);
    expect(shouldRecordTraffic(new Date("2026-11-26T11:00:00.000Z"), now)).toBe(true);
  });
});

describe("buildTrafficUpdate", () => {
  const { filter, update } = buildTrafficUpdate("abc", now);

  it("only writes on an active widget without recent traffic", () => {
    expect(filter).toEqual({
      publicId: "abc",
      status: "active",
      $or: [
        { lastTrafficAt: null },
        { lastTrafficAt: { $lte: new Date("2026-11-26T11:00:00.000Z") } },
      ],
    });
  });

  it("only writes the two dates of the traffic", () => {
    expect(Object.keys(update[0]?.$set ?? {})).toEqual(["activeSinceAt", "lastTrafficAt"]);
  });

  it("keeps the start of the period unless the last traffic is 3 days old or more", () => {
    expect(update[0]?.$set.activeSinceAt.$cond).toEqual({
      if: { $gt: ["$lastTrafficAt", new Date("2026-11-23T12:00:00.000Z")] },
      then: { $ifNull: ["$activeSinceAt", "$lastTrafficAt"] },
      else: now,
    });
  });
});

describe("startsActivityPeriod", () => {
  it("starts on the first visit and after 3 days without traffic", () => {
    expect(startsActivityPeriod(undefined, now)).toBe(true);
    expect(startsActivityPeriod(new Date("2026-11-23T12:00:00.000Z"), now)).toBe(true);
    expect(startsActivityPeriod(new Date("2026-11-23T12:00:00.001Z"), now)).toBe(false);
  });
});

describe("recordTraffic", () => {
  const record = async (previous: { _id: string; lastTrafficAt?: Date } | null) => {
    const insertOne = vi.fn();
    const collections: Record<string, object> = {
      widget_config: { findOneAndUpdate: async () => previous },
      widget_activity_logs: { insertOne },
    };
    const db = { collection: (name: string) => collections[name] } as unknown as Db;
    await createWidgetConfigRepository(db).recordTraffic("abc", now);
    return insertOne;
  };

  it("logs the first traffic of a widget", async () => {
    expect(await record({ _id: "w1" })).toHaveBeenCalledExactlyOnceWith({
      widgetId: "w1",
      action: "traffic_detected",
      payload: {},
      createdAt: now,
    });
  });

  it("logs the return of the traffic with the date of the previous one", async () => {
    const lastTrafficAt = new Date("2026-11-20T12:00:00.000Z");
    expect(await record({ _id: "w1", lastTrafficAt })).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ payload: { previousTrafficAt: lastTrafficAt } }),
    );
  });

  it("logs nothing during an activity period, or when another visit was recorded first", async () => {
    const lastTrafficAt = new Date("2026-11-26T10:00:00.000Z");
    expect(await record({ _id: "w1", lastTrafficAt })).not.toHaveBeenCalled();
    expect(await record(null)).not.toHaveBeenCalled();
  });
});
