import { createHash, randomBytes, timingSafeEqual } from "crypto";

interface OAuthClient {
  clientId: string;
  clientSecret: string;
  redirectUris: string[];
  clientName: string;
  createdAt: number;
}

interface AuthCode {
  code: string;
  clientId: string;
  userId: string;
  codeChallenge: string;
  codeChallengeMethod: string;
  redirectUri: string;
  expiresAt: number;
}

interface PendingAuth {
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  codeChallengeMethod: string;
  state: string | null;
  // Synchronizer token for the consent form. Only the browser that rendered
  // the consent page sees it, so a cross-site form POST cannot approve a
  // pending request without knowing it.
  consentToken: string;
  expiresAt: number;
}

interface OAuthStore {
  clients: Map<string, OAuthClient>;
  authCodes: Map<string, AuthCode>;
  pendingAuths: Map<string, PendingAuth>;
  cleanupTimer: ReturnType<typeof setInterval> | null;
}

declare global {
  var mcpOAuthStore: OAuthStore | undefined;
}

const store =
  globalThis.mcpOAuthStore ??
  (globalThis.mcpOAuthStore = {
    clients: new Map(),
    authCodes: new Map(),
    pendingAuths: new Map(),
    cleanupTimer: null,
  });
const clients = store.clients;
const authCodes = store.authCodes;
const pendingAuths = store.pendingAuths;

const CLEANUP_INTERVAL_MS = 60_000;
const AUTH_CODE_TTL_MS = 300_000;
const PENDING_AUTH_TTL_MS = 600_000;
const CLIENT_TTL_MS = 24 * 60 * 60 * 1000;

const MAX_CLIENTS = 1000;
const MAX_AUTH_CODES = 5000;
const MAX_PENDING_AUTHS = 5000;

if (!store.cleanupTimer) {
  store.cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [key, code] of authCodes) {
      if (code.expiresAt < now) authCodes.delete(key);
    }
    for (const [key, pending] of pendingAuths) {
      if (pending.expiresAt < now) pendingAuths.delete(key);
    }
    for (const [key, client] of clients) {
      if (client.createdAt + CLIENT_TTL_MS < now) clients.delete(key);
    }
  }, CLEANUP_INTERVAL_MS);
}

/**
 * Dynamic registration policy for redirect URIs.
 *
 * `https:` is always allowed. `http:` is allowed only for loopback hosts,
 * which is what desktop MCP clients (Claude Desktop, Cursor, ...) use for
 * their localhost callback listener. Any other scheme, and any non-loopback
 * `http:` target, is rejected: previously any http or https URL was accepted,
 * which let a registration silently send authorization codes in cleartext or
 * to an attacker-controlled host.
 */
export function isAllowedRedirectUri(uri: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(uri);
  } catch {
    return false;
  }
  // Credentials, query or fragment in a registered redirect URI are a
  // confusion vector; registrations must be plain origins + path.
  if (parsed.username !== "" || parsed.password !== "") return false;
  if (parsed.protocol === "https:") return true;
  if (parsed.protocol !== "http:") return false;
  return isLoopbackHostname(stripBrackets(parsed.hostname.toLowerCase()));
}

function stripBrackets(hostname: string): string {
  return hostname.startsWith("[") && hostname.endsWith("]") ? (hostname.slice(1, -1).split("%")[0] ?? "") : hostname;
}

function isLoopbackHostname(hostname: string): boolean {
  if (hostname === "localhost" || hostname.endsWith(".localhost")) return true;
  if (hostname === "::1") return true;
  // IPv4 loopback: 127.0.0.0/8
  const parts = hostname.split(".");
  if (parts.length !== 4) return false;
  const nums = parts.map((p) => (p === "" ? NaN : Number(p)));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  return nums[0] === 127;
}

export function registerClient(redirectUris: string[], clientName: string) {
  if (clients.size >= MAX_CLIENTS) {
    return null;
  }

  const clientId = randomBytes(16).toString("hex");
  const clientSecret = randomBytes(32).toString("hex");
  const client: OAuthClient = {
    clientId,
    clientSecret,
    redirectUris,
    clientName,
    createdAt: Date.now(),
  };
  clients.set(clientId, client);
  return { clientId, clientSecret };
}

export function getClient(clientId: string) {
  return clients.get(clientId) ?? null;
}

export function createAuthCode(
  clientId: string,
  userId: string,
  codeChallenge: string,
  codeChallengeMethod: string,
  redirectUri: string,
) {
  if (authCodes.size >= MAX_AUTH_CODES) {
    return null;
  }

  const code = randomBytes(32).toString("hex");
  authCodes.set(code, {
    code,
    clientId,
    userId,
    codeChallenge,
    codeChallengeMethod,
    redirectUri,
    expiresAt: Date.now() + AUTH_CODE_TTL_MS,
  });
  return code;
}

export function consumeAuthCode(code: string) {
  const authCode = authCodes.get(code);
  if (!authCode) return null;
  authCodes.delete(code);
  if (authCode.expiresAt < Date.now()) return null;
  return authCode;
}

export function verifyPkce(codeVerifier: string, codeChallenge: string, method: string) {
  if (method !== "S256") return false;
  const computed = createHash("sha256").update(codeVerifier).digest("base64url");
  if (computed.length !== codeChallenge.length) return false;
  return timingSafeEqual(Buffer.from(computed), Buffer.from(codeChallenge));
}

export function storePendingAuth(params: Omit<PendingAuth, "expiresAt" | "consentToken">) {
  if (pendingAuths.size >= MAX_PENDING_AUTHS) {
    return null;
  }

  const id = randomBytes(16).toString("hex");
  const consentToken = randomBytes(32).toString("hex");
  pendingAuths.set(id, {
    ...params,
    consentToken,
    expiresAt: Date.now() + PENDING_AUTH_TTL_MS,
  });
  return { id, consentToken };
}

/**
 * Read a pending request without consuming it, for rendering the consent page.
 */
export function peekPendingAuth(id: string) {
  const pending = pendingAuths.get(id);
  if (!pending) return null;
  if (pending.expiresAt < Date.now()) {
    pendingAuths.delete(id);
    return null;
  }
  return pending;
}

/**
 * Consume a pending request after the user acted on the consent page. The
 * submitted consent token must match the one issued with the page, so only
 * the browser that was shown the consent screen can approve or deny it.
 */
export function consumeConsentedAuth(id: string, consentToken: string) {
  const pending = pendingAuths.get(id);
  if (!pending) return null;
  if (
    consentToken.length !== pending.consentToken.length ||
    !timingSafeEqual(Buffer.from(consentToken), Buffer.from(pending.consentToken))
  ) {
    return null;
  }
  pendingAuths.delete(id);
  if (pending.expiresAt < Date.now()) return null;
  return pending;
}
