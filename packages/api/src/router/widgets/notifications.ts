import { getIntegrationKindsByCategory } from "@homarr/definitions";
import { notificationsRequestHandler } from "@homarr/request-handler/notifications";

import type { IntegrationAction } from "../../middlewares/integration";
import { createManyIntegrationMiddleware } from "../../middlewares/integration";
import { settleIntegrationQueries } from "../../settle-integrations";
import { createTRPCRouter, publicProcedure } from "../../trpc";
import { documentedOutput } from "../../documented-output";
import { notificationsGetNotificationsOutput } from "../../output-schemas/widgets/notifications";

const createNotificationsIntegrationMiddleware = (action: IntegrationAction) =>
  createManyIntegrationMiddleware(action, ...getIntegrationKindsByCategory("notifications"));

export const notificationsRouter = createTRPCRouter({
  getNotifications: publicProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/widgets/notifications",
        operationId: "list_notifications",
        summary: "List notifications from the services named.",
        tags: ["widgets"],
        protect: true,
      },
      access: "Use access to each integration named, or a board you can see that shows it.",
    })
    .unstable_concat(createNotificationsIntegrationMiddleware("query"))
    .output(documentedOutput(notificationsGetNotificationsOutput))
    .query(async ({ ctx }) => {
      return await settleIntegrationQueries(ctx.integrations, async (integration) => {
        const innerHandler = notificationsRequestHandler.handler(integration, {});
        const { data, timestamp } = await innerHandler.getDataAsync();

        return {
          integration: {
            id: integration.id,
            name: integration.name,
            kind: integration.kind,
            updatedAt: timestamp,
          },
          data,
        };
      });
    }),
});
