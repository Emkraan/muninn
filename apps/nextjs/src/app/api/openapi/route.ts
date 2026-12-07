import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

import { openApiDocument } from "@homarr/api/open-api";
import { API_KEY_HEADER_NAME, getSessionFromApiKeyAsync } from "@homarr/auth/api-key";
import { auth } from "@homarr/auth/next";
import { extractBaseUrlFromHeaders } from "@homarr/common";
import { ipAddressFromHeaders } from "@homarr/common/server";
import { db } from "@homarr/db";

/**
 * GET /api/openapi
 *
 * Serves the OpenAPI description of the REST surface. The document enumerates
 * every route, schema and permission of the deployment, so it is an API
 * description and an attack-surface map at once. It is therefore served only
 * to signed-in callers: an authenticated browser session (cookie) or a valid
 * API key (the same header the tRPC surface accepts). Anonymous callers get a
 * 401, matching the anonymous-procedure semantics of the tRPC surface.
 */
export async function GET(request: NextRequest) {
  const session = await auth();
  const isAuthenticated = Boolean(session?.user);

  let isApiKey = false;
  if (!isAuthenticated) {
    const apiKeySession = await getSessionFromApiKeyAsync(
      db,
      request.headers.get(API_KEY_HEADER_NAME),
      ipAddressFromHeaders(request.headers),
      request.headers.get("user-agent") ?? "",
    );
    isApiKey = Boolean(apiKeySession);
  }

  if (!isAuthenticated && !isApiKey) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  return NextResponse.json(openApiDocument(extractBaseUrlFromHeaders(request.headers)));
}
