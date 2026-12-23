import type { NextRequest } from "next/server";
import { NextResponse, userAgent } from "next/server";
import type { Session } from "next-auth";

import { API_KEY_HEADER_NAME, getSessionFromApiKeyAsync } from "@homarr/auth/api-key";
import { ipAddressFromHeaders } from "@homarr/common/server";
import { db } from "@homarr/db";

export const getSessionFromApiKeyHeaderAsync = async (request: NextRequest) =>
  await getSessionFromApiKeyAsync(
    db,
    request.headers.get(API_KEY_HEADER_NAME),
    ipAddressFromHeaders(request.headers),
    userAgent(request).ua,
  );

export const createUnauthorizedResponse = () =>
  NextResponse.json({ message: "A valid API key is needed", code: "UNAUTHORIZED" }, { status: 401 });

/**
 * Everything under /api/v1 answers to an API key and nothing else. The session
 * cookie of a signed-in browser is never read there, so another web page cannot
 * make that browser write anything.
 */
export const withApiKey =
  (handleAsync: (request: NextRequest, session: Session) => Promise<Response> | Response) =>
  async (request: NextRequest) => {
    const session = await getSessionFromApiKeyHeaderAsync(request);
    return session ? await handleAsync(request, session) : createUnauthorizedResponse();
  };
