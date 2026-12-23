import { audiobookshelfRequestHandler } from "@homarr/request-handler/audiobookshelf";
import { navidromeRequestHandler } from "@homarr/request-handler/navidrome";

import { createOneIntegrationMiddleware } from "../../middlewares/integration";
import { createTRPCRouter, publicProcedure } from "../../trpc";
import { documentedOutput } from "../../documented-output";
import { audioStatsGetStatsOutput } from "../../output-schemas/widgets/audio-stats";

export const audioStatsRouter = createTRPCRouter({
  getStats: publicProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/widgets/audio-stats",
        operationId: "get_audio_library_stats",
        summary: "Count the music or audiobooks in a library and show what is playing.",
        tags: ["widgets"],
        protect: true,
      },
      access: "Use access to the integration, or a board you can see that shows it.",
    })
    .concat(createOneIntegrationMiddleware("query", "navidrome", "audiobookshelf"))
    .output(documentedOutput(audioStatsGetStatsOutput))
    .query(async ({ ctx }) => {
      const { kind } = ctx.integration;

      const fetchByKind = {
        navidrome: async () => {
          const handler = navidromeRequestHandler.handler({ ...ctx.integration, kind: "navidrome" as const }, {});
          return (await handler.getDataAsync()).data;
        },
        audiobookshelf: async () => {
          const handler = audiobookshelfRequestHandler.handler(
            { ...ctx.integration, kind: "audiobookshelf" as const },
            {},
          );
          return (await handler.getDataAsync()).data;
        },
      } as const;

      return { kind, data: await fetchByKind[kind]() };
    }),
});
