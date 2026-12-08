import { createHash } from "node:crypto";
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { buildContentUrl, CONTENT_TYPES } from "../modules/contentLink/contentUrl.js";
import type { DispositifRepository } from "../modules/dispositif/dispositif.repository.js";
import {
  pickEnabledVisitorFilters,
  visitorFiltersQuerySchema,
} from "../modules/dispositif/dispositif.visitorFilters.js";
import { type FilterOptionsRepository } from "../modules/filterOptions/filterOptions.repository.js";
import { findFilterOptions } from "../modules/filterOptions/filterOptions.service.js";
import type { WidgetRateLimit } from "../modules/rateLimit/widgetRateLimit.js";
import type { ResponseCache } from "../modules/responseCache/responseCache.js";
import type { KeywordSearch } from "../modules/search/keywordSearch.js";
import { USAGE_EVENTS } from "../modules/usageTracking/usageEvents.constants.js";
import { listRequestEvents } from "../modules/usageTracking/usageEvents.js";
import type { TrackUsage } from "../modules/usageTracking/usageTracker.js";
import { findActiveWidgetConfig } from "../modules/widgetConfig/findActiveWidgetConfig.js";
import { shouldRecordTraffic } from "../modules/widgetConfig/traffic.js";
import { toPublicWidgetConfig } from "../modules/widgetConfig/widgetConfig.presenter.js";
import type { WidgetConfigRepository } from "../modules/widgetConfig/widgetConfig.repository.js";
import type { WidgetConfig } from "../modules/widgetConfig/widgetConfig.schema.js";

const MAX_PAGE = 1000;

const localeSchema = z
  .string()
  .regex(/^[a-z]{2,3}$/)
  .default("fr");

const previewQuerySchema = z.object({ preview: z.literal("1") });
const previewFlag = z.literal("1").optional();

const filterOptionsQuerySchema = z.object({ locale: localeSchema });

const dispositifsQuerySchema = visitorFiltersQuerySchema.extend({
  page: z.coerce.number().int().min(1).max(MAX_PAGE).default(1),
  locale: localeSchema,
  preview: previewFlag,
});

const contentParamsSchema = z.object({
  typeContenu: z.enum(CONTENT_TYPES),
  id: z.string().regex(/^[0-9a-f]{24}$/i),
});

const contentQuerySchema = z.object({ locale: localeSchema, preview: previewFlag });

export const widgetRoutes: FastifyPluginAsync<{
  widgetConfigRepository: WidgetConfigRepository;
  dispositifRepository: DispositifRepository;
  keywordSearch: KeywordSearch;
  filterOptionsRepository: FilterOptionsRepository;
  limitWidget: WidgetRateLimit;
  responseCache: ResponseCache;
  trackUsage: TrackUsage;
  siteUrl: string;
}> = async (
  app,
  {
    widgetConfigRepository,
    dispositifRepository,
    keywordSearch,
    filterOptionsRepository,
    limitWidget,
    responseCache,
    trackUsage,
    siteUrl,
  },
) => {
  const findActiveWidget = (params: unknown) =>
    findActiveWidgetConfig(widgetConfigRepository, params);

  // Over the limit of the widget, a stale answer is better than none
  const loadWithinWidgetLimit = async (
    request: FastifyRequest,
    reply: FastifyReply,
    config: WidgetConfig,
    query: unknown[],
    load: () => Promise<unknown>,
  ) => {
    const decision = await limitWidget(request);
    // Written by the traffic: it must not discard the cache
    const { lastTrafficAt: _lastTrafficAt, ...cachedConfig } = config;
    const key = createHash("sha256")
      .update(JSON.stringify([cachedConfig, query]))
      .digest("base64url");
    const cached = responseCache.get(key);
    if (cached && (cached.fresh || !decision.allowed)) return cached.value;
    if (!decision.allowed) {
      return reply
        .code(429)
        .header("Retry-After", decision.retryAfterSeconds)
        .send({ error: "Too Many Requests" });
    }

    const value = await load();
    responseCache.set(key, value);
    return value;
  };

  app.get("/widgets/:publicId", async (request, reply) => {
    const config = await findActiveWidget(request.params);
    if (!config) return reply.code(404).send({ error: "Not Found" });

    await limitWidget(request);

    const isPreview = previewQuerySchema.safeParse(request.query).success;
    const now = new Date();
    if (!isPreview) {
      trackUsage(config.publicId, [{ event: USAGE_EVENTS.VIEW, value: config.type }]);
    }
    if (!isPreview && shouldRecordTraffic(config.lastTrafficAt, now)) {
      await widgetConfigRepository
        .recordTraffic(config.publicId, now)
        .catch((error: unknown) =>
          app.log.warn({ data: { publicId: config.publicId }, err: error }, "[recordTraffic]"),
        );
    }

    return toPublicWidgetConfig(config);
  });

  app.get("/widgets/:publicId/dispositifs", async (request, reply) => {
    const config = await findActiveWidget(request.params);
    if (!config) return reply.code(404).send({ error: "Not Found" });

    const query = dispositifsQuerySchema.safeParse(request.query);
    if (!query.success) return reply.code(400).send({ error: "Bad Request" });

    const { page, locale, preview, ...visitorQuery } = query.data;
    const visitorFilters = pickEnabledVisitorFilters(config, visitorQuery);
    const { keyword, filters } = visitorFilters;
    // Counted before the cache: an answer from the cache is still an action of the visitor
    if (!preview) {
      trackUsage(
        config.publicId,
        config.type === "list"
          ? listRequestEvents(page, visitorFilters)
          : [{ event: USAGE_EVENTS.THUMBNAIL_LANGUAGE, value: locale }],
      );
    }
    return loadWithinWidgetLimit(
      request,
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
    return loadWithinWidgetLimit(request, reply, config, ["filters", locale], () =>
      findFilterOptions(config, locale, filterOptionsRepository),
    );
  });

  // Content links go through here to count the click, then land on refugies.info
  app.get("/widgets/:publicId/contents/:typeContenu/:id", async (request, reply) => {
    const config = await findActiveWidget(request.params);
    if (!config) return reply.code(404).send({ error: "Not Found" });

    const params = contentParamsSchema.safeParse(request.params);
    const query = contentQuerySchema.safeParse(request.query);
    if (!params.success || !query.success) return reply.code(400).send({ error: "Bad Request" });

    const { typeContenu, id } = params.data;
    const { locale, preview } = query.data;
    // Over the limit, the visitor still reaches the content, but the click is not counted
    const decision = await limitWidget(request);
    if (!preview && decision.allowed) {
      trackUsage(config.publicId, [{ event: USAGE_EVENTS.CONTENT_CLICK, value: id.toLowerCase() }]);
    }

    return reply.redirect(
      buildContentUrl(siteUrl, { publicId: config.publicId, typeContenu, id, locale }),
      302,
    );
  });
};
