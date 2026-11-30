import { randomBytes } from "node:crypto";
import Fastify, { type FastifyInstance } from "fastify";
import type { Config } from "./config.js";
import type { Database } from "./db.js";
import { disabledErrorTracker, type ErrorTracker } from "./errorTracking.js";
import type { DispositifRepository } from "./modules/dispositif/dispositif.repository.js";
import type { FilterOptionsRepository } from "./modules/filterOptions/filterOptions.repository.js";
import { createRateLimiter } from "./modules/rateLimit/rateLimiter.js";
import {
  createMemoryRateLimitStore,
  type RateLimitStore,
} from "./modules/rateLimit/rateLimitStore.js";
import { createResponseCache, type ResponseCache } from "./modules/responseCache/responseCache.js";
import type { KeywordSearch } from "./modules/search/keywordSearch.js";
import type { WidgetConfigRepository } from "./modules/widgetConfig/widgetConfig.repository.js";
import { createClientRateLimit } from "./routes/clientRateLimit.js";
import { frontRoutes } from "./routes/front.js";
import { healthRoutes } from "./routes/health.js";
import { widgetRoutes } from "./routes/widgets.js";

export interface AppDependencies {
  database: Pick<Database, "ping">;
  widgetConfigRepository: WidgetConfigRepository;
  dispositifRepository: DispositifRepository;
  keywordSearch: KeywordSearch;
  filterOptionsRepository: FilterOptionsRepository;
  rateLimitStore?: RateLimitStore;
  responseCache?: ResponseCache;
  errorTracker?: ErrorTracker;
}

type AppConfig = Pick<Config, "LOG_LEVEL"> &
  Partial<
    Pick<
      Config,
      | "EDITOR_ORIGINS"
      | "RATE_LIMIT_SECRET"
      | "RATE_LIMIT_IP_PER_MINUTE"
      | "RATE_LIMIT_WIDGET_PER_MINUTE"
      | "TRUSTED_PROXY_HOPS"
    >
  > & { frontDirectory?: string };

export const buildApp = (
  config: AppConfig,
  {
    database,
    widgetConfigRepository,
    dispositifRepository,
    keywordSearch,
    filterOptionsRepository,
    rateLimitStore = createMemoryRateLimitStore(),
    responseCache = createResponseCache(),
    errorTracker = disabledErrorTracker,
  }: AppDependencies,
): FastifyInstance => {
  const app = Fastify({ logger: { level: config.LOG_LEVEL } });
  app.addHook("onError", async (request, _reply, error) => {
    // The route, not the URL: its query holds what the visitor searched for
    if ((error.statusCode ?? 500) >= 500)
      errorTracker.captureError(error, request.routeOptions.url);
  });
  const rateLimiter = createRateLimiter(
    rateLimitStore,
    {
      ipPerMinute: config.RATE_LIMIT_IP_PER_MINUTE ?? 300,
      widgetPerMinute: config.RATE_LIMIT_WIDGET_PER_MINUTE ?? 600,
    },
    config.RATE_LIMIT_SECRET ?? randomBytes(32).toString("hex"),
    (error) => app.log.warn({ error }, "[rateLimit]"),
  );
  const limitClient = createClientRateLimit(rateLimiter, config.TRUSTED_PROXY_HOPS ?? 0);
  app.register(healthRoutes, { database });
  app.register(widgetRoutes, {
    widgetConfigRepository,
    dispositifRepository,
    keywordSearch,
    filterOptionsRepository,
    rateLimiter,
    responseCache,
    limitClient,
  });
  if (config.frontDirectory) {
    app.register(frontRoutes, {
      widgetConfigRepository,
      frontDirectory: config.frontDirectory,
      editorOrigins: config.EDITOR_ORIGINS ?? [],
      limitClient,
    });
  }
  return app;
};
