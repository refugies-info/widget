import { readPreviewFlag, readPublicId } from "./locale.js";

/** The widget shown in this iframe, read once from its URL `/w/:publicId?preview=1`. */
export const PUBLIC_ID = readPublicId(window.location.pathname);

/** The editor preview: the server counts no usage for it. */
export const IS_PREVIEW = readPreviewFlag(window.location.search);
