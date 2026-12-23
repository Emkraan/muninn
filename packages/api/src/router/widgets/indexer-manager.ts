import { TRPCError } from "@trpc/server";

import { getIntegrationKindsByCategory } from "@homarr/definitions";
import { createIntegrationAsync } from "@homarr/integrations";
import { indexerManagerRequestHandler } from "@homarr/request-handler/indexer-manager";

import type { IntegrationAction } from "../../middlewares/integration";
import { createManyIntegrationMiddleware } from "../../middlewares/integration";
import { settleIntegrationQueries } from "../../settle-integrations";
import { createTRPCRouter, protectedProcedure, publicProcedure } from "../../trpc";
import { z } from "zod/v4";
import { documentedOutput } from "../../documented-output";
import { indexerManagerGetIndexersStatusOutput } from "../../output-schemas/widgets/indexer-manager";

const createIndexerManagerIntegrationMiddleware = (action: IntegrationAction) =>
  createManyIntegrationMiddleware(action, ...getIntegrationKindsByCategory("indexerManager"));

export const indexerManagerRouter = createTRPCRouter({
  getIndexersStatus: publicProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/widgets/indexers",
        operationId: "list_indexers",
        summary: "List indexers and whether each one works.",
        tags: ["widgets"],
        protect: true,
      },
      access: "Use access to each integration named, or a board you can see that shows it.",
    })
    .concat(createIndexerManagerIntegrationMiddleware("query"))
    .output(documentedOutput(indexerManagerGetIndexersStatusOutput))
    .query(async ({ ctx }) => {
      return await settleIntegrationQueries(ctx.integrations, async (integration) => {
        const innerHandler = indexerManagerRequestHandler.handler(integration, {});
        const { data: indexers } = await innerHandler.getDataAsync();

        return {
          integrationId: integration.id,
          indexers,
        };
      });
    }),
  testAllIndexers: protectedProcedure
    .meta({
      openapi: {
        method: "POST",
        path: "/api/v1/widgets/indexers/test",
        operationId: "test_indexers",
        summary: "Test every indexer.",
        tags: ["widgets"],
        protect: true,
      },
      access: "Interact access to each integration named.",
    })
    .concat(createIndexerManagerIntegrationMiddleware("interact"))
    .output(documentedOutput(z.void()))
    .mutation(async ({ ctx }) => {
      await Promise.all(
        ctx.integrations.map(async (integration) => {
          const client = await createIntegrationAsync(integration);
          await client.testAllAsync().catch((err) => {
            throw new TRPCError({
              code: "INTERNAL_SERVER_ERROR",
              message: `Failed to test all indexers for ${integration.name} (${integration.id})`,
              cause: err,
            });
          });
        }),
      );
    }),
});
