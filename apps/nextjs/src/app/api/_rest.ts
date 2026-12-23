import type { NextRequest } from "next/server";
import type { Session } from "next-auth";
import { createOpenApiFetchHandler } from "trpc-to-openapi";

import { createTRPCContext } from "@homarr/api";
import { getOpenApiRouterAsync } from "@homarr/api/open-api";
import { createLogger } from "@homarr/core/infrastructure/logs";
import { ErrorWithMetadata } from "@homarr/core/infrastructure/logs/error";

const logger = createLogger({ module: "trpcOpenApiRoute" });

/** Runs the operation of the OpenAPI document that a request to /api/v1/... names. */
export const handleRestRequestAsync = async (request: NextRequest, session: Session | null) => {
  // Fallback to JSON if no content type is set
  if (!request.headers.has("Content-Type")) {
    request.headers.set("Content-Type", "application/json");
  }

  return await createOpenApiFetchHandler({
    req: request,
    endpoint: "/",
    router: await getOpenApiRouterAsync(),
    createContext: () => createTRPCContext({ session, headers: request.headers }),
    onError({ error, path, type }) {
      logger.error(new ErrorWithMetadata("tRPC Error occured", { path, type }, { cause: error }));
    },
  });
};
