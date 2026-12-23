import { createLogger } from "@homarr/core/infrastructure/logs";
import { updateCheckerRequestHandler } from "@homarr/request-handler/update-checker";

import { createTRPCRouter, permissionRequiredProcedure } from "../trpc";
import { documentedOutput } from "../documented-output";
import { getAvailableUpdatesOutput } from "../output-schemas/update-checker";

const logger = createLogger({ module: "updateCheckerRouter" });

export const updateCheckerRouter = createTRPCRouter({
  getAvailableUpdates: permissionRequiredProcedure
    .requiresPermission("admin")
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/updates",
        operationId: "list_available_updates",
        summary: "List newer Muninn releases.",
        tags: ["info"],
        protect: true,
      },
    })
    .output(documentedOutput(getAvailableUpdatesOutput))
    .query(async () => {
      try {
        const handler = updateCheckerRequestHandler.handler({});
        const data = await handler.getDataAsync();
        return data.data.availableUpdates;
      } catch (error) {
        logger.error(new Error("Failed to get available updates", { cause: error }));
        return undefined; // We return undefined to not show the indicator in the UI
      }
    }),
});
