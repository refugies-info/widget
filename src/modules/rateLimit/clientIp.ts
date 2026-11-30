import { createHmac } from "node:crypto";
import { isIPv6 } from "node:net";

/**
 * Each trusted proxy appends the address it received the request from to X-Forwarded-For, so only
 * the last `trustedHops` entries can be believed: the client writes whatever it wants before them.
 * Fastify's `trustProxy` ignores a hop count, hence this function.
 */
export const readClientIp = (
  forwardedFor: string | string[] | undefined,
  socketAddress: string,
  trustedHops: number,
) => {
  if (trustedHops === 0) return socketAddress;

  const addresses = [forwardedFor ?? []]
    .flat()
    .join(",")
    .split(",")
    .map((address) => address.trim())
    .filter(Boolean);
  return addresses[addresses.length - trustedHops] ?? socketAddress;
};

// A single subscriber usually gets a whole /64, so it is counted as one client
const toNetwork = (ip: string) => {
  if (!isIPv6(ip) || ip.includes(".")) return ip;

  const [head = "", tail] = ip.split("::");
  const headGroups = head ? head.split(":") : [];
  const tailGroups = tail ? tail.split(":") : [];
  const missing = tail === undefined ? 0 : 8 - headGroups.length - tailGroups.length;
  return [...headGroups, ...Array<string>(missing).fill("0"), ...tailGroups]
    .slice(0, 4)
    .map((group) => Number.parseInt(group, 16).toString(16))
    .join(":");
};

/** An IP address is personal data: only a keyed hash of it is stored. */
export const hashClientIp = (ip: string, secret: string) =>
  createHmac("sha256", secret).update(toNetwork(ip)).digest("base64url");
