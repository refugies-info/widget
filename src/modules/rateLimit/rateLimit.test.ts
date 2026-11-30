import { describe, expect, it } from "vitest";
import { hashClientIp, readClientIp } from "./clientIp.js";
import { createRateLimiter } from "./rateLimiter.js";
import { createMemoryRateLimitStore, createRedisRateLimitStore } from "./rateLimitStore.js";

describe("readClientIp", () => {
  it("ignores X-Forwarded-For when no proxy is trusted", () => {
    expect(readClientIp("1.1.1.1", "10.0.0.1", 0)).toBe("10.0.0.1");
  });

  it("does not believe what the client wrote before the trusted proxies", () => {
    expect(readClientIp("9.9.9.9, 1.1.1.1", "10.0.0.1", 1)).toBe("1.1.1.1");
    expect(readClientIp("9.9.9.9, 1.1.1.1, 2.2.2.2", "10.0.0.1", 2)).toBe("1.1.1.1");
    expect(readClientIp(["9.9.9.9", "1.1.1.1"], "10.0.0.1", 1)).toBe("1.1.1.1");
  });

  it("falls back on the address of the connection when the header is too short", () => {
    expect(readClientIp(undefined, "10.0.0.1", 1)).toBe("10.0.0.1");
    expect(readClientIp("1.1.1.1", "10.0.0.1", 2)).toBe("10.0.0.1");
  });
});

describe("hashClientIp", () => {
  it("does not keep the address and depends on the secret", () => {
    expect(hashClientIp("1.1.1.1", "secret")).not.toContain("1.1.1.1");
    expect(hashClientIp("1.1.1.1", "secret")).not.toBe(hashClientIp("1.1.1.1", "other"));
  });

  it("counts the addresses of an IPv6 /64 as one client", () => {
    const hash = (ip: string) => hashClientIp(ip, "secret");
    expect(hash("2001:db8:1:2::1")).toBe(hash("2001:0db8:0001:0002:ffff:ffff:ffff:ffff"));
    expect(hash("2001:db8:1:2::1")).not.toBe(hash("2001:db8:1:3::1"));
    expect(hash("::ffff:1.1.1.1")).not.toBe(hash("::ffff:2.2.2.2"));
  });
});

describe("createMemoryRateLimitStore", () => {
  it("counts the requests of a window, then starts again", async () => {
    let time = 0;
    const store = createMemoryRateLimitStore(() => time);

    expect(await store.hit("a", 1000)).toEqual({ count: 1, resetInMs: 1000 });
    time = 400;
    expect(await store.hit("a", 1000)).toEqual({ count: 2, resetInMs: 600 });
    expect(await store.hit("b", 1000)).toEqual({ count: 1, resetInMs: 1000 });
    time = 1000;
    expect(await store.hit("a", 1000)).toEqual({ count: 1, resetInMs: 1000 });
  });
});

describe("createRedisRateLimitStore", () => {
  const redisAnswering = (results: [Error | null, unknown][] | null) => {
    const transaction = {
      set: () => transaction,
      incr: () => transaction,
      pttl: () => transaction,
      exec: async () => results,
    };
    return { multi: () => transaction } as never;
  };

  it("reads the count and the remaining time of the window", async () => {
    const store = createRedisRateLimitStore(
      redisAnswering([
        [null, "OK"],
        [null, 3],
        [null, 42000],
      ]),
    );
    expect(await store.hit("a", 60000)).toEqual({ count: 3, resetInMs: 42000 });
  });

  it("fails when a command or the transaction fails", async () => {
    const failing = createRedisRateLimitStore(redisAnswering([[new Error("READONLY"), null]]));
    await expect(failing.hit("a", 60000)).rejects.toThrow("READONLY");
    await expect(createRedisRateLimitStore(redisAnswering(null)).hit("a", 60000)).rejects.toThrow();
  });
});

describe("createRateLimiter", () => {
  const limits = { ipPerMinute: 1, widgetPerMinute: 2 };

  it("rejects above the limit and says when to try again", async () => {
    const limiter = createRateLimiter(
      createMemoryRateLimitStore(() => 0),
      limits,
      "s",
      () => {},
    );

    expect(await limiter.checkClient("1.1.1.1")).toEqual({ allowed: true });
    expect(await limiter.checkClient("1.1.1.1")).toEqual({
      allowed: false,
      retryAfterSeconds: 60,
    });
    expect(await limiter.checkClient("2.2.2.2")).toEqual({ allowed: true });
  });

  it("lets the requests through when the store is down", async () => {
    const errors: unknown[] = [];
    const store = { hit: async () => Promise.reject(new Error("down")) };
    const limiter = createRateLimiter(store, limits, "s", (error) => errors.push(error));

    expect(await limiter.checkWidget("a")).toEqual({ allowed: true });
    expect(errors).toHaveLength(1);
  });
});
