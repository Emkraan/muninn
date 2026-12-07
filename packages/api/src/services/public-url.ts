import { promises as dns } from "node:dns";
import type { LookupAddress } from "node:dns";
import { isIP } from "node:net";

import { TRPCError } from "@trpc/server";

/**
 * SSRF guard for caller-supplied upstream URLs.
 *
 * Widget routers such as timetable accept the upstream base URL from the
 * client. Without a guard an anonymous or low-privileged caller can make the
 * server fetch private, loopback or link-local targets (security review
 * Emkraan/homelab-stacks#4959, item APP-04). Admin-configured integration URLs
 * stored in the database are not routed through this guard.
 */

/** IPv4 prefixes that must never be a fetch target. */
const BLOCKED_IPV4_PREFIXES: ReadonlyArray<readonly [string, number]> = [
  ["0.0.0.0", 8], // this network
  ["10.0.0.0", 8], // private
  ["100.64.0.0", 10], // shared address space (CGNAT)
  ["127.0.0.0", 8], // loopback
  ["169.254.0.0", 16], // link-local
  ["172.16.0.0", 12], // private
  ["192.0.0.0", 24], // IETF protocol assignments
  ["192.0.2.0", 24], // TEST-NET-1
  ["192.168.0.0", 16], // private
  ["198.18.0.0", 15], // benchmarking
  ["198.51.100.0", 24], // TEST-NET-2
  ["203.0.113.0", 24], // TEST-NET-3
  ["224.0.0.0", 4], // multicast
  ["240.0.0.0", 4], // reserved, includes 255.255.255.255
];

const ipv4ToInt = (value: string): number | null => {
  const parts = value.split(".");
  if (parts.length !== 4) return null;
  let int = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const octet = Number(part);
    if (octet > 255) return null;
    int = int * 256 + octet;
  }
  return int;
};

const isBlockedIpv4Int = (int: number): boolean => {
  return BLOCKED_IPV4_PREFIXES.some(([base, bits]) => {
    const baseInt = ipv4ToInt(base);
    if (baseInt === null) return false;
    const divisor = 2 ** (32 - bits);
    return Math.floor(int / divisor) === Math.floor(baseInt / divisor);
  });
};

const isBlockedIpv4 = (value: string): boolean => {
  const int = ipv4ToInt(value);
  return int === null ? true : isBlockedIpv4Int(int);
};

/** Parses colon-delimited hextets; null when any group is malformed. */
const parseHextetGroups = (groups: string[]): number[] | null => {
  const hextets: number[] = [];
  for (const group of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(group)) return null;
    hextets.push(Number.parseInt(group, 16));
  }
  return hextets;
};

/**
 * Expands an IPv6 literal (brackets and zone id removed by the caller) to
 * eight hextets. Supports `::` compression and embedded IPv4 tails such as
 * `::ffff:1.2.3.4`. Returns null when the literal cannot be parsed.
 */
const parseIpv6 = (value: string): number[] | null => {
  let address = value.toLowerCase();

  // Replace an embedded IPv4 tail with the two hextets it stands for.
  if (address.includes(".")) {
    const lastColon = address.lastIndexOf(":");
    if (lastColon === -1) return null;
    const embedded = ipv4ToInt(address.slice(lastColon + 1));
    if (embedded === null) return null;
    const high = Math.floor(embedded / 65536).toString(16);
    const low = (embedded % 65536).toString(16);
    address = `${address.slice(0, lastColon + 1)}${high}:${low}`;
  }

  const doubleColonIndex = address.indexOf("::");
  if (doubleColonIndex !== -1) {
    if (address.indexOf("::", doubleColonIndex + 1) !== -1) return null;
    const leftText = address.slice(0, doubleColonIndex);
    const rightText = address.slice(doubleColonIndex + 2);
    const left = parseHextetGroups(leftText.length === 0 ? [] : leftText.split(":"));
    const right = parseHextetGroups(rightText.length === 0 ? [] : rightText.split(":"));
    if (left === null || right === null) return null;
    const fill = 8 - left.length - right.length;
    if (fill < 1) return null;
    return [...left, ...Array.from({ length: fill }, () => 0), ...right];
  }

  const hextets = parseHextetGroups(address.split(":"));
  if (hextets === null || hextets.length !== 8) return null;
  return hextets;
};

const isBlockedIpv6 = (value: string): boolean => {
  const hextets = parseIpv6(value);
  if (hextets === null) return true; // unparseable literal: refuse

  if (hextets.every((hextet) => hextet === 0)) return true; // :: unspecified
  if (hextets.slice(0, 7).every((hextet) => hextet === 0) && hextets[7] === 1) return true; // ::1 loopback

  // IPv4-compatible (::a.b.c.d) and IPv4-mapped (::ffff:a.b.c.d) defer to IPv4.
  const fiveLeadingZeros = hextets.slice(0, 5).every((hextet) => hextet === 0);
  if (fiveLeadingZeros && (hextets[5] === 0x0000 || hextets[5] === 0xffff)) {
    return isBlockedIpv4Int((hextets[6] ?? 0) * 65536 + (hextets[7] ?? 0));
  }

  const first = hextets[0] ?? 0;
  if (first >= 0xfc00 && first <= 0xfdff) return true; // fc00::/7 unique local
  if (first >= 0xfe80 && first <= 0xfebf) return true; // fe80::/10 link-local
  if (first >= 0xff00) return true; // ff00::/8 multicast
  return false;
};

/**
 * True when the given IP literal is loopback, private, link-local or otherwise
 * not a globally routable unicast fetch target. Returns false for values that
 * are not IP literals so the caller can apply hostname rules.
 */
export const isBlockedIpAddress = (value: string): boolean => {
  const version = isIP(value);
  if (version === 4) return isBlockedIpv4(value);
  if (version === 6) return isBlockedIpv6(value);
  return false;
};

const badRequest = (message: string) => new TRPCError({ code: "BAD_REQUEST", message });

/**
 * Resolves (when needed) and asserts the given URL points at a publicly
 * routable HTTP(S) origin. Throws a BAD_REQUEST tRPC error otherwise.
 */
export const assertPublicHttpUrlAsync = async (rawUrl: string): Promise<void> => {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw badRequest("The target URL is not valid.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw badRequest("Only http and https targets are allowed.");
  }

  let hostname = url.hostname.toLowerCase();
  if (hostname.startsWith("[") && hostname.endsWith("]")) {
    hostname = hostname.slice(1, -1).split("%")[0] ?? "";
  }
  if (
    hostname === "" ||
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal")
  ) {
    throw badRequest("The target address is not allowed.");
  }

  if (isIP(hostname) !== 0) {
    if (isBlockedIpAddress(hostname)) throw badRequest("The target address is not allowed.");
    return;
  }

  let addresses: LookupAddress[];
  try {
    addresses = await dns.lookup(hostname, { all: true, verbatim: true });
  } catch {
    throw badRequest("The target host could not be resolved.");
  }
  if (addresses.length === 0 || addresses.some(({ address }) => isBlockedIpAddress(address))) {
    throw badRequest("The target address is not allowed.");
  }
};
