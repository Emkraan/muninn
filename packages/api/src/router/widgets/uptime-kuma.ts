import { uptimeKumaRequestHandler } from "@homarr/request-handler/uptime-kuma";

import { createManyIntegrationMiddleware } from "../../middlewares/integration";
import { settleIntegrationQueries } from "../../settle-integrations";
import { createTRPCRouter, publicProcedure } from "../../trpc";
import { documentedOutput } from "../../documented-output";
import { uptimeKumaGetDashboardOutput } from "../../output-schemas/widgets/uptime-kuma";

export const uptimeKumaRouter = createTRPCRouter({
  getDashboard: publicProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/widgets/uptime-kuma",
        operationId: "get_uptime_kuma_status",
        summary: "Show which Uptime Kuma monitors are up.",
        tags: ["widgets"],
        protect: true,
      },
      access: "Use access to each integration named, or a board you can see that shows it.",
    })
    .concat(createManyIntegrationMiddleware("query", "uptimeKuma"))
    .output(documentedOutput(uptimeKumaGetDashboardOutput))
    .query(async ({ ctx }) => {
      return await settleIntegrationQueries(ctx.integrations, async (integration) => {
        const innerHandler = uptimeKumaRequestHandler.handler(integration, {});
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
