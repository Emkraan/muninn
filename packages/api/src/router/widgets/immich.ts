import { z } from "zod/v4";

import { getIntegrationKindsByCategory } from "@homarr/definitions";
import {
  immichAlbumRequestHandler,
  immichAlbumsRequestHandler,
  immichStatsRequestHandler,
} from "@homarr/request-handler/immich";

import type { IntegrationAction } from "../../middlewares/integration";
import { createOneIntegrationMiddleware } from "../../middlewares/integration";
import { createTRPCRouter, publicProcedure } from "../../trpc";
import { documentedOutput } from "../../documented-output";
import {
  immichGetServerStatsOutput,
  immichGetAlbumOutput,
  immichGetAlbumsOutput,
} from "../../output-schemas/widgets/immich";

const createImmichIntegrationMiddleware = (action: IntegrationAction) =>
  createOneIntegrationMiddleware(action, ...getIntegrationKindsByCategory("photoService"));

export const immichRouter = createTRPCRouter({
  getServerStats: publicProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/widgets/immich/stats",
        operationId: "get_immich_stats",
        summary: "Count the photos and videos in Immich.",
        tags: ["widgets"],
        protect: true,
      },
      access: "Use access to the integration, or a board you can see that shows it.",
    })
    .concat(createImmichIntegrationMiddleware("query"))
    .output(documentedOutput(immichGetServerStatsOutput))
    .query(async ({ ctx }) => {
      const innerHandler = immichStatsRequestHandler.handler(ctx.integration, {});
      const data = await innerHandler.getDataAsync();
      return data.data;
    }),

  getAlbum: publicProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/widgets/immich/albums/{albumId}",
        operationId: "get_immich_album",
        summary: "Show one Immich album with its photos.",
        tags: ["widgets"],
        protect: true,
      },
      access: "Use access to the integration, or a board you can see that shows it.",
    })
    .concat(createImmichIntegrationMiddleware("query"))
    .input(
      z.object({
        albumId: z.string(),
      }),
    )
    .output(documentedOutput(immichGetAlbumOutput))
    .query(async ({ ctx, input }) => {
      const innerHandler = immichAlbumRequestHandler.handler(ctx.integration, { albumId: input.albumId });
      const data = await innerHandler.getDataAsync();
      return data.data;
    }),

  getAlbums: publicProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/widgets/immich/albums",
        operationId: "list_immich_albums",
        summary: "List Immich albums.",
        tags: ["widgets"],
        protect: true,
      },
      access: "Use access to the integration, or a board you can see that shows it.",
    })
    .concat(createImmichIntegrationMiddleware("query"))
    .output(documentedOutput(immichGetAlbumsOutput))
    .query(async ({ ctx }) => {
      const innerHandler = immichAlbumsRequestHandler.handler(ctx.integration, {});
      const data = await innerHandler.getDataAsync();
      return data.data;
    }),
});
