import { describe, expect, it } from "vitest";
import { type AppDependencies, buildApp } from "../app.js";
import { createResponseCache } from "../modules/responseCache/responseCache.js";
import type { WidgetConfig } from "../modules/widgetConfig/widgetConfig.schema.js";

const publicId = "3f1c7a52-9b4e-4d6a-8c21-5e0a7b9d4f13";

const config: WidgetConfig = {
  publicId,
  status: "active",
  type: "list",
  authorizedDomains: [],
  externalTitle: "Les fiches",
  displayDescription: false,
  filters: {},
  selectedDispositifIds: [],
  excludedDispositifIds: [],
  pageSize: 8,
  sortBy: "date",
  displayShareModule: false,
  displayFilterBar: false,
  filterBarOptions: [],
};

const buildLimitedApp = (maxPerMinute = 1000, overrides: Partial<AppDependencies> = {}) => {
  const calls = { config: 0, contents: 0 };
  let currentConfig = config as WidgetConfig;
  const app = buildApp(
    {
      LOG_LEVEL: "silent",
      RATE_LIMIT_WIDGET_PER_MINUTE: maxPerMinute,
    },
    {
      database: { ping: async () => true },
      widgetConfigRepository: {
        findByPublicId: async () => {
          calls.config += 1;
          return currentConfig;
        },
        recordTraffic: async () => {},
      },
      dispositifRepository: {
        findDisplayedPage: async (_config, { page }) => {
          calls.contents += 1;
          return { items: [], total: calls.contents, page, pageCount: 3 };
        },
      },
      keywordSearch: { findMatchedDispositifsIds: async () => [] },
      filterOptionsRepository: { findThemes: async () => [], findLanguages: async () => [] },
      ...overrides,
    },
  );
  const get = (url: string) => app.inject({ method: "GET", url });
  const changeConfig = (changes: Partial<WidgetConfig>) => {
    currentConfig = { ...currentConfig, ...changes } as WidgetConfig;
  };
  return { get, calls, changeConfig };
};

const contentsUrl = (page = 1) => `/widgets/${publicId}/dispositifs?page=${page}`;

describe("when Redis is down", () => {
  it("lets the requests through", async () => {
    // The plugin declares its commands on the client, then calls them with a callback
    const redis = {
      rateLimit: (...args: unknown[]) => {
        const callback = args.at(-1) as (error: Error) => void;
        callback(new Error("down"));
      },
      rateLimitRead: () => {},
      rateLimitDecr: () => {},
    };
    const { get } = buildLimitedApp(1, { redis: redis as never });
    await get(contentsUrl(1));

    expect((await get(contentsUrl(2))).statusCode).toBe(200);
  });
});

describe("limit per widget and cache", () => {
  it("does not count the unknown widgets", async () => {
    const { get } = buildLimitedApp(1, {
      widgetConfigRepository: {
        findByPublicId: async () => null,
        recordTraffic: async () => {},
      },
    });
    await get(contentsUrl());

    expect((await get(contentsUrl())).statusCode).toBe(404);
  });

  it("serves a content once and then from the cache", async () => {
    const { get, calls } = buildLimitedApp();
    await get(contentsUrl());
    await get(contentsUrl());

    expect(calls.contents).toBe(1);
  });

  it("reads again as soon as the widget changes", async () => {
    const { get, calls, changeConfig } = buildLimitedApp();
    await get(contentsUrl());
    changeConfig({ externalTitle: "Un autre titre" });
    await get(contentsUrl());

    expect(calls.contents).toBe(2);
  });

  it("keeps the cache when only the traffic date changes", async () => {
    const { get, calls, changeConfig } = buildLimitedApp();
    await get(contentsUrl());
    changeConfig({ lastTrafficAt: new Date() });
    await get(contentsUrl());

    expect(calls.contents).toBe(1);
  });

  it("stops serving the cache of a disabled widget", async () => {
    const { get, changeConfig } = buildLimitedApp(1);
    await get(contentsUrl());
    changeConfig({ status: "inactive" });

    expect((await get(contentsUrl())).statusCode).toBe(404);
  });

  it("over the limit, serves a stale answer, or else a 429", async () => {
    let time = 0;
    const { get, calls } = buildLimitedApp(1, { responseCache: createResponseCache(() => time) });
    await get(contentsUrl(1));
    time = 120_000;
    const stale = await get(contentsUrl(1));
    const uncached = await get(contentsUrl(2));

    expect(stale.statusCode).toBe(200);
    expect(uncached.statusCode).toBe(429);
    expect(Number(uncached.headers["retry-after"])).toBeGreaterThan(0);
    expect(calls.contents).toBe(1);
  });

  it("still answers the config over the limit of the widget", async () => {
    const { get } = buildLimitedApp(1);
    await get(`/widgets/${publicId}`);

    expect((await get(`/widgets/${publicId}`)).statusCode).toBe(200);
  });
});
