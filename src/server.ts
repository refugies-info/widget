import { fileURLToPath } from "node:url";
import { Redis } from "ioredis";
import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";
import { connectDatabase } from "./db.js";
import { createErrorTracker } from "./errorTracking.js";
import { createDispositifRepository } from "./modules/dispositif/dispositif.repository.js";
import { createFilterOptionsRepository } from "./modules/filterOptions/filterOptions.repository.js";
import { createRedisRateLimitStore } from "./modules/rateLimit/rateLimitStore.js";
import { createKeywordSearch } from "./modules/search/keywordSearch.js";
import { createWidgetConfigRepository } from "./modules/widgetConfig/widgetConfig.repository.js";

const config = loadConfig();
// Before the rest, so that a failure to start is reported too
const errorTracker = createErrorTracker(config);
const database = await connectDatabase(config.MONGODB_URI);
// Fails fast rather than queuing: without an answer, the request is let through
const redis = config.REDIS_URI
  ? new Redis(config.REDIS_URI, {
      commandTimeout: 500,
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
    })
  : undefined;
const frontDirectory = fileURLToPath(new URL("../front/dist", import.meta.url));
const app = buildApp(
  { ...config, frontDirectory },
  {
    database,
    widgetConfigRepository: createWidgetConfigRepository(database.db),
    dispositifRepository: createDispositifRepository(database.db),
    keywordSearch: createKeywordSearch(config),
    filterOptionsRepository: createFilterOptionsRepository(database.db),
    rateLimitStore: redis && createRedisRateLimitStore(redis),
    errorTracker,
  },
);

redis?.on("error", (error) => app.log.warn({ error }, "[redis]"));

const shutdown = async () => {
  await app.close();
  redis?.disconnect();
  await database.close();
  await errorTracker.close();
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

await app.listen({ port: config.PORT, host: config.HOST });
