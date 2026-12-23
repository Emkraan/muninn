import { speedtestTrackerRequestHandler } from "@homarr/request-handler/speedtest-tracker";

import { createManyIntegrationMiddleware } from "../../middlewares/integration";
import { settleIntegrationQueries } from "../../settle-integrations";
import { createTRPCRouter, publicProcedure } from "../../trpc";
import { documentedOutput } from "../../documented-output";
import { speedtestTrackerGetDashboardOutput } from "../../output-schemas/widgets/speedtest-tracker";

export const speedtestTrackerRouter = createTRPCRouter({
  getDashboard: publicProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/widgets/speedtest-tracker",
        operationId: "get_speedtest_results",
        summary: "Show the latest and average internet speed results.",
        tags: ["widgets"],
        protect: true,
      },
      access: "Use access to each integration named, or a board you can see that shows it.",
    })
    .concat(createManyIntegrationMiddleware("query", "speedtestTracker"))
    .output(documentedOutput(speedtestTrackerGetDashboardOutput))
    .query(async ({ ctx }) => {
      return await settleIntegrationQueries(ctx.integrations, async (integration) => {
        const innerHandler = speedtestTrackerRequestHandler.handler(integration, {});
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
