import { z } from "zod/v4";

import { getIntegrationKindsByCategory } from "@homarr/definitions";
import { mediaOrganizerRequestHandler } from "@homarr/request-handler/media-organizer";

import { createManyIntegrationMiddleware } from "../../middlewares/integration";
import { createTRPCRouter, publicProcedure } from "../../trpc";
import { documentedOutput } from "../../documented-output";
import { mediaOrganizerGetDataOutput } from "../../output-schemas/widgets/media-organizer";

export const mediaOrganizerRouter = createTRPCRouter({
  getData: publicProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/widgets/media-organizer",
        operationId: "get_media_organizer_queue",
        summary: "List missing and queued films and episodes.",
        tags: ["widgets"],
        protect: true,
      },
      access: "Use access to each integration named, or a board you can see that shows it.",
      mcp: {
        enabled: true,
        description:
          "Get missing and queued movies/episodes from Radarr and Sonarr. Requires query (use) access to each integration. REQUIRED: integrationIds (array of Radarr/Sonarr integration IDs from integration_all). OPTIONAL: pageSize (1-50, default 10)",
      },
    })
    .concat(createManyIntegrationMiddleware("query", ...getIntegrationKindsByCategory("mediaOrganizer")))
    .input(z.object({ pageSize: z.number().min(1).max(50).default(10) }))
    .output(documentedOutput(mediaOrganizerGetDataOutput))
    .query(async ({ ctx, input }) => {
      const results = await Promise.all(
        ctx.integrations.map(async (integration) => {
          const innerHandler = mediaOrganizerRequestHandler.handler(integration, { pageSize: input.pageSize });
          const { data } = await innerHandler.getDataAsync();
          return {
            integrationId: integration.id,
            ...data,
          };
        }),
      );
      return results;
    }),
});
