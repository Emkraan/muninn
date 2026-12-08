import { describe, expect, it } from "vitest";

import { consumeConsentedAuth, isAllowedRedirectUri, peekPendingAuth, storePendingAuth } from "../_store";

describe("isAllowedRedirectUri", () => {
  it("accepts https redirect URIs", () => {
    expect(isAllowedRedirectUri("https://claude.ai/mcp/callback")).toBe(true);
    expect(isAllowedRedirectUri("https://callback.example.com/oidc")).toBe(true);
  });

  it("accepts loopback http redirect URIs used by desktop MCP clients", () => {
    expect(isAllowedRedirectUri("http://localhost:8234/callback")).toBe(true);
    expect(isAllowedRedirectUri("http://127.0.0.1:62126/")).toBe(true);
    expect(isAllowedRedirectUri("http://[::1]:4000/cb")).toBe(true);
    expect(isAllowedRedirectUri("http://app.localhost:3000/cb")).toBe(true);
    expect(isAllowedRedirectUri("http://127.5.5.5:9/cb")).toBe(true);
  });

  it("rejects non-loopback http, other schemes and malformed URIs", () => {
    expect(isAllowedRedirectUri("http://evil.example.com/steal")).toBe(false);
    expect(isAllowedRedirectUri("http://10.20.30.40/cb")).toBe(false);
    // WHATWG URL parsing normalizes the short-form IPv4 127.1 to 127.0.0.1,
    // so this remains a loopback host.
    expect(isAllowedRedirectUri("http://127.1/cb")).toBe(true);
    expect(isAllowedRedirectUri("http://127.0.0.999/cb")).toBe(false);
    expect(isAllowedRedirectUri("ftp://localhost/cb")).toBe(false);
    expect(isAllowedRedirectUri("javascript:alert(1)")).toBe(false);
    expect(isAllowedRedirectUri("not a url")).toBe(false);
    expect(isAllowedRedirectUri("")).toBe(false);
  });

  it("rejects credentials in the redirect URI", () => {
    expect(isAllowedRedirectUri("https://user:pass@evil.example.com/cb")).toBe(false);
    expect(isAllowedRedirectUri("http://localhost:1234@evil.example.com/cb")).toBe(false);
  });
});

describe("consent token flow", () => {
  const params = {
    clientId: "client-1",
    redirectUri: "http://localhost:8234/callback",
    codeChallenge: "challenge",
    codeChallengeMethod: "S256",
    state: "state-1",
  };

  it("issues a consent token with the pending request", () => {
    const pending = storePendingAuth(params);
    if (!pending) throw new Error("storePendingAuth returned null");
    expect(pending.consentToken).toHaveLength(64);
    const peeked = peekPendingAuth(pending.id);
    if (!peeked) throw new Error("peekPendingAuth returned null");
    expect(peeked.clientId).toBe("client-1");
  });

  it("refuses approval without the consent token", () => {
    const pending = storePendingAuth(params);
    if (!pending) throw new Error("storePendingAuth returned null");
    expect(consumeConsentedAuth(pending.id, "deadbeef".repeat(8))).toBeNull();
    // The pending request survives a wrong token so the real user can still finish.
    expect(peekPendingAuth(pending.id)).not.toBeNull();
  });

  it("consumes the pending request exactly once on approval", () => {
    const pending = storePendingAuth(params);
    if (!pending) throw new Error("storePendingAuth returned null");
    const consented = consumeConsentedAuth(pending.id, pending.consentToken);
    if (!consented) throw new Error("consent was not accepted");
    expect(consented.redirectUri).toBe(params.redirectUri);
    expect(consumeConsentedAuth(pending.id, pending.consentToken)).toBeNull();
  });
});
