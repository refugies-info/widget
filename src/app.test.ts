import { ObjectId } from "mongodb";
import { describe, expect, it } from "vitest";
import { type AppDependencies, buildApp } from "./app.js";
import type {
  DispositifRepository,
  FindDisplayedPageOptions,
} from "./modules/dispositif/dispositif.repository.js";
import type { WidgetConfig } from "./modules/widgetConfig/widgetConfig.schema.js";

const activeConfig: WidgetConfig = {
  publicId: "3f1c7a52-9b4e-4d6a-8c21-5e0a7b9d4f13",
  status: "active",
  type: "list",
  authorizedDomains: ["exemple.org"],
  externalTitle: "Les fiches de Bordeaux",
  description: "Toutes les fiches utiles à Bordeaux.",
  displayDescription: true,
  filters: {},
  selectedDispositifIds: [],
  excludedDispositifIds: [],
  pageSize: 8,
  sortBy: "date",
  displayShareModule: true,
  displayFilterBar: true,
  filterBarOptions: ["keyword", "location"],
};

const emptyPage = { items: [], total: 0, page: 1, pageCount: 0 };

const buildTestApp = (overrides: Partial<AppDependencies> = {}) =>
  buildApp(
    { LOG_LEVEL: "silent" },
    {
      database: { ping: async () => true },
      widgetConfigRepository: {
        recordTraffic: async () => {},
        findByPublicId: async (publicId) =>
          publicId === activeConfig.publicId ? activeConfig : null,
      },
      dispositifRepository: { findDisplayedPage: async () => emptyPage },
      keywordSearch: { findMatchedDispositifsIds: async () => [] },
      filterOptionsRepository: { findThemes: async () => [], findLanguages: async () => [] },
      ...overrides,
    },
  );

describe("GET /health", () => {
  it("returns 200 when the database answers", async () => {
    const response = await buildTestApp().inject({ method: "GET", url: "/health" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: "ok" });
  });

  it("returns 503 when the database is down", async () => {
    const app = buildTestApp({ database: { ping: async () => false } });
    const response = await app.inject({ method: "GET", url: "/health" });
    expect(response.statusCode).toBe(503);
  });
});

describe("traffic of a widget", () => {
  const visit = async ({
    config = activeConfig,
    query = "",
    recordTraffic = async () => {},
  }: {
    config?: WidgetConfig;
    query?: string;
    recordTraffic?: () => Promise<void>;
  } = {}) => {
    const recordedIds: string[] = [];
    const app = buildTestApp({
      widgetConfigRepository: {
        findByPublicId: async () => config,
        recordTraffic: async (publicId) => {
          recordedIds.push(publicId);
          await recordTraffic();
        },
      },
    });
    const response = await app.inject({
      method: "GET",
      url: `/widgets/${config.publicId}${query}`,
    });
    return { response, recordedIds };
  };

  it("is recorded when the config of an active widget is loaded", async () => {
    const { recordedIds } = await visit();
    expect(recordedIds).toEqual([activeConfig.publicId]);
  });

  it("is not recorded for the preview of the editor", async () => {
    const { response, recordedIds } = await visit({ query: "?preview=1" });
    expect(response.statusCode).toBe(200);
    expect(recordedIds).toEqual([]);
  });

  it("is not recorded again within the hour", async () => {
    const { recordedIds } = await visit({ config: { ...activeConfig, lastTrafficAt: new Date() } });
    expect(recordedIds).toEqual([]);
  });

  it("is not recorded for a disabled widget", async () => {
    const { recordedIds } = await visit({ config: { ...activeConfig, status: "inactive" } });
    expect(recordedIds).toEqual([]);
  });

  it("does not prevent the display of the widget when it cannot be saved", async () => {
    const { response } = await visit({
      recordTraffic: async () => {
        throw new Error("not authorized on widget_config to execute command update");
      },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).not.toHaveProperty("lastTrafficAt");
  });
});

describe("GET /widgets/:publicId", () => {
  it("returns the public config of an active widget", async () => {
    const response = await buildTestApp().inject({
      method: "GET",
      url: `/widgets/${activeConfig.publicId}`,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      publicId: activeConfig.publicId,
      externalTitle: "Les fiches de Bordeaux",
      authorizedDomains: ["exemple.org"],
    });
    expect(response.json()).not.toHaveProperty("internalTitle");
  });

  it("returns only the title and the domains of a thumbnail widget", async () => {
    const thumbnailConfig: WidgetConfig = {
      publicId: "9a4d2c11-5b7e-4f3a-b8d0-1c6e2f9a7b34",
      status: "active",
      type: "thumbnail",
      authorizedDomains: ["exemple.org"],
      externalTitle: "Demander un titre de voyage",
      dispositifId: new ObjectId("6710f2a1c3d4e5f607182931"),
    };
    const app = buildTestApp({
      widgetConfigRepository: {
        recordTraffic: async () => {},
        findByPublicId: async () => thumbnailConfig,
      },
    });
    const response = await app.inject({
      method: "GET",
      url: `/widgets/${thumbnailConfig.publicId}`,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      publicId: thumbnailConfig.publicId,
      type: "thumbnail",
      authorizedDomains: ["exemple.org"],
      externalTitle: "Demander un titre de voyage",
    });
  });

  it("answers the same 404 for an unknown, an inactive and a malformed id", async () => {
    const inactive = {
      ...activeConfig,
      publicId: "7d2e9b84-1a3c-4f5e-9d60-2b8c4a1e6f07",
      status: "inactive" as const,
    };
    const app = buildTestApp({
      widgetConfigRepository: {
        recordTraffic: async () => {},
        findByPublicId: async (publicId) => (publicId === inactive.publicId ? inactive : null),
      },
    });
    const urls = [
      `/widgets/${inactive.publicId}`,
      "/widgets/00000000-0000-4000-8000-000000000000",
      "/widgets/not-a-uuid",
    ];
    const responses = await Promise.all(urls.map((url) => app.inject({ method: "GET", url })));

    for (const response of responses) {
      expect(response.statusCode).toBe(404);
      expect(response.json()).toEqual({ error: "Not Found" });
    }
  });
});

describe("GET /widgets/:publicId/filters", () => {
  const url = `/widgets/${activeConfig.publicId}/filters`;

  it("returns the values of the enabled dropdowns in the locale of the visitor", async () => {
    const themeLocales: string[] = [];
    const app = buildTestApp({
      widgetConfigRepository: {
        recordTraffic: async () => {},
        findByPublicId: async () => ({ ...activeConfig, filterBarOptions: ["theme", "location"] }),
      },
      filterOptionsRepository: {
        findThemes: async (locale) => {
          themeLocales.push(locale);
          return [{ id: "64b7f0c2a1d3e4f5a6b7c8d9", name: "Housing", color: null }];
        },
        findLanguages: async () => [],
      },
    });

    const response = await app.inject({ method: "GET", url: `${url}?locale=en` });

    expect(response.statusCode).toBe(200);
    expect(themeLocales).toEqual(["en"]);
    expect(Object.keys(response.json()).sort()).toEqual(["departments", "themes"]);
  });

  it("rejects an invalid locale", async () => {
    const response = await buildTestApp().inject({ method: "GET", url: `${url}?locale=$where` });
    expect(response.statusCode).toBe(400);
  });

  it("answers the same 404 for an unknown, an inactive and a malformed widget", async () => {
    const inactive = { ...activeConfig, status: "inactive" as const };
    const app = buildTestApp({
      widgetConfigRepository: {
        recordTraffic: async () => {},
        findByPublicId: async () => inactive,
      },
    });
    const urls = [
      url,
      "/widgets/00000000-0000-4000-8000-000000000000/filters",
      "/widgets/not-a-uuid/filters",
    ];
    const responses = await Promise.all(
      urls.map((target) => app.inject({ method: "GET", url: target })),
    );

    for (const response of responses) {
      expect(response.statusCode).toBe(404);
      expect(response.json()).toEqual({ error: "Not Found" });
    }
  });
});

describe("GET /widgets/:publicId/dispositifs", () => {
  const url = `/widgets/${activeConfig.publicId}/dispositifs`;

  it("passes the page and the locale to the repository", async () => {
    const calls: unknown[] = [];
    const dispositifRepository: DispositifRepository = {
      findDisplayedPage: async (config, options) => {
        calls.push({ publicId: config.publicId, ...options });
        return emptyPage;
      },
    };
    const response = await buildTestApp({ dispositifRepository }).inject({
      method: "GET",
      url: `${url}?page=2&locale=en`,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual(emptyPage);
    expect(calls).toEqual([
      { publicId: activeConfig.publicId, page: 2, locale: "en", filters: {} },
    ]);
  });

  it("defaults to the first page in French", async () => {
    const calls: unknown[] = [];
    const dispositifRepository: DispositifRepository = {
      findDisplayedPage: async (_config, options) => {
        calls.push(options);
        return emptyPage;
      },
    };
    await buildTestApp({ dispositifRepository }).inject({ method: "GET", url });

    expect(calls).toEqual([{ page: 1, locale: "fr", filters: {} }]);
  });

  it.each(["page=0", "page=abc", "page=100000", "locale=fr.content", "locale=$where"])(
    "rejects the query %s",
    async (query) => {
      const response = await buildTestApp().inject({ method: "GET", url: `${url}?${query}` });
      expect(response.statusCode).toBe(400);
    },
  );

  describe("visitor filters and keyword", () => {
    const themeId = "64b7f0c2a1d3e4f5a6b7c8d9";
    const searchedKeywords: string[] = [];
    const recordCalls = () => {
      const calls: FindDisplayedPageOptions[] = [];
      const dispositifRepository: DispositifRepository = {
        findDisplayedPage: async (_config, options) => {
          calls.push(options);
          return emptyPage;
        },
      };
      return { calls, dispositifRepository };
    };
    const appFor = (config: WidgetConfig, dispositifRepository: DispositifRepository) =>
      buildTestApp({
        widgetConfigRepository: {
          recordTraffic: async () => {},
          findByPublicId: async () => config,
        },
        dispositifRepository,
        keywordSearch: {
          findMatchedDispositifsIds: async (keyword) => {
            searchedKeywords.push(keyword);
            return ["b", "a"];
          },
        },
      });

    it("passes the filters allowed by the filter bar, and the ids found for the keyword", async () => {
      const { calls, dispositifRepository } = recordCalls();
      const config = {
        ...activeConfig,
        filterBarOptions: ["keyword", "location", "theme", "age"],
      } satisfies WidgetConfig;
      searchedKeywords.length = 0;

      const response = await appFor(config, dispositifRepository).inject({
        method: "GET",
        url: `${url}?search=%20logement%20&departments=Gironde&departments=Paris&themes=${themeId}&ages=-18`,
      });

      expect(response.statusCode).toBe(200);
      expect(searchedKeywords).toEqual(["logement"]);
      expect(calls[0]?.matchedDispositifsIds).toEqual(["b", "a"]);
      expect(calls[0]?.filters).toEqual({
        departments: ["Gironde", "Paris"],
        themes: [new ObjectId(themeId)],
        ages: ["-18"],
      });
    });

    it("ignores the parameters of an option that is not in the filter bar", async () => {
      const { calls, dispositifRepository } = recordCalls();
      searchedKeywords.length = 0;

      await appFor(
        { ...activeConfig, filterBarOptions: ["location"] },
        dispositifRepository,
      ).inject({ method: "GET", url: `${url}?search=logement&departments=Gironde&publics=women` });

      expect(searchedKeywords).toEqual([]);
      expect(calls[0]?.matchedDispositifsIds).toBeUndefined();
      expect(calls[0]?.filters).toEqual({ departments: ["Gironde"] });
    });

    it("ignores every parameter when the filter bar is hidden", async () => {
      const { calls, dispositifRepository } = recordCalls();
      searchedKeywords.length = 0;

      await appFor({ ...activeConfig, displayFilterBar: false }, dispositifRepository).inject({
        method: "GET",
        url: `${url}?search=logement&departments=Gironde`,
      });

      expect(searchedKeywords).toEqual([]);
      expect(calls[0]?.filters).toEqual({});
    });

    it("ignores every parameter for a thumbnail widget", async () => {
      const { calls, dispositifRepository } = recordCalls();
      const thumbnail: WidgetConfig = {
        publicId: activeConfig.publicId,
        status: "active",
        type: "thumbnail",
        authorizedDomains: [],
        externalTitle: "Une fiche",
        dispositifId: new ObjectId(),
      };
      searchedKeywords.length = 0;

      await appFor(thumbnail, dispositifRepository).inject({
        method: "GET",
        url: `${url}?search=logement&departments=Gironde`,
      });

      expect(searchedKeywords).toEqual([]);
      expect(calls[0]?.filters).toEqual({});
    });

    it.each([
      "publics=martian",
      "statuses=unknown",
      "frenchLevels=z",
      "ages=30",
      "themes=not-an-id",
      "languages=fr.content",
      "departments=",
      `search=${"a".repeat(101)}`,
      "departments=Atlantis",
      `languages=${Array.from({ length: 31 }, () => "ar").join("&languages=")}`,
    ])("rejects the query %s", async (query) => {
      const response = await buildTestApp().inject({ method: "GET", url: `${url}?${query}` });
      expect(response.statusCode).toBe(400);
    });
  });

  it("answers the same 404 for an unknown, an inactive and a malformed widget", async () => {
    const inactive = { ...activeConfig, status: "inactive" as const };
    const app = buildTestApp({
      widgetConfigRepository: {
        recordTraffic: async () => {},
        findByPublicId: async (publicId) => (publicId === inactive.publicId ? inactive : null),
      },
    });
    const urls = [
      url,
      "/widgets/00000000-0000-4000-8000-000000000000/dispositifs",
      "/widgets/not-a-uuid/dispositifs",
    ];
    const responses = await Promise.all(
      urls.map((target) => app.inject({ method: "GET", url: target })),
    );

    for (const response of responses) {
      expect(response.statusCode).toBe(404);
      expect(response.json()).toEqual({ error: "Not Found" });
    }
  });
});

describe("usage of a widget", () => {
  const thumbnailConfig: WidgetConfig = {
    publicId: "9a4d2c11-5b7e-4f3a-b8d0-1c6e2f9a7b34",
    status: "active",
    type: "thumbnail",
    authorizedDomains: ["exemple.org"],
    externalTitle: "Demander un titre de voyage",
  };
  const contentId = "6ae0836bc761b5b88786311e";

  const request = async (
    url: string,
    {
      config = activeConfig,
      trackingEnabled = true,
    }: { config?: WidgetConfig; trackingEnabled?: boolean } = {},
  ) => {
    const counted: { type: string; value: string }[] = [];
    const app = buildApp(
      {
        LOG_LEVEL: "silent",
        TRACKING_ENABLED: trackingEnabled,
        VITE_SITE_URL: "https://refugies.info",
      },
      {
        database: { ping: async () => true },
        widgetConfigRepository: {
          recordTraffic: async () => {},
          findByPublicId: async (publicId) => (publicId === config.publicId ? config : null),
        },
        dispositifRepository: { findDisplayedPage: async () => emptyPage },
        keywordSearch: { findMatchedDispositifsIds: async () => [] },
        filterOptionsRepository: { findThemes: async () => [], findLanguages: async () => [] },
        usageEventRepository: {
          increment: async (_publicId, _day, events) => {
            counted.push(...events.map(({ event, value }) => ({ type: event.name, value })));
          },
        },
      },
    );
    const response = await app.inject({ method: "GET", url });
    return { response, counted };
  };

  const listUrl = `/widgets/${activeConfig.publicId}`;

  it("counts a view with the type of the widget", async () => {
    const { counted } = await request(listUrl);
    expect(counted).toEqual([{ type: "view", value: "list" }]);
  });

  it("counts the enabled filters and the keyword of a new search", async () => {
    const { response, counted } = await request(
      `${listUrl}/dispositifs?departments=Paris&departments=Gironde&ages=-18&search=Logement`,
    );
    expect(response.statusCode).toBe(200);
    expect(counted).toEqual([
      { type: "filterApply", value: "departments:Paris" },
      { type: "filterApply", value: "departments:Gironde" },
      { type: "search", value: "logement" },
    ]);
  });

  it("counts the page of the pagination", async () => {
    const { counted } = await request(`${listUrl}/dispositifs?page=3&departments=Paris`);
    expect(counted).toEqual([{ type: "pageChange", value: "3" }]);
  });

  it("counts the language of a thumbnail", async () => {
    const { counted } = await request(
      `/widgets/${thumbnailConfig.publicId}/dispositifs?locale=ps`,
      { config: thumbnailConfig },
    );
    expect(counted).toEqual([{ type: "thumbnailLanguage", value: "ps" }]);
  });

  it("counts nothing in the preview of the editor", async () => {
    const urls = [
      `${listUrl}?preview=1`,
      `${listUrl}/dispositifs?departments=Paris&preview=1`,
      `${listUrl}/contents/dispositif/${contentId}?preview=1`,
    ];
    for (const url of urls) expect((await request(url)).counted).toEqual([]);
  });

  it("counts nothing when tracking is disabled", async () => {
    const { response, counted } = await request(`${listUrl}/dispositifs?departments=Paris`, {
      trackingEnabled: false,
    });
    expect(response.statusCode).toBe(200);
    expect(counted).toEqual([]);
  });

  it("counts a content click and redirects to the content with the widget attribution", async () => {
    const { response, counted } = await request(
      `${listUrl}/contents/demarche/${contentId}?locale=ar`,
    );
    expect(response.statusCode).toBe(302);
    expect(response.headers.location).toBe(
      `https://refugies.info/ar/procedure/${contentId}?utm_source=widget&utm_campaign=${activeConfig.publicId}`,
    );
    expect(counted).toEqual([{ type: "contentClick", value: contentId }]);
  });

  it.each([
    `${listUrl}/contents/online/${contentId}`,
    `${listUrl}/contents/dispositif/not-an-id`,
    `${listUrl}/contents/dispositif/${contentId}?locale=..`,
  ])("rejects the content link %s", async (url) => {
    const { response, counted } = await request(url);
    expect(response.statusCode).toBe(400);
    expect(counted).toEqual([]);
  });

  it("answers the same 404 for the content link of an unknown widget", async () => {
    const { response } = await request(
      `/widgets/00000000-0000-4000-8000-000000000000/contents/dispositif/${contentId}`,
    );
    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: "Not Found" });
  });
});
