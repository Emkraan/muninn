import { z } from "zod/v4";

export const umamiGetWebsitesOutput = z.array(z.object({ id: z.string(), name: z.string(), domain: z.string() }));

export const umamiGetVisitorStatsOutput = z.array(
  z.object({
    integrationId: z.string(),
    integrationName: z.string(),
    integrationUrl: z.string(),
    visitorStats: z.object({
      domain: z.string(),
      websiteId: z.string(),
      websiteName: z.string(),
      totalVisitors: z.number(),
      totalPageviews: z.number(),
      totalVisits: z.number(),
      bounceRate: z.number(),
      avgDuration: z.number(),
      dataPoints: z.array(z.object({ timestamp: z.string(), visitors: z.number(), events: z.number().optional() })),
      timeFrame: z.string(),
      eventCount: z.number().optional(),
    }),
    updatedAt: z.date(),
  }),
);

export const umamiGetMultiEventTimeSeriesOutput = z.array(
  z.object({ eventName: z.string(), dataPoints: z.array(z.object({ x: z.string(), y: z.number() })) }),
);
