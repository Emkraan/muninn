import { z } from "zod/v4";

import { getIntegrationKindsByCategory } from "@homarr/definitions";
import { createIntegrationAsync } from "@homarr/integrations";
import { smartHomeEntityStateRequestHandler } from "@homarr/request-handler/smart-home-entity-state";

import type { IntegrationAction } from "../../middlewares/integration";
import { createOneIntegrationMiddleware } from "../../middlewares/integration";
import { createTRPCRouter, protectedProcedure, publicProcedure } from "../../trpc";
import { documentedOutput } from "../../documented-output";

const createSmartHomeIntegrationMiddleware = (action: IntegrationAction) =>
  createOneIntegrationMiddleware(action, ...getIntegrationKindsByCategory("smartHomeServer"));

export const smartHomeRouter = createTRPCRouter({
  entityState: publicProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/widgets/smart-home/entities/{entityId}",
        operationId: "get_smart_home_entity_state",
        summary: "Show the state of one smart home entity.",
        tags: ["widgets"],
        protect: true,
      },
      access: "Use access to the integration, or a board you can see that shows it.",
      mcp: {
        enabled: true,
        description:
          "Get the current state of a Home Assistant entity (light, switch, sensor, etc.). REQUIRED: integrationId (Home Assistant integration ID from integration_all), entityId (e.g. 'light.living_room', 'switch.fan')",
      },
    })
    .input(z.object({ entityId: z.string() }))
    .concat(createSmartHomeIntegrationMiddleware("query"))
    .output(documentedOutput(z.string()))
    .query(async ({ ctx: { integration }, input }) => {
      const innerHandler = smartHomeEntityStateRequestHandler.handler(integration, { entityId: input.entityId });
      const { data } = await innerHandler.getDataAsync();
      return data;
    }),
  switchEntity: protectedProcedure
    .meta({
      openapi: {
        method: "POST",
        path: "/api/v1/widgets/smart-home/entities/{entityId}/switch",
        operationId: "switch_smart_home_entity",
        summary: "Switch one smart home entity.",
        tags: ["widgets"],
        protect: true,
      },
      access: "Interact access to the integration.",
      mcp: {
        enabled: true,
        description:
          "Toggle a Home Assistant entity (turn on/off a light, switch, etc.). REQUIRED: integrationId (Home Assistant integration ID from integration_all), entityId (e.g. 'light.living_room')",
      },
    })
    .concat(createSmartHomeIntegrationMiddleware("interact"))
    .input(z.object({ entityId: z.string() }))
    .output(documentedOutput(z.boolean()))
    .mutation(async ({ ctx: { integration }, input }) => {
      const client = await createIntegrationAsync(integration);
      const success = await client.triggerToggleAsync(input.entityId);

      return success;
    }),
  executeAutomation: protectedProcedure
    .meta({
      openapi: {
        method: "POST",
        path: "/api/v1/widgets/smart-home/automations/{automationId}/run",
        operationId: "run_smart_home_automation",
        summary: "Run one smart home automation.",
        tags: ["widgets"],
        protect: true,
      },
      access: "Interact access to the integration.",
      mcp: {
        enabled: true,
        description:
          "Trigger a Home Assistant automation by its ID. REQUIRED: integrationId (Home Assistant integration ID from integration_all), automationId (the automation entity ID)",
      },
    })
    .concat(createSmartHomeIntegrationMiddleware("interact"))
    .input(z.object({ automationId: z.string() }))
    .output(documentedOutput(z.void()))
    .mutation(async ({ ctx: { integration }, input }) => {
      const client = await createIntegrationAsync(integration);
      await client.triggerAutomationAsync(input.automationId);
    }),
});
