import { getIntegrationKindsByCategory } from "@homarr/definitions";
import { vpnSummaryHandler } from "@homarr/request-handler/vpn";

import { createManyIntegrationMiddleware } from "../../middlewares/integration";
import { settleIntegrationQueries } from "../../settle-integrations";
import { createTRPCRouter, publicProcedure } from "../../trpc";
import { documentedOutput } from "../../documented-output";
import { vpnGetSummariesOutput } from "../../output-schemas/widgets/vpn";

export const vpnRouter = createTRPCRouter({
  getSummaries: publicProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/widgets/vpn",
        operationId: "list_vpn_status",
        summary: "Show the state and public address of VPN connections.",
        tags: ["widgets"],
        protect: true,
      },
      access: "Use access to each integration named, or a board you can see that shows it.",
    })
    .unstable_concat(createManyIntegrationMiddleware("query", ...getIntegrationKindsByCategory("vpn")))
    .output(documentedOutput(vpnGetSummariesOutput))
    .query(async ({ ctx }) => {
      return await settleIntegrationQueries(ctx.integrations, async (integration) => {
        const { data, timestamp } = await vpnSummaryHandler.handler(integration, {}).getDataAsync();
        return {
          integration: {
            id: integration.id,
            name: integration.name,
            kind: integration.kind,
            updatedAt: timestamp,
          },
          summary: data,
        };
      });
    }),
});
