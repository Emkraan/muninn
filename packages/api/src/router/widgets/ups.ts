import { getIntegrationKindsByCategory } from "@homarr/definitions";
import { upsSummariesRequestHandler } from "@homarr/request-handler/ups";

import { createManyIntegrationMiddleware } from "../../middlewares/integration";
import { settleIntegrationQueries } from "../../settle-integrations";
import { createTRPCRouter, publicProcedure } from "../../trpc";
import { documentedOutput } from "../../documented-output";
import { upsGetSummariesOutput } from "../../output-schemas/widgets/ups";

export const upsRouter = createTRPCRouter({
  getSummaries: publicProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/widgets/ups",
        operationId: "list_ups_status",
        summary: "Show the charge and load of battery backups.",
        tags: ["widgets"],
        protect: true,
      },
      access: "Use access to each integration named, or a board you can see that shows it.",
    })
    .concat(createManyIntegrationMiddleware("query", ...getIntegrationKindsByCategory("ups")))
    .output(documentedOutput(upsGetSummariesOutput))
    .query(async ({ ctx }) => {
      return await settleIntegrationQueries(ctx.integrations, async (integration) => {
        const innerHandler = upsSummariesRequestHandler.handler(integration, {});
        const { data, timestamp } = await innerHandler.getDataAsync();

        return {
          integrationId: integration.id,
          integrationName: integration.name,
          integrationUrl: integration.url,
          summaries: data,
          updatedAt: timestamp,
        };
      });
    }),
});
