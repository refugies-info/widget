import fastifyStatic from "@fastify/static";
import type { FastifyPluginAsync } from "fastify";
import { findActiveWidgetConfig } from "../modules/widgetConfig/findActiveWidgetConfig.js";
import type { WidgetConfigRepository } from "../modules/widgetConfig/widgetConfig.repository.js";

const AUTHORIZED_DOMAIN_PATTERN =
  /^(\*\.)?[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*(:\d{1,5})?$/i;

// Carries no widget data, so any site can display it
const UNAVAILABLE_FRAME_ANCESTORS = "frame-ancestors *";

/** The editors (Bomo) embed the page too, to preview the widget. */
export const buildFrameAncestors = (authorizedDomains: string[], editorOrigins: string[] = []) => {
  const sources = [
    ...authorizedDomains
      .filter((domain) => AUTHORIZED_DOMAIN_PATTERN.test(domain))
      .map((domain) => `https://${domain}`),
    ...editorOrigins,
  ];
  return `frame-ancestors ${sources.length > 0 ? sources.join(" ") : "'none'"}`;
};

export const frontRoutes: FastifyPluginAsync<{
  widgetConfigRepository: WidgetConfigRepository;
  frontDirectory: string;
  editorOrigins: string[];
}> = async (app, { widgetConfigRepository, frontDirectory, editorOrigins }) => {
  await app.register(fastifyStatic, { root: frontDirectory, index: false });

  // The iframe page: only the sites listed in the widget can embed it
  app.get("/w/:publicId", async (request, reply) => {
    const config = await findActiveWidgetConfig(widgetConfigRepository, request.params);
    if (!config) {
      return reply
        .code(404)
        .header("Content-Security-Policy", UNAVAILABLE_FRAME_ANCESTORS)
        .sendFile("index.html");
    }

    return reply
      .header("Content-Security-Policy", buildFrameAncestors(config.authorizedDomains, editorOrigins))
      .sendFile("index.html");
  });
};
