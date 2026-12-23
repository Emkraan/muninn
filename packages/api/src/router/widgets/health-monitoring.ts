import { createIntegrationAsync } from "@homarr/integrations";
import { SynologyIntegration } from "@homarr/integrations";
import { clusterInfoRequestHandler, systemInfoRequestHandler } from "@homarr/request-handler/health-monitoring";

import { createManyIntegrationMiddleware, createOneIntegrationMiddleware } from "../../middlewares/integration";
import { settleIntegrationQueries } from "../../settle-integrations";
import { createTRPCRouter, publicProcedure } from "../../trpc";
import { z } from "zod/v4";
import { documentedOutput } from "../../documented-output";
import {
  healthMonitoringGetSystemHealthStatusOutput,
  healthMonitoringGetClusterHealthStatusOutput,
} from "../../output-schemas/widgets/health-monitoring";

const healthMonitoringIntegrationKinds = [
  "openmediavault",
  "dashDot",
  "truenas",
  "unraid",
  "glances",
  "synology",
  "mock",
] as const;

export const healthMonitoringRouter = createTRPCRouter({
  getSystemHealthStatus: publicProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/widgets/health-monitoring/systems",
        operationId: "list_system_health",
        summary: "Show the load, disks and temperature of servers.",
        tags: ["widgets"],
        protect: true,
      },
      access: "Use access to each integration named, or a board you can see that shows it.",
      mcp: {
        enabled: true,
        description:
          "Get system health status (CPU, memory, disk, network) from NAS/server monitoring integrations. REQUIRED: integrationIds (array of TrueNAS/Synology/Unraid/Glances/OpenMediaVault/DashDot integration IDs from integration_all)",
      },
    })
    .concat(createManyIntegrationMiddleware("query", ...healthMonitoringIntegrationKinds))
    .output(documentedOutput(healthMonitoringGetSystemHealthStatusOutput))
    .query(async ({ ctx }) => {
      return await settleIntegrationQueries(ctx.integrations, async (integration) => {
        const { data, timestamp } = await systemInfoRequestHandler.handler(integration, {}).getDataAsync();
        return {
          integrationId: integration.id,
          integrationName: integration.name,
          healthInfo: data,
          updatedAt: timestamp,
        };
      });
    }),
  listStorageVolumes: publicProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/widgets/health-monitoring/volumes",
        operationId: "list_storage_volumes",
        summary: "List the storage volumes of a Synology server.",
        tags: ["widgets"],
        protect: true,
      },
      access: "Use access to the integration, or a board you can see that shows it.",
      mcp: {
        enabled: true,
        description:
          "List storage volumes from a Synology DiskStation integration for widget configuration. REQUIRED: integrationId from integration_all (Synology integration only)",
      },
    })
    .concat(createOneIntegrationMiddleware("query", "synology"))
    .output(documentedOutput(z.array(z.object({ value: z.string(), label: z.string() }))))
    .query(async ({ ctx }) => {
      const integrationInstance = await createIntegrationAsync(ctx.integration);
      if (!(integrationInstance instanceof SynologyIntegration)) {
        throw new Error("Expected Synology integration");
      }

      return await integrationInstance.listStorageVolumesAsync();
    }),
  getClusterHealthStatus: publicProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/widgets/health-monitoring/cluster",
        operationId: "get_cluster_health",
        summary: "Show the nodes, machines and storage of a Proxmox cluster.",
        tags: ["widgets"],
        protect: true,
      },
      access: "Use access to the integration, or a board you can see that shows it.",
      mcp: {
        enabled: true,
        description:
          "Get Proxmox cluster health status including nodes, VMs, and resource usage. REQUIRED: integrationId (single Proxmox integration ID from integration_all)",
      },
    })
    .concat(createOneIntegrationMiddleware("query", "proxmox", "mock"))
    .output(documentedOutput(healthMonitoringGetClusterHealthStatusOutput))
    .query(async ({ ctx }) => {
      const innerHandler = clusterInfoRequestHandler.handler(ctx.integration, {});
      const { data } = await innerHandler.getDataAsync();
      return data;
    }),
});
