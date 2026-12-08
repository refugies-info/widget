import rateLimit from "@fastify/rate-limit";
import Fastify, { type FastifyInstance } from "fastify";
import type { Redis } from "ioredis";
import type { Config } from "./config.js";
import type { Database } from "./db.js";
import type { DispositifRepository } from "./modules/dispositif/dispositif.repository.js";
import type { FilterOptionsRepository } from "./modules/filterOptions/filterOptions.repository.js";
import { createWidgetRateLimit } from "./modules/rateLimit/widgetRateLimit.js";
import { createResponseCache, type ResponseCache } from "./modules/responseCache/responseCache.js";
import type { KeywordSearch } from "./modules/search/keywordSearch.js";
import type { UsageEventRepository } from "./modules/usageTracking/usageEvent.repository.js";
import { createUsageTracker } from "./modules/usageTracking/usageTracker.js";
import type { WidgetConfigRepository } from "./modules/widgetConfig/widgetConfig.repository.js";
import { frontRoutes } from "./routes/front.js";
import { healthRoutes } from "./routes/health.js";
import { widgetRoutes } from "./routes/widgets.js";

export interface AppDependencies {
  database: Pick<Database, "ping">;
  widgetConfigRepository: WidgetConfigRepository;
  dispositifRepository: DispositifRepository;
  keywordSearch: KeywordSearch;
  filterOptionsRepository: FilterOptionsRepository;
  redis?: Redis;
  responseCache?: ResponseCache;
  /** Without it, the usage of the widgets is not counted. */
  usageEventRepository?: UsageEventRepository;
}

type AppConfig = Pick<Config, "LOG_LEVEL"> &
  Partial<
    Pick<
      Config,
      "EDITOR_ORIGINS" | "RATE_LIMIT_WIDGET_PER_MINUTE" | "VITE_SITE_URL" | "TRACKING_ENABLED"
    >
  > & {
    frontDirectory?: string;
  };

export const buildApp = (
  config: AppConfig,
  {
    database,
    widgetConfigRepository,
    dispositifRepository,
    keywordSearch,
    filterOptionsRepository,
    redis,
    responseCache = createResponseCache(),
    usageEventRepository,
  }: AppDependencies,
): FastifyInstance => {
  const app = Fastify({ logger: { level: config.LOG_LEVEL } });
  app.register(rateLimit, {
    global: false,
    redis,
    nameSpace: "widget:rate-limit:",
    cache: 10_000,
  });
  app.register(async (routes) => {
    const limitWidget = createWidgetRateLimit(routes, config.RATE_LIMIT_WIDGET_PER_MINUTE ?? 600);
    routes.register(healthRoutes, { database });
    routes.register(widgetRoutes, {
      widgetConfigRepository,
      dispositifRepository,
      keywordSearch,
      filterOptionsRepository,
      limitWidget,
      responseCache,
      trackUsage: createUsageTracker({
        repository: usageEventRepository,
        enabled: config.TRACKING_ENABLED ?? true,
        log: app.log,
      }),
      siteUrl: config.VITE_SITE_URL ?? "https://refugies.info",
    });
    if (config.frontDirectory) {
      routes.register(frontRoutes, {
        widgetConfigRepository,
        frontDirectory: config.frontDirectory,
        editorOrigins: config.EDITOR_ORIGINS ?? [],
      });
    }
  });
  return app;
};
