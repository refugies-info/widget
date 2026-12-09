import type { FastifyBaseLogger } from "fastify";
import { ObjectId } from "mongodb";
import { describe, expect, it } from "vitest";
import type { UsageEventRepository } from "./usageEvent.repository.js";
import { USAGE_EVENTS, type UsageEvent } from "./usageEvents.constants.js";
import { listRequestEvents, normalizeSearchKeyword } from "./usageEvents.js";
import { createUsageTracker } from "./usageTracker.js";

describe("normalizeSearchKeyword", () => {
  it("lowercases, trims and collapses the spaces", () => {
    expect(normalizeSearchKeyword("  Cours  de FRANÇAIS ")).toBe("cours de français");
  });

  it("cuts a long keyword", () => {
    expect(normalizeSearchKeyword("a".repeat(80))).toHaveLength(50);
  });

  it.each(["06 12 34 56 78", "jean.dupont@mail.fr", "dossier 2026", "   "])(
    "does not keep %j",
    (keyword) => {
      expect(normalizeSearchKeyword(keyword)).toBeNull();
    },
  );
});

describe("listRequestEvents", () => {
  const theme = new ObjectId("6710f2a1c3d4e5f607182931");

  it("counts each selected value and the keyword of a new search", () => {
    expect(
      listRequestEvents(1, {
        keyword: "Logement",
        filters: { departments: ["Paris", "Gironde"], themes: [theme] },
      }),
    ).toEqual([
      { event: USAGE_EVENTS.FILTER_APPLY, value: "departments:Paris" },
      { event: USAGE_EVENTS.FILTER_APPLY, value: "departments:Gironde" },
      { event: USAGE_EVENTS.FILTER_APPLY, value: "themes:6710f2a1c3d4e5f607182931" },
      { event: USAGE_EVENTS.SEARCH, value: "logement" },
    ]);
  });

  it("counts only the page on the next pages", () => {
    expect(
      listRequestEvents(3, { keyword: "logement", filters: { departments: ["Paris"] } }),
    ).toEqual([{ event: USAGE_EVENTS.PAGE_CHANGE, value: "3" }]);
  });

  it("drops a keyword that may hold personal data", () => {
    expect(listRequestEvents(1, { keyword: "0612345678", filters: {} })).toEqual([]);
  });
});

describe("createUsageTracker", () => {
  const warnings: unknown[] = [];
  const log = { warn: (...args: unknown[]) => warnings.push(args) } as unknown as FastifyBaseLogger;
  const now = () => new Date("2026-12-07T23:30:00.000Z");

  const track = (events: UsageEvent[], options: { enabled?: boolean; fail?: boolean } = {}) => {
    const calls: { publicId: string; day: string; events: UsageEvent[] }[] = [];
    const repository: UsageEventRepository = {
      increment: async (publicId, day, written) => {
        calls.push({ publicId, day, events: written });
        if (options.fail) throw new Error("not authorized on widget_events");
      },
    };
    createUsageTracker({ repository, enabled: options.enabled ?? true, log, now })("abc", events);
    return calls;
  };

  const pageTwo = { event: USAGE_EVENTS.PAGE_CHANGE, value: "2" };

  it("writes the events of the day (UTC)", () => {
    expect(track([pageTwo])).toEqual([{ publicId: "abc", day: "2026-12-07", events: [pageTwo] }]);
  });

  it("does not write an event switched off in the list", () => {
    const disabled = { event: { name: "pageChange", enabled: false }, value: "2" };
    expect(track([disabled])).toEqual([]);
    expect(track([disabled, pageTwo])[0]?.events).toEqual([pageTwo]);
  });

  it("writes nothing when tracking is disabled", () => {
    expect(track([pageTwo], { enabled: false })).toEqual([]);
  });

  it("does not throw when the write fails", async () => {
    expect(() => track([pageTwo], { fail: true })).not.toThrow();
    await new Promise((resolve) => setImmediate(resolve));
    expect(warnings).toHaveLength(1);
  });
});
