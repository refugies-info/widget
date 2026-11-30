import fastifyStatic from "@fastify/static";
import type { FastifyPluginAsync, FastifyReply } from "fastify";
import { findActiveWidgetConfig } from "../modules/widgetConfig/findActiveWidgetConfig.js";
import type { WidgetConfigRepository } from "../modules/widgetConfig/widgetConfig.repository.js";
import type { ClientRateLimit } from "./clientRateLimit.js";

const AUTHORIZED_DOMAIN_PATTERN =
  /^(\*\.)?[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*(:\d{1,5})?$/i;

// Carries no widget data, so any site can display it
const UNAVAILABLE_FRAME_ANCESTORS = "frame-ancestors *";

// Not the front: the domains of the widget are not read yet, so nothing here may load it. The link
// reloads the whole page, which checks them again.
const TOO_MANY_REQUESTS_PAGE = `<!doctype html>
<html lang="fr">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Réfugiés.info</title>
  </head>
  <body style="margin:0;padding:40px 16px;font-family:Arial,sans-serif;text-align:center;color:#3a3a3a">
    <p><strong>Le contenu n’a pas pu être chargé.</strong></p>
    <p><a href="" style="color:#000091">Réessayer</a></p>
  </body>
</html>`;

const replyTooManyRequestsPage = (reply: FastifyReply, retryAfterSeconds: number) =>
  reply
    .code(429)
    .header("Retry-After", retryAfterSeconds)
    .header("Content-Security-Policy", UNAVAILABLE_FRAME_ANCESTORS)
    .type("text/html; charset=utf-8")
    .send(TOO_MANY_REQUESTS_PAGE);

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
  limitClient: ClientRateLimit;
}> = async (app, { widgetConfigRepository, frontDirectory, editorOrigins, limitClient }) => {
  await app.register(fastifyStatic, { root: frontDirectory, index: false });

  // The iframe page: only the sites listed in the widget can embed it
  app.get(
    "/w/:publicId",
    { onRequest: limitClient(replyTooManyRequestsPage) },
    async (request, reply) => {
      const config = await findActiveWidgetConfig(widgetConfigRepository, request.params);
      if (!config) {
        return reply
          .code(404)
          .header("Content-Security-Policy", UNAVAILABLE_FRAME_ANCESTORS)
          .sendFile("index.html");
      }

      return reply
        .header(
          "Content-Security-Policy",
          buildFrameAncestors(config.authorizedDomains, editorOrigins),
        )
        .sendFile("index.html");
    },
  );
};
