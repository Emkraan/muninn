import type { NextRequest } from "next/server";
import { createOpenApiFetchHandler } from "trpc-to-openapi";

import { createTRPCContext } from "@homarr/api";
import { getOpenApiRouterAsync } from "@homarr/api/open-api";
import { API_KEY_HEADER_NAME } from "@homarr/auth/api-key";
import { createLogger } from "@homarr/core/infrastructure/logs";
import { ErrorWithMetadata } from "@homarr/core/infrastructure/logs/error";

import { createUnauthorizedResponse, getSessionFromApiKeyHeaderAsync } from "../_session";

const logger = createLogger({ module: "trpcOpenApiRoute" });

const handlerAsync = async (req: NextRequest) => {
  const hasApiKey = req.headers.has(API_KEY_HEADER_NAME);

  logger.info(`Creating OpenAPI fetch handler for user ${hasApiKey ? "with an api key" : "without an api key"}`);

  const session = await getSessionFromApiKeyHeaderAsync(req);
  // Answering as if no key was sent would hide an expired key behind an empty list.
  if (hasApiKey && !session) return createUnauthorizedResponse();

  // Fallback to JSON if no content type is set
  if (!req.headers.has("Content-Type")) {
    req.headers.set("Content-Type", "application/json");
  }

  return createOpenApiFetchHandler({
    req,
    endpoint: "/",
    router: await getOpenApiRouterAsync(),
    createContext: () => createTRPCContext({ session, headers: req.headers }),
    onError({ error, path, type }) {
      logger.error(new ErrorWithMetadata("tRPC Error occured", { path, type }, { cause: error }));
    },
  });
};

export {
  handlerAsync as DELETE,
  handlerAsync as GET,
  handlerAsync as PATCH,
  handlerAsync as POST,
  handlerAsync as PUT,
};
