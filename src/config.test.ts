import { describe, expect, it } from "vitest";
import { loadConfig } from "./config.js";

const requiredEnv = {
  MONGODB_URI: "mongodb://localhost:27017/refugies",
  ALGOLIA_APP_ID: "demo",
  ALGOLIA_SEARCH_API_KEY: "demo",
  ALGOLIA_INDEX_NAME: "demo",
};

describe("usage tracking", () => {
  it("is enabled and links to refugies.info by default", () => {
    const config = loadConfig(requiredEnv);
    expect(config.TRACKING_ENABLED).toBe(true);
    expect(config.VITE_SITE_URL).toBe("https://refugies.info");
  });

  it("can be disabled", () => {
    expect(loadConfig({ ...requiredEnv, TRACKING_ENABLED: "false" }).TRACKING_ENABLED).toBe(false);
  });

  it("rejects a site that is not an http URL", () => {
    expect(() => loadConfig({ ...requiredEnv, VITE_SITE_URL: "javascript:alert(1)" })).toThrow();
  });
});

describe("EDITOR_ORIGINS", () => {
  it("is empty by default", () => {
    expect(loadConfig(requiredEnv).EDITOR_ORIGINS).toEqual([]);
  });

  it("reads a comma-separated list of origins", () => {
    const config = loadConfig({
      ...requiredEnv,
      EDITOR_ORIGINS: "https://bomo.refugies.info, http://localhost:3001",
    });
    expect(config.EDITOR_ORIGINS).toEqual(["https://bomo.refugies.info", "http://localhost:3001"]);
  });

  it.each(["https://bomo.refugies.info/", "https://bomo.refugies.info/page", "bomo.refugies.info"])(
    "rejects %s, which is not an origin",
    (value) => {
      expect(() => loadConfig({ ...requiredEnv, EDITOR_ORIGINS: value })).toThrow();
    },
  );
});
