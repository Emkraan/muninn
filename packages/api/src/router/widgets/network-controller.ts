import { getIntegrationKindsByCategory } from "@homarr/definitions";
import { networkControllerRequestHandler } from "@homarr/request-handler/network-controller";

import { createManyIntegrationMiddleware } from "../../middlewares/integration";
import { settleIntegrationQueries } from "../../settle-integrations";
import { createTRPCRouter, publicProcedure } from "../../trpc";
import { documentedOutput } from "../../documented-output";
import { networkControllerSummaryOutput } from "../../output-schemas/widgets/network-controller";

export const networkControllerRouter = createTRPCRouter({
  summary: publicProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/widgets/network-controller/summary",
        operationId: "get_network_summary",
        summary: "Show the state of the network and how many clients it has.",
        tags: ["widgets"],
        protect: true,
      },
      access: "Use access to each integration named, or a board you can see that shows it.",
    })
    .concat(createManyIntegrationMiddleware("query", ...getIntegrationKindsByCategory("networkController")))
    .output(documentedOutput(networkControllerSummaryOutput))
    .query(async ({ ctx }) => {
      return await settleIntegrationQueries(ctx.integrations, async (integration) => {
        const innerHandler = networkControllerRequestHandler.handler(integration, {});
        const { data, timestamp } = await innerHandler.getDataAsync();

        return {
          integration: {
            id: integration.id,
            name: integration.name,
            kind: integration.kind,
          },
          summary: data,
          updatedAt: timestamp,
        };
      });
    }),
});
