import { NextRequest } from "next/server";

import { API_KEY_HEADER_NAME } from "@homarr/auth/api-key";

import { handleRestRequestAsync } from "../_rest";
import { createUnauthorizedResponse, getSessionFromApiKeyHeaderAsync } from "../_session";

/**
 * The address of the REST operations before they moved to /api/v1. It answers for
 * one release so that callers can move. Remove this file in the release after that.
 */
const handlerAsync = async (request: NextRequest) => {
  const session = await getSessionFromApiKeyHeaderAsync(request);
  // Answering as if no key was sent would hide an expired key behind an empty list.
  if (request.headers.has(API_KEY_HEADER_NAME) && !session) return createUnauthorizedResponse();

  const url = new URL(request.url);
  url.pathname = url.pathname.replace(/^\/api\//, "/api/v1/");
  return await handleRestRequestAsync(new NextRequest(url, request), session);
};

export {
  handlerAsync as DELETE,
  handlerAsync as GET,
  handlerAsync as PATCH,
  handlerAsync as POST,
  handlerAsync as PUT,
};
