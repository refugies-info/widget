import { describe, expect, it } from "vitest";
import { createResponseCache } from "./responseCache.js";

describe("createResponseCache", () => {
  it("is fresh for a minute, stale for ten, then forgotten", () => {
    let time = 0;
    const cache = createResponseCache(() => time);
    cache.set("a", 1);

    expect(cache.get("a")).toEqual({ value: 1, fresh: true });
    time = 60_000;
    expect(cache.get("a")).toEqual({ value: 1, fresh: false });
    time = 600_000;
    expect(cache.get("a")).toBeUndefined();
  });

  it("drops the oldest entry when it is full", () => {
    const cache = createResponseCache(() => 0, 2);
    cache.set("a", 1);
    cache.set("b", 2);
    cache.set("c", 3);

    expect(cache.get("a")).toBeUndefined();
    expect(cache.get("b")).toBeDefined();
    expect(cache.get("c")).toBeDefined();
  });
});
