/**
 * Content links go through the widget server, which counts the click and redirects to the
 * content on refugies.info with the attribution of the widget.
 */
export const buildContentLinkPath = (
  publicId: string,
  { id, typeContenu }: { id: string; typeContenu: "dispositif" | "demarche" },
  locale: string,
  preview: boolean,
) => {
  const query = new URLSearchParams({ locale });
  if (preview) query.set("preview", "1");
  return `/widgets/${publicId}/contents/${typeContenu}/${id}?${query}`;
};

/** Some images are served by the site itself and stored as a path, e.g. "/images/cards/…". */
export const buildImageUrl = (siteUrl: string, imageUrl: string) => new URL(imageUrl, siteUrl).href;
