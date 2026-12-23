import { coolifyRequestHandler } from "@homarr/request-handler/coolify";

import { createManyIntegrationMiddleware } from "../../middlewares/integration";
import { settleIntegrationQueries } from "../../settle-integrations";
import { createTRPCRouter, publicProcedure } from "../../trpc";
import { documentedOutput } from "../../documented-output";
import { coolifyGetInstancesInfoOutput } from "../../output-schemas/widgets/coolify";

export const coolifyRouter = createTRPCRouter({
  getInstancesInfo: publicProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/widgets/coolify/instances",
        operationId: "list_coolify_instances",
        summary: "Show Coolify servers with their applications and services.",
        tags: ["widgets"],
        protect: true,
      },
      access: "Use access to each integration named, or a board you can see that shows it.",
    })
    .concat(createManyIntegrationMiddleware("query", "coolify"))
    .output(documentedOutput(coolifyGetInstancesInfoOutput))
    .query(async ({ ctx }) => {
      return await settleIntegrationQueries(ctx.integrations, async (integration) => {
        const innerHandler = coolifyRequestHandler.handler(integration, {});
        const { data, timestamp } = await innerHandler.getDataAsync();

        return {
          integrationId: integration.id,
          integrationName: integration.name,
          integrationUrl: integration.url,
          instanceInfo: data,
          updatedAt: timestamp,
        };
      });
    }),
});
