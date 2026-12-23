import { z } from "zod/v4";

export const speedtestTrackerGetDashboardOutput = z.array(
  z.object({
    integrationId: z.string(),
    integrationName: z.string(),
    integrationUrl: z.string(),
    dashboard: z.object({
      latestResult: z
        .object({
          id: z.number(),
          ping: z.number().nullable(),
          healthy: z.boolean().nullable(),
          created_at: z.date(),
          download_bits: z.number().nullable().optional(),
          upload_bits: z.number().nullable().optional(),
        })
        .nullable(),
      stats: z
        .object({
          ping: z.object({ avg: z.number(), min: z.number(), max: z.number() }),
          download: z.object({ avg: z.number(), min: z.number(), max: z.number(), avg_bits: z.number().optional() }),
          upload: z.object({ avg: z.number(), min: z.number(), max: z.number(), avg_bits: z.number().optional() }),
          total_results: z.number(),
        })
        .nullable(),
      recentResults: z.array(
        z.object({
          id: z.number(),
          ping: z.number().nullable(),
          healthy: z.boolean().nullable(),
          created_at: z.date(),
          download_bits: z.number().nullable().optional(),
          upload_bits: z.number().nullable().optional(),
        }),
      ),
    }),
    updatedAt: z.date(),
  }),
);
