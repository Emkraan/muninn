import { describe, expect, it } from "vitest";

import { assertPublicHttpUrlAsync, isBlockedIpAddress } from "../public-url";

describe("isBlockedIpAddress", () => {
  const blocked = [
    "0.0.0.0",
    "10.1.2.3",
    "100.64.0.1",
    "127.0.0.1",
    "169.254.1.1",
    "172.16.0.9",
    "192.168.4.5",
    "198.18.0.1",
    "198.51.100.7",
    "224.0.0.5",
    "255.255.255.255",
    "::1",
    "::",
    "fe80::1",
    "fc00::1",
    "fd12:3456::7890",
    "ff02::2",
    "::ffff:127.0.0.1",
    "::ffff:10.0.0.1",
    "::10.0.0.5",
  ];
  const allowed = [
    "8.8.8.8",
    "93.184.216.34",
    "100.63.0.1",
    "172.32.0.1",
    "192.169.0.1",
    "2606:4700:4700::1111",
    "2a00:1450:4000::1",
    "::ffff:8.8.8.8",
  ];

  for (const value of blocked) {
    it(`blocks ${value}`, () => {
      expect(isBlockedIpAddress(value)).toBe(true);
    });
  }

  for (const value of allowed) {
    it(`allows ${value}`, () => {
      expect(isBlockedIpAddress(value)).toBe(false);
    });
  }
});

describe("assertPublicHttpUrlAsync", () => {
  it("rejects non-http protocols", async () => {
    await expect(assertPublicHttpUrlAsync("ftp://8.8.8.8/")).rejects.toThrow();
  });

  it("rejects invalid URLs", async () => {
    await expect(assertPublicHttpUrlAsync("not-a-url")).rejects.toThrow();
  });

  it("rejects localhost hostnames", async () => {
    await expect(assertPublicHttpUrlAsync("http://localhost:8080/")).rejects.toThrow();
    await expect(assertPublicHttpUrlAsync("http://internalservice.local/")).rejects.toThrow();
  });

  it("rejects loopback and private literals", async () => {
    await expect(assertPublicHttpUrlAsync("http://127.0.0.1/")).rejects.toThrow();
    await expect(assertPublicHttpUrlAsync("http://10.20.30.1:8006/")).rejects.toThrow();
  });

  it("rejects bracketed link-local IPv6 literals", async () => {
    await expect(assertPublicHttpUrlAsync("http://[fe80::1%25eth0]/")).rejects.toThrow();
    await expect(assertPublicHttpUrlAsync("http://[::ffff:127.0.0.1]/")).rejects.toThrow();
  });

  it("accepts public literal addresses without resolving", async () => {
    await expect(assertPublicHttpUrlAsync("https://8.8.8.8/")).resolves.toBeUndefined();
  });
});
