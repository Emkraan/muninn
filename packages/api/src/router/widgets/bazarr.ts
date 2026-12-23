import { bazarrBadgesRequestHandler } from "@homarr/request-handler/bazarr";

import { createOneIntegrationMiddleware } from "../../middlewares/integration";
import { createTRPCRouter, publicProcedure } from "../../trpc";
import { documentedOutput } from "../../documented-output";
import { bazarrGetBadgesOutput } from "../../output-schemas/widgets/bazarr";

export const bazarrRouter = createTRPCRouter({
  getBadges: publicProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/widgets/bazarr/badges",
        operationId: "get_bazarr_badges",
        summary: "Count the missing subtitles in Bazarr.",
        tags: ["widgets"],
        protect: true,
      },
      access: "Use access to the integration, or a board you can see that shows it.",
      mcp: {
        enabled: true,
        description:
          "Get missing subtitle counts, provider issues, and health warnings for a Bazarr integration. REQUIRED: integrationId from integration_all",
      },
    })
    .concat(createOneIntegrationMiddleware("query", "bazarr"))
    .output(documentedOutput(bazarrGetBadgesOutput))
    .query(async ({ ctx }) => {
      const innerHandler = bazarrBadgesRequestHandler.handler(ctx.integration, {});
      const data = await innerHandler.getDataAsync();
      return data.data;
    }),
});
