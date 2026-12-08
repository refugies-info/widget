import { describe, expect, it } from "vitest";
import { buildContentUrl } from "./contentUrl.js";

const id = "6ae0836bc761b5b88786311e";
const publicId = "3f1c7a52-9b4e-4d6a-8c21-5e0a7b9d4f13";
const attribution = `utm_source=widget&utm_campaign=${publicId}`;

describe("buildContentUrl", () => {
  it("links to the content in French without prefix", () => {
    expect(
      buildContentUrl("https://refugies.info", {
        publicId,
        typeContenu: "dispositif",
        id,
        locale: "fr",
      }),
    ).toBe(`https://refugies.info/dispositif/${id}?${attribution}`);
  });

  it("prefixes the locale and uses the translated path in the other languages", () => {
    expect(
      buildContentUrl("https://refugies.info", {
        publicId,
        typeContenu: "demarche",
        id,
        locale: "ar",
      }),
    ).toBe(`https://refugies.info/ar/procedure/${id}?${attribution}`);
  });

  it("points to the site of the environment", () => {
    expect(
      buildContentUrl("http://localhost:3000/", {
        publicId,
        typeContenu: "dispositif",
        id,
        locale: "en",
      }),
    ).toBe(`http://localhost:3000/en/program/${id}?${attribution}`);
  });
});
