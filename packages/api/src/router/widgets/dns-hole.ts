import { z } from "zod/v4";

import { getIntegrationKindsByCategory } from "@homarr/definitions";
import { createIntegrationAsync } from "@homarr/integrations";
import { dnsHoleRequestHandler } from "@homarr/request-handler/dns-hole";

import { createManyIntegrationMiddleware, createOneIntegrationMiddleware } from "../../middlewares/integration";
import { settleIntegrationQueries } from "../../settle-integrations";
import { createTRPCRouter, protectedProcedure, publicProcedure } from "../../trpc";
import { documentedOutput } from "../../documented-output";
import { dnsHoleSummaryOutput } from "../../output-schemas/widgets/dns-hole";

export const dnsHoleRouter = createTRPCRouter({
  summary: publicProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/widgets/dns-hole/summary",
        operationId: "get_dns_hole_summary",
        summary: "Show how many DNS queries were blocked.",
        tags: ["widgets"],
        protect: true,
      },
      access: "Use access to each integration named, or a board you can see that shows it.",
      mcp: {
        enabled: true,
        description:
          "Get DNS blocking statistics from Pi-hole/AdGuard (queries, blocked, percentage). REQUIRED: integrationIds (array of Pi-hole/AdGuard integration IDs from integration_all)",
      },
    })
    .concat(createManyIntegrationMiddleware("query", ...getIntegrationKindsByCategory("dnsHole")))
    .output(documentedOutput(dnsHoleSummaryOutput))
    .query(async ({ ctx }) => {
      return await settleIntegrationQueries(ctx.integrations, async (integration) => {
        const { data, timestamp } = await dnsHoleRequestHandler.handler(integration, {}).getDataAsync();
        return {
          integration: { id: integration.id, name: integration.name, kind: integration.kind, updatedAt: timestamp },
          summary: data,
        };
      });
    }),

  enable: protectedProcedure
    .meta({
      openapi: {
        method: "POST",
        path: "/api/v1/widgets/dns-hole/enable",
        operationId: "enable_dns_blocking",
        summary: "Turn DNS blocking on.",
        tags: ["widgets"],
        protect: true,
      },
      access: "Interact access to the integration.",
      mcp: {
        enabled: true,
        description:
          "Enable DNS blocking on Pi-hole/AdGuard. REQUIRED: integrationId (single Pi-hole/AdGuard integration ID from integration_all)",
      },
    })
    .concat(createOneIntegrationMiddleware("interact", ...getIntegrationKindsByCategory("dnsHole")))
    .output(documentedOutput(z.void()))
    .mutation(async ({ ctx: { integration } }) => {
      const client = await createIntegrationAsync(integration);
      await client.enableAsync();
    }),

  disable: protectedProcedure
    .meta({
      openapi: {
        method: "POST",
        path: "/api/v1/widgets/dns-hole/disable",
        operationId: "disable_dns_blocking",
        summary: "Turn DNS blocking off, for a while or until it is turned on again.",
        tags: ["widgets"],
        protect: true,
      },
      access: "Interact access to the integration.",
      mcp: {
        enabled: true,
        description:
          "Disable DNS blocking on Pi-hole/AdGuard. REQUIRED: integrationId (single integration ID). OPTIONAL: duration (number of seconds for temporary disable — omit for permanent disable)",
      },
    })
    .input(
      z.object({
        duration: z.number().optional().describe("Seconds until blocking starts again. Without it blocking stays off."),
      }),
    )
    .concat(createOneIntegrationMiddleware("interact", ...getIntegrationKindsByCategory("dnsHole")))
    .output(documentedOutput(z.void()))
    .mutation(async ({ ctx: { integration }, input }) => {
      const client = await createIntegrationAsync(integration);
      await client.disableAsync(input.duration);
    }),
});
