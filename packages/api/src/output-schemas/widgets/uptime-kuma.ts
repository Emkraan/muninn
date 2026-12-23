import { z } from "zod/v4";

export const uptimeKumaGetDashboardOutput = z.array(
  z.object({
    integrationId: z.string(),
    integrationName: z.string(),
    integrationUrl: z.string(),
    dashboard: z.object({
      totalMonitors: z.number(),
      upCount: z.number(),
      downCount: z.number(),
      pausedCount: z.number(),
      averageUptimePercent: z.number(),
      monitors: z.array(
        z.object({
          id: z.number(),
          name: z.string(),
          status: z.enum(["paused", "up", "down"]),
          uptimePercent24h: z.number().nullable(),
        }),
      ),
    }),
    updatedAt: z.date(),
  }),
);
