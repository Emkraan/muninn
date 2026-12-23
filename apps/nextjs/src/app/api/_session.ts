import { NextResponse, userAgent } from "next/server";
import type { NextRequest } from "next/server";

import { API_KEY_HEADER_NAME, getSessionFromApiKeyAsync } from "@homarr/auth/api-key";
import { auth } from "@homarr/auth/next";
import { ipAddressFromHeaders } from "@homarr/common/server";
import { db } from "@homarr/db";

export const getSessionFromApiKeyHeaderAsync = async (request: NextRequest) =>
  await getSessionFromApiKeyAsync(
    db,
    request.headers.get(API_KEY_HEADER_NAME),
    ipAddressFromHeaders(request.headers),
    userAgent(request).ua,
  );

/**
 * For routes that a browser and an API key both use. A request that sends a key
 * is judged by that key alone: a wrong key never falls back to the cookie.
 */
export const getSessionFromRequestAsync = async (request: NextRequest) => {
  if (!request.headers.has(API_KEY_HEADER_NAME)) return await auth();
  return await getSessionFromApiKeyHeaderAsync(request);
};

export const createUnauthorizedResponse = () =>
  NextResponse.json({ message: "The API key is not valid", code: "UNAUTHORIZED" }, { status: 401 });
