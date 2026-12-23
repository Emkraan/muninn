import { z } from "zod/v4";

import { getIntegrationKindsByCategory } from "@homarr/definitions";
import { createIntegrationAsync, downloadClientItemSchema } from "@homarr/integrations";
import { downloadClientRequestHandler } from "@homarr/request-handler/downloads";

import type { IntegrationAction } from "../../middlewares/integration";
import { createManyIntegrationMiddleware } from "../../middlewares/integration";
import { settleIntegrationQueries } from "../../settle-integrations";
import { createTRPCRouter, protectedProcedure, publicProcedure } from "../../trpc";
import { documentedOutput } from "../../documented-output";
import { downloadsGetJobsAndStatusesOutput } from "../../output-schemas/widgets/downloads";

const createDownloadClientIntegrationMiddleware = (action: IntegrationAction) =>
  createManyIntegrationMiddleware(action, ...getIntegrationKindsByCategory("downloadClient"));

export const downloadsRouter = createTRPCRouter({
  getJobsAndStatuses: publicProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/widgets/downloads",
        operationId: "list_downloads",
        summary: "List downloads and the speed of each download client.",
        tags: ["widgets"],
        protect: true,
      },
      access: "Use access to each integration named, or a board you can see that shows it.",
      mcp: {
        enabled: true,
        description:
          "Get active download jobs and queue status from connected download clients (qBittorrent, SABnzbd, Transmission, Deluge, NZBGet). REQUIRED: integrationIds (array of download client integration IDs from integration_all). OPTIONAL: limitPerIntegration (number, default 50)",
      },
    })
    .concat(createDownloadClientIntegrationMiddleware("query"))
    .input(
      z.object({
        limitPerIntegration: z.number().default(50).describe("The most items to return for each download client."),
      }),
    )
    .output(documentedOutput(downloadsGetJobsAndStatusesOutput))
    .query(async ({ ctx, input }) => {
      return await settleIntegrationQueries(ctx.integrations, async (integration) => {
        const innerHandler = downloadClientRequestHandler.handler(integration, { limit: input.limitPerIntegration });
        const { data, timestamp } = await innerHandler.getDataAsync();
        return {
          integration: { id: integration.id, name: integration.name, kind: integration.kind, updatedAt: timestamp },
          data,
        };
      });
    }),
  pause: protectedProcedure
    .meta({
      openapi: {
        method: "POST",
        path: "/api/v1/widgets/downloads/pause",
        operationId: "pause_downloads",
        summary: "Pause every download of the clients named.",
        tags: ["widgets"],
        protect: true,
      },
      access: "Interact access to each integration named.",
      mcp: {
        enabled: true,
        description:
          "Pause all download queues across connected download clients. REQUIRED: integrationIds (array of download client integration IDs from integration_all)",
      },
    })
    .concat(createDownloadClientIntegrationMiddleware("interact"))
    .output(documentedOutput(z.void()))
    .mutation(async ({ ctx }) => {
      await Promise.all(
        ctx.integrations.map(async (integration) => {
          const integrationInstance = await createIntegrationAsync(integration);
          await integrationInstance.pauseQueueAsync();
        }),
      );
      downloadClientRequestHandler.invalidateCache();
    }),
  pauseItem: protectedProcedure
    .meta({
      openapi: {
        method: "POST",
        path: "/api/v1/widgets/downloads/pause-item",
        operationId: "pause_download",
        summary: "Pause one download.",
        tags: ["widgets"],
        protect: true,
      },
      access: "Interact access to each integration named.",
    })
    .concat(createDownloadClientIntegrationMiddleware("interact"))
    .input(z.object({ item: downloadClientItemSchema }))
    .output(documentedOutput(z.void()))
    .mutation(async ({ ctx, input }) => {
      await Promise.all(
        ctx.integrations.map(async (integration) => {
          const integrationInstance = await createIntegrationAsync(integration);
          await integrationInstance.pauseItemAsync(input.item);
        }),
      );
      downloadClientRequestHandler.invalidateCache();
    }),
  resume: protectedProcedure
    .meta({
      openapi: {
        method: "POST",
        path: "/api/v1/widgets/downloads/resume",
        operationId: "resume_downloads",
        summary: "Resume every download of the clients named.",
        tags: ["widgets"],
        protect: true,
      },
      access: "Interact access to each integration named.",
      mcp: {
        enabled: true,
        description:
          "Resume all download queues across connected download clients. REQUIRED: integrationIds (array of download client integration IDs from integration_all)",
      },
    })
    .concat(createDownloadClientIntegrationMiddleware("interact"))
    .output(documentedOutput(z.void()))
    .mutation(async ({ ctx }) => {
      await Promise.all(
        ctx.integrations.map(async (integration) => {
          const integrationInstance = await createIntegrationAsync(integration);
          await integrationInstance.resumeQueueAsync();
        }),
      );
      downloadClientRequestHandler.invalidateCache();
    }),
  resumeItem: protectedProcedure
    .meta({
      openapi: {
        method: "POST",
        path: "/api/v1/widgets/downloads/resume-item",
        operationId: "resume_download",
        summary: "Resume one download.",
        tags: ["widgets"],
        protect: true,
      },
      access: "Interact access to each integration named.",
    })
    .concat(createDownloadClientIntegrationMiddleware("interact"))
    .input(z.object({ item: downloadClientItemSchema }))
    .output(documentedOutput(z.void()))
    .mutation(async ({ ctx, input }) => {
      await Promise.all(
        ctx.integrations.map(async (integration) => {
          const integrationInstance = await createIntegrationAsync(integration);
          await integrationInstance.resumeItemAsync(input.item);
        }),
      );
      downloadClientRequestHandler.invalidateCache();
    }),
  deleteItem: protectedProcedure
    .meta({
      openapi: {
        method: "POST",
        path: "/api/v1/widgets/downloads/delete-item",
        operationId: "delete_download",
        summary: "Remove one download and, if asked, its files.",
        tags: ["widgets"],
        protect: true,
      },
      access: "Interact access to each integration named.",
      confirm: "Remove this download? Its files are deleted too when fromDisk is true.",
    })
    .concat(createDownloadClientIntegrationMiddleware("interact"))
    .input(z.object({ item: downloadClientItemSchema, fromDisk: z.boolean() }))
    .output(documentedOutput(z.void()))
    .mutation(async ({ ctx, input }) => {
      await Promise.all(
        ctx.integrations.map(async (integration) => {
          const integrationInstance = await createIntegrationAsync(integration);
          await integrationInstance.deleteItemAsync(input.item, input.fromDisk);
        }),
      );
      downloadClientRequestHandler.invalidateCache();
    }),
});
