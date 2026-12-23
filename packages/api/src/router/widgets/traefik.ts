import { traefikRequestHandler } from "@homarr/request-handler/traefik";

import { createManyIntegrationMiddleware } from "../../middlewares/integration";
import { settleIntegrationQueries } from "../../settle-integrations";
import { createTRPCRouter, publicProcedure } from "../../trpc";
import { documentedOutput } from "../../documented-output";
import { traefikGetDashboardOutput } from "../../output-schemas/widgets/traefik";

export const traefikRouter = createTRPCRouter({
  getDashboard: publicProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/widgets/traefik",
        operationId: "get_traefik_overview",
        summary: "Count the routers, services and errors in Traefik.",
        tags: ["widgets"],
        protect: true,
      },
      access: "Use access to each integration named, or a board you can see that shows it.",
      mcp: {
        enabled: true,
        description:
          "Retrieve Traefik dashboard data, including routers, services, middlewares, and entry points, for the given integration IDs.",
      },
    })
    .concat(createManyIntegrationMiddleware("query", "traefik"))
    .output(documentedOutput(traefikGetDashboardOutput))
    .query(async ({ ctx }) => {
      return await settleIntegrationQueries(ctx.integrations, async (integration) => {
        const innerHandler = traefikRequestHandler.handler(integration, {});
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
