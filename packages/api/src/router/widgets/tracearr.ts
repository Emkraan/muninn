import { tracearrRequestHandler } from "@homarr/request-handler/tracearr";

import { createManyIntegrationMiddleware } from "../../middlewares/integration";
import { settleIntegrationQueries } from "../../settle-integrations";
import { createTRPCRouter, publicProcedure } from "../../trpc";
import { documentedOutput } from "../../documented-output";
import { tracearrGetDashboardOutput } from "../../output-schemas/widgets/tracearr";

export const tracearrRouter = createTRPCRouter({
  getDashboard: publicProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/widgets/tracearr",
        operationId: "get_tracearr_dashboard",
        summary: "Show streams, people and rule violations in Tracearr.",
        tags: ["widgets"],
        protect: true,
      },
      access: "Use access to each integration named, or a board you can see that shows it.",
    })
    .concat(createManyIntegrationMiddleware("query", "tracearr"))
    .output(documentedOutput(tracearrGetDashboardOutput))
    .query(async ({ ctx }) => {
      return await settleIntegrationQueries(ctx.integrations, async (integration) => {
        const innerHandler = tracearrRequestHandler.handler(integration, {});
        const { data, timestamp } = await innerHandler.getDataAsync();

        return {
          integrationId: integration.id,
          integrationName: integration.name,
          integrationUrl: integration.url,
          dashboard: data,
          updatedAt: timestamp,
        };
      });
    }),
});
