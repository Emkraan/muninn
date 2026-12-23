import { patchmonStatsRequestHandler } from "@homarr/request-handler/patchmon";

import { createOneIntegrationMiddleware } from "../../middlewares/integration";
import { createTRPCRouter, protectedProcedure } from "../../trpc";
import { documentedOutput } from "../../documented-output";
import { patchmonGetStatsOutput } from "../../output-schemas/widgets/patchmon";

export const patchmonRouter = createTRPCRouter({
  getStats: protectedProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/widgets/patchmon/stats",
        operationId: "get_patchmon_stats",
        summary: "Count the hosts that need updates in PatchMon.",
        tags: ["widgets"],
        protect: true,
      },
      access: "Use access to the integration, or a board you can see that shows it.",
      mcp: {
        enabled: true,
        description:
          "Get PatchMon host patch statistics including total hosts, hosts needing updates, security update counts, up-to-date hosts, outdated packages, repositories, and OS distribution. REQUIRED: integrationId (single PatchMon integration ID from integration_all). Requires authenticated session (API key or browser login) and integration query access.",
      },
    })
    .concat(createOneIntegrationMiddleware("query", "patchmon"))
    .output(documentedOutput(patchmonGetStatsOutput))
    .query(async ({ ctx }) => {
      const innerHandler = patchmonStatsRequestHandler.handler(ctx.integration, {});
      const { data } = await innerHandler.getDataAsync();
      return data;
    }),
});
