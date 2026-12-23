import { paperlessNgxStatsRequestHandler } from "@homarr/request-handler/paperless-ngx";

import { createOneIntegrationMiddleware } from "../../middlewares/integration";
import { createTRPCRouter, publicProcedure } from "../../trpc";
import { documentedOutput } from "../../documented-output";
import { paperlessNgxGetStatsOutput } from "../../output-schemas/widgets/paperless-ngx";

export const paperlessNgxRouter = createTRPCRouter({
  getStats: publicProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/widgets/paperless-ngx/stats",
        operationId: "get_paperless_stats",
        summary: "Count the documents, tags and senders in Paperless-ngx.",
        tags: ["widgets"],
        protect: true,
      },
      access: "Use access to the integration, or a board you can see that shows it.",
    })
    .concat(createOneIntegrationMiddleware("query", "paperlessNgx"))
    .output(documentedOutput(paperlessNgxGetStatsOutput))
    .query(async ({ ctx }) => {
      const innerHandler = paperlessNgxStatsRequestHandler.handler(ctx.integration, {});
      const data = await innerHandler.getDataAsync();
      return data.data;
    }),
});
