export const CONTENT_TYPES = ["dispositif", "demarche"] as const;

const DEFAULT_LOCALE = "fr";
const TRANSLATED_PATH = { dispositif: "program", demarche: "procedure" } as const;

/** Content page on refugies.info, tagged so its analytics attribute the visit to the widget. */
export const buildContentUrl = (
  siteUrl: string,
  {
    publicId,
    typeContenu,
    id,
    locale,
  }: { publicId: string; typeContenu: (typeof CONTENT_TYPES)[number]; id: string; locale: string },
) => {
  const path =
    locale === DEFAULT_LOCALE
      ? `/${typeContenu}/${id}`
      : `/${locale}/${TRANSLATED_PATH[typeContenu]}/${id}`;
  const url = new URL(path, siteUrl);
  url.searchParams.set("utm_source", "widget");
  url.searchParams.set("utm_campaign", publicId);
  return url.href;
};
