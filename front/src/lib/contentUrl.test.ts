import { describe, expect, it } from "vitest";
import { buildContentLinkPath, buildImageUrl } from "./contentUrl.js";

const id = "6ae0836bc761b5b88786311e";
const siteUrl = "https://refugies.info";

describe("buildContentLinkPath", () => {
  const publicId = "3f1c7a52-9b4e-4d6a-8c21-5e0a7b9d4f13";

  it("goes through the widget server with the locale", () => {
    expect(buildContentLinkPath(publicId, { id, typeContenu: "demarche" }, "ar", false)).toBe(
      `/widgets/${publicId}/contents/demarche/${id}?locale=ar`,
    );
  });

  it("flags the preview so the click is not counted", () => {
    expect(buildContentLinkPath(publicId, { id, typeContenu: "dispositif" }, "fr", true)).toBe(
      `/widgets/${publicId}/contents/dispositif/${id}?locale=fr&preview=1`,
    );
  });
});

describe("buildImageUrl", () => {
  it("loads a path from the site of the environment", () => {
    expect(buildImageUrl("http://localhost:3000", "/images/cards/dispositif/français.svg")).toBe(
      "http://localhost:3000/images/cards/dispositif/fran%C3%A7ais.svg",
    );
  });

  it("keeps a full URL", () => {
    const url = "https://res.cloudinary.com/demo/image/upload/theme.svg";
    expect(buildImageUrl(siteUrl, url)).toBe(url);
  });
});
