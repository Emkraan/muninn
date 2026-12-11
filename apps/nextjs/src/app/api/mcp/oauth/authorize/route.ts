import type { NextRequest } from "next/server";

import { auth } from "@homarr/auth/next";

import { consumeConsentedAuth, createAuthCode, getClient, peekPendingAuth, storePendingAuth } from "../_store";

const CONSENT_PAGE_HEADERS = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'self'",
} as const;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderConsentPage(clientName: string, redirectUri: string, pendingId: string, consentToken: string) {
  let redirectHost = redirectUri;
  try {
    redirectHost = new URL(redirectUri).host;
  } catch {
    // Registered redirect URIs are absolute URLs; fall back to the raw value.
  }

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Authorize MCP client</title>
<style>
body{font-family:system-ui,sans-serif;background:#0f1115;color:#e6e6e6;display:flex;min-height:100vh;margin:0;align-items:center;justify-content:center}
.card{max-width:420px;padding:32px;background:#181b22;border:1px solid #2a2f3a;border-radius:12px}
h1{font-size:20px;margin:0 0 12px}
p{font-size:14px;line-height:1.5;color:#b8bfcc}
code{background:#232834;padding:2px 6px;border-radius:4px;font-size:13px;word-break:break-all}
.actions{display:flex;gap:12px;margin-top:24px}
button{flex:1;padding:10px 16px;border-radius:8px;border:1px solid #2a2f3a;font-size:14px;cursor:pointer}
.approve{background:#2f6fed;color:#fff;border-color:#2f6fed}
.deny{background:transparent;color:#b8bfcc}
</style>
</head>
<body>
<div class="card">
<h1>Authorize MCP client</h1>
<p><strong>${escapeHtml(clientName)}</strong> is requesting access to your Muninn account via the MCP OAuth flow.</p>
<p>On approval, an access token will be issued for the user you are signed in as, and the authorization response will be delivered to <code>${escapeHtml(redirectHost)}</code>. Tokens expire after 30 days. Only approve clients you trust.</p>
<form method="post" action="/api/mcp/oauth/authorize">
<input type="hidden" name="pending" value="${escapeHtml(pendingId)}">
<input type="hidden" name="consent_token" value="${escapeHtml(consentToken)}">
<div class="actions">
<button class="deny" type="submit" name="action" value="deny">Deny</button>
<button class="approve" type="submit" name="action" value="approve">Approve</button>
</div>
</form>
</div>
</body>
</html>`;

  return new Response(html, { status: 200, headers: CONSENT_PAGE_HEADERS });
}

function errorResponse(status: number, error: string, description: string) {
  return Response.json({ error, error_description: description }, { status });
}

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const session = await auth();

  const pendingId = url.searchParams.get("pending");
  if (pendingId) {
    if (!session?.user) {
      return errorResponse(403, "access_denied", "Login was not completed");
    }

    const pending = peekPendingAuth(pendingId);
    if (!pending) {
      return errorResponse(400, "invalid_request", "Authorization request expired, please try again");
    }

    // Login is not consent: after the user has signed in we still show the
    // consent screen before any authorization code is issued.
    const client = getClient(pending.clientId);
    return renderConsentPage(
      client?.clientName ?? "Unknown client",
      pending.redirectUri,
      pendingId,
      pending.consentToken,
    );
  }

  const clientId = url.searchParams.get("client_id");
  const redirectUri = url.searchParams.get("redirect_uri");
  const codeChallenge = url.searchParams.get("code_challenge");
  const codeChallengeMethod = url.searchParams.get("code_challenge_method") ?? "S256";
  const state = url.searchParams.get("state");

  if (!clientId || !redirectUri || !codeChallenge) {
    return errorResponse(400, "invalid_request", "Missing required parameters");
  }

  if (codeChallengeMethod !== "S256") {
    return errorResponse(400, "invalid_request", "Only S256 code_challenge_method is supported");
  }

  const client = getClient(clientId);
  if (!client) {
    return errorResponse(
      400,
      "invalid_client",
      "Unknown client_id — the server was restarted and lost the registration. Please re-run the auth command to re-register.",
    );
  }

  if (!client.redirectUris.includes(redirectUri)) {
    return errorResponse(400, "invalid_request", "redirect_uri not registered");
  }

  const pending = storePendingAuth({
    clientId,
    redirectUri,
    codeChallenge,
    codeChallengeMethod,
    state,
  });
  if (!pending) {
    return errorResponse(503, "server_error", "Server is busy, please try again later");
  }

  if (session?.user) {
    return renderConsentPage(client.clientName, redirectUri, pending.id, pending.consentToken);
  }

  const loginUrl = new URL("/auth/login", url.origin);
  loginUrl.searchParams.set("callbackUrl", `/api/mcp/oauth/authorize?pending=${pending.id}`);
  return Response.redirect(loginUrl.toString());
}

export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user) {
    return errorResponse(403, "access_denied", "Login was not completed");
  }

  const form = await req.formData().catch(() => null);
  if (!form) {
    return errorResponse(400, "invalid_request", "Could not parse the consent form");
  }

  const pendingId = form.get("pending");
  const consentToken = form.get("consent_token");
  const action = form.get("action");

  if (typeof pendingId !== "string" || typeof consentToken !== "string" || typeof action !== "string") {
    return errorResponse(400, "invalid_request", "Missing consent form fields");
  }

  // The consent token is only ever shown to the browser that rendered the
  // consent page, so a cross-site form POST cannot approve or deny a pending
  // authorization request.
  const pending = consumeConsentedAuth(pendingId, consentToken);
  if (!pending) {
    return errorResponse(400, "invalid_request", "Consent request expired or already used, please retry the sign-in");
  }

  const redirect = new URL(pending.redirectUri);
  if (pending.state) redirect.searchParams.set("state", pending.state);

  if (action === "deny") {
    redirect.searchParams.set("error", "access_denied");
    redirect.searchParams.set("error_description", "The user denied the request");
    return Response.redirect(redirect.toString());
  }

  if (action !== "approve") {
    return errorResponse(400, "invalid_request", "Unknown consent action");
  }

  const code = createAuthCode(
    pending.clientId,
    session.user.id,
    pending.codeChallenge,
    pending.codeChallengeMethod,
    pending.redirectUri,
  );
  if (!code) {
    return errorResponse(503, "server_error", "Server is busy, please try again later");
  }

  redirect.searchParams.set("code", code);
  return Response.redirect(redirect.toString());
}
