import { readPreviewFlag, readPublicId } from "./locale.js";

export const PUBLIC_ID = readPublicId(window.location.pathname);
export const IS_PREVIEW = readPreviewFlag(window.location.search);
