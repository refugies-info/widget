import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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

const buildLimitedApp = (
  limits: { ip?: number; widget?: number; hops?: number },
  overrides: Partial<AppDependencies> = {},
  frontDirectory?: string,
) => {
  const calls = { config: 0, contents: 0 };
  let currentConfig = config as WidgetConfig;
  const app = buildApp(
    {
      LOG_LEVEL: "silent",
      frontDirectory,
      RATE_LIMIT_IP_PER_MINUTE: limits.ip ?? 1000,
      RATE_LIMIT_WIDGET_PER_MINUTE: limits.widget ?? 1000,
      TRUSTED_PROXY_HOPS: limits.hops ?? 0,
    },
    {
      database: { ping: async () => true },
      widgetConfigRepository: {
        findByPublicId: async () => {
          calls.config += 1;
          return currentConfig;
        },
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
  const get = (url: string, headers?: Record<string, string>) =>
    app.inject({ method: "GET", url, headers });
  const changeConfig = (changes: Partial<WidgetConfig>) => {
    currentConfig = { ...currentConfig, ...changes } as WidgetConfig;
  };
  return { get, calls, changeConfig };
};

const contentsUrl = (page = 1) => `/widgets/${publicId}/dispositifs?page=${page}`;

describe("limit per client", () => {
  it("answers 429 with Retry-After without reading the database", async () => {
    const { get, calls } = buildLimitedApp({ ip: 1 });
    await get(`/widgets/${publicId}`);
    const response = await get(`/widgets/${publicId}`);

    expect(response.statusCode).toBe(429);
    expect(Number(response.headers["retry-after"])).toBeGreaterThan(0);
    expect(calls.config).toBe(1);
  });

  it("does not let a client escape by writing X-Forwarded-For itself", async () => {
    const { get } = buildLimitedApp({ ip: 1, hops: 1 });
    await get(`/widgets/${publicId}`, { "x-forwarded-for": "9.9.9.1, 1.1.1.1" });
    const same = await get(`/widgets/${publicId}`, { "x-forwarded-for": "9.9.9.2, 1.1.1.1" });
    const other = await get(`/widgets/${publicId}`, { "x-forwarded-for": "2.2.2.2" });

    expect(same.statusCode).toBe(429);
    expect(other.statusCode).toBe(200);
  });

  it("does not use the quota of the widget with the requests it rejects", async () => {
    const { get } = buildLimitedApp({ ip: 1, widget: 2, hops: 1 });
    const from = (ip: string, page: number) => get(contentsUrl(page), { "x-forwarded-for": ip });
    await from("1.1.1.1", 1);
    await from("1.1.1.1", 2);
    await from("1.1.1.1", 2);

    expect((await from("2.2.2.2", 3)).statusCode).toBe(200);
  });

  it("shows a readable page, without the front, when the iframe page is rejected", async () => {
    const { get } = buildLimitedApp({ ip: 1 }, {}, mkdtempSync(join(tmpdir(), "widget-front-")));
    await get(`/widgets/${publicId}`);
    const response = await get(`/w/${publicId}`);

    expect(response.statusCode).toBe(429);
    expect(response.headers["content-type"]).toContain("text/html");
    expect(response.body).toContain("Réessayer");
    expect(response.body).not.toContain("<script");
  });

  it("leaves the health check alone", async () => {
    const { get } = buildLimitedApp({ ip: 1 });
    await get("/health");
    expect((await get("/health")).statusCode).toBe(200);
  });
});

describe("limit per widget and cache", () => {
  it("serves a content once and then from the cache", async () => {
    const { get, calls } = buildLimitedApp({});
    await get(contentsUrl());
    await get(contentsUrl());

    expect(calls.contents).toBe(1);
  });

  it("reads again as soon as the widget changes", async () => {
    const { get, calls, changeConfig } = buildLimitedApp({});
    await get(contentsUrl());
    changeConfig({ externalTitle: "Un autre titre" });
    await get(contentsUrl());

    expect(calls.contents).toBe(2);
  });

  it("stops serving the cache of a disabled widget", async () => {
    const { get, changeConfig } = buildLimitedApp({ widget: 1 });
    await get(contentsUrl());
    changeConfig({ status: "inactive" });

    expect((await get(contentsUrl())).statusCode).toBe(404);
  });

  it("over the limit, serves a stale answer, or else a 429", async () => {
    let time = 0;
    const { get, calls } = buildLimitedApp(
      { widget: 1 },
      { responseCache: createResponseCache(() => time) },
    );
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
    const { get } = buildLimitedApp({ widget: 1 });
    await get(`/widgets/${publicId}`);

    expect((await get(`/widgets/${publicId}`)).statusCode).toBe(200);
  });
});
