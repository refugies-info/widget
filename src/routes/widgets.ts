import { createHash } from "node:crypto";
import type { FastifyPluginAsync, FastifyReply } from "fastify";
import { z } from "zod";
import type { DispositifRepository } from "../modules/dispositif/dispositif.repository.js";
import {
  pickEnabledVisitorFilters,
  visitorFiltersQuerySchema,
} from "../modules/dispositif/dispositif.visitorFilters.js";
import { type FilterOptionsRepository } from "../modules/filterOptions/filterOptions.repository.js";
import { findFilterOptions } from "../modules/filterOptions/filterOptions.service.js";
import type { RateLimiter } from "../modules/rateLimit/rateLimiter.js";
import type { ResponseCache } from "../modules/responseCache/responseCache.js";
import type { KeywordSearch } from "../modules/search/keywordSearch.js";
import { findActiveWidgetConfig } from "../modules/widgetConfig/findActiveWidgetConfig.js";
import { toPublicWidgetConfig } from "../modules/widgetConfig/widgetConfig.presenter.js";
import type { WidgetConfigRepository } from "../modules/widgetConfig/widgetConfig.repository.js";
import type { WidgetConfig } from "../modules/widgetConfig/widgetConfig.schema.js";
import { type ClientRateLimit, replyTooManyRequests } from "./clientRateLimit.js";

const MAX_PAGE = 1000;

const localeSchema = z
  .string()
  .regex(/^[a-z]{2,3}$/)
  .default("fr");

const filterOptionsQuerySchema = z.object({ locale: localeSchema });

const dispositifsQuerySchema = visitorFiltersQuerySchema.extend({
  page: z.coerce.number().int().min(1).max(MAX_PAGE).default(1),
  locale: localeSchema,
});

export const widgetRoutes: FastifyPluginAsync<{
  widgetConfigRepository: WidgetConfigRepository;
  dispositifRepository: DispositifRepository;
  keywordSearch: KeywordSearch;
  filterOptionsRepository: FilterOptionsRepository;
  rateLimiter: RateLimiter;
  responseCache: ResponseCache;
  limitClient: ClientRateLimit;
}> = async (
  app,
  {
    widgetConfigRepository,
    dispositifRepository,
    keywordSearch,
    filterOptionsRepository,
    rateLimiter,
    responseCache,
    limitClient,
  },
) => {
  const findActiveWidget = (params: unknown) =>
    findActiveWidgetConfig(widgetConfigRepository, params);

  app.addHook("onRequest", limitClient());

  // Over the limit of the widget, a stale answer is better than none
  const loadWithinWidgetLimit = async (
    reply: FastifyReply,
    config: WidgetConfig,
    query: unknown[],
    load: () => Promise<unknown>,
  ) => {
    const decision = await rateLimiter.checkWidget(config.publicId);
    // The config is part of the key, so that a change of the widget shows at once
    const key = createHash("sha256")
      .update(JSON.stringify([config, query]))
      .digest("base64url");
    const cached = responseCache.get(key);
    if (cached && (cached.fresh || !decision.allowed)) return cached.value;
    if (!decision.allowed) return replyTooManyRequests(reply, decision.retryAfterSeconds);

    const value = await load();
    responseCache.set(key, value);
    return value;
  };

  app.get("/widgets/:publicId", async (request, reply) => {
    const config = await findActiveWidget(request.params);
    if (!config) return reply.code(404).send({ error: "Not Found" });

    // Counted, but always answered: the config is already read, and nothing shows without it
    await rateLimiter.checkWidget(config.publicId);
    return toPublicWidgetConfig(config);
  });

  app.get("/widgets/:publicId/dispositifs", async (request, reply) => {
    const config = await findActiveWidget(request.params);
    if (!config) return reply.code(404).send({ error: "Not Found" });

    const query = dispositifsQuerySchema.safeParse(request.query);
    if (!query.success) return reply.code(400).send({ error: "Bad Request" });

    const { page, locale, ...visitorQuery } = query.data;
    const { keyword, filters } = pickEnabledVisitorFilters(config, visitorQuery);
    return loadWithinWidgetLimit(
      reply,
      config,
      ["dispositifs", page, locale, keyword, filters],
      async () =>
        dispositifRepository.findDisplayedPage(config, {
          page,
          locale,
          filters,
          matchedDispositifsIds: keyword
            ? await keywordSearch.findMatchedDispositifsIds(keyword)
            : undefined,
        }),
    );
  });

  app.get("/widgets/:publicId/filters", async (request, reply) => {
    const config = await findActiveWidget(request.params);
    if (!config) return reply.code(404).send({ error: "Not Found" });

    const query = filterOptionsQuerySchema.safeParse(request.query);
    if (!query.success) return reply.code(400).send({ error: "Bad Request" });

    if (config.type !== "list") return {};
    const { locale } = query.data;
    return loadWithinWidgetLimit(reply, config, ["filters", locale], () =>
      findFilterOptions(config, locale, filterOptionsRepository),
    );
  });
};
