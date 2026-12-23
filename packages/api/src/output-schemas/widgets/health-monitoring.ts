import { z } from "zod/v4";

export const healthMonitoringGetSystemHealthStatusOutput = z.array(
  z.object({
    integrationId: z.string(),
    integrationName: z.string(),
    healthInfo: z.object({
      version: z.string(),
      cpuModelName: z.string(),
      cpuUtilization: z.number(),
      memUsedInBytes: z.number(),
      memAvailableInBytes: z.number(),
      uptime: z.number(),
      network: z.object({ up: z.number(), down: z.number() }).nullable(),
      loadAverage: z.object({ "1min": z.number(), "5min": z.number(), "15min": z.number() }).nullable(),
      rebootRequired: z.boolean(),
      availablePkgUpdates: z.number(),
      cpuTemp: z.number().optional(),
      fileSystem: z.array(
        z.object({ deviceName: z.string(), used: z.string(), available: z.string(), percentage: z.number() }),
      ),
      smart: z.array(
        z.object({
          deviceName: z.string(),
          temperature: z.number().nullable(),
          overallStatus: z.string(),
          healthy: z.boolean(),
        }),
      ),
      gpu: z.array(
        z.object({
          gpuId: z.string(),
          name: z.string(),
          memoryUtilization: z.number(),
          processorUtilization: z.number(),
          temperature: z.number().nullable(),
          fanSpeed: z.number().nullable(),
        }),
      ),
    }),
    updatedAt: z.date(),
  }),
);

export const healthMonitoringGetClusterHealthStatusOutput = z.object({
  nodes: z.array(
    z.object({
      id: z.string(),
      cpu: z.object({ utilization: z.number(), cores: z.number() }),
      memory: z.object({ used: z.number(), total: z.number() }),
      storage: z.object({
        used: z.number(),
        total: z.number(),
        read: z.number().nullable(),
        write: z.number().nullable(),
      }),
      network: z.object({ in: z.number().nullable(), out: z.number().nullable() }),
      uptime: z.number(),
      haState: z.string().nullable(),
      type: z.literal("node"),
      name: z.string(),
      node: z.string(),
      isRunning: z.boolean(),
      status: z.string(),
    }),
  ),
  lxcs: z.array(
    z.object({
      vmId: z.number(),
      id: z.string(),
      cpu: z.object({ utilization: z.number(), cores: z.number() }),
      memory: z.object({ used: z.number(), total: z.number() }),
      storage: z.object({
        used: z.number(),
        total: z.number(),
        read: z.number().nullable(),
        write: z.number().nullable(),
      }),
      network: z.object({ in: z.number().nullable(), out: z.number().nullable() }),
      uptime: z.number(),
      haState: z.string().nullable(),
      type: z.literal("lxc"),
      name: z.string(),
      node: z.string(),
      isRunning: z.boolean(),
      status: z.string(),
    }),
  ),
  vms: z.array(
    z.object({
      vmId: z.number(),
      id: z.string(),
      cpu: z.object({ utilization: z.number(), cores: z.number() }),
      memory: z.object({ used: z.number(), total: z.number() }),
      storage: z.object({
        used: z.number(),
        total: z.number(),
        read: z.number().nullable(),
        write: z.number().nullable(),
      }),
      network: z.object({ in: z.number().nullable(), out: z.number().nullable() }),
      uptime: z.number(),
      haState: z.string().nullable(),
      type: z.literal("qemu"),
      name: z.string(),
      node: z.string(),
      isRunning: z.boolean(),
      status: z.string(),
    }),
  ),
  storages: z.array(
    z.object({
      id: z.string(),
      storagePlugin: z.string(),
      used: z.number(),
      total: z.number(),
      isShared: z.boolean(),
      type: z.literal("storage"),
      name: z.string(),
      node: z.string(),
      isRunning: z.boolean(),
      status: z.string(),
    }),
  ),
});
