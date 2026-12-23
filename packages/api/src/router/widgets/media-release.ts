import { getIntegrationKindsByCategory } from "@homarr/definitions";
import { mediaReleaseRequestHandler } from "@homarr/request-handler/media-release";

import { createManyIntegrationMiddleware } from "../../middlewares/integration";
import { settleIntegrationQueries } from "../../settle-integrations";
import { createTRPCRouter, publicProcedure } from "../../trpc";
import { documentedOutput } from "../../documented-output";
import { mediaReleaseGetMediaReleasesOutput } from "../../output-schemas/widgets/media-release";

export const mediaReleaseRouter = createTRPCRouter({
  getMediaReleases: publicProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/widgets/media-releases",
        operationId: "list_media_releases",
        summary: "List what was newly added to the media servers.",
        tags: ["widgets"],
        protect: true,
      },
      access: "Use access to each integration named, or a board you can see that shows it.",
    })
    .concat(createManyIntegrationMiddleware("query", ...getIntegrationKindsByCategory("mediaRelease")))
    .output(documentedOutput(mediaReleaseGetMediaReleasesOutput))
    .query(async ({ ctx }) => {
      const results = await settleIntegrationQueries(ctx.integrations, async (integration) => {
        const innerHandler = mediaReleaseRequestHandler.handler(integration, {});
        const { data, timestamp } = await innerHandler.getDataAsync();

        return {
          integration: {
            id: integration.id,
            name: integration.name,
            kind: integration.kind,
            updatedAt: timestamp,
          },
          releases: data,
        };
      });
      return results.flatMap((result) =>
        result.releases.map((release) => ({
          ...release,
          integration: result.integration,
        })),
      );
    }),
});
