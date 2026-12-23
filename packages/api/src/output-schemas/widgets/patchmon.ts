import { z } from "zod/v4";

export const patchmonGetStatsOutput = z.object({
  totalHosts: z.number(),
  hostsNeedingUpdates: z.number(),
  securityUpdates: z.number(),
  upToDateHosts: z.number(),
  hostsWithSecurityUpdates: z.number(),
  recentUpdates24h: z.number(),
  totalOutdatedPackages: z.number(),
  totalRepos: z.number(),
  lastUpdated: z.string(),
  osDistribution: z.array(
    z.object({ name: z.string(), count: z.number(), osType: z.string().optional(), osVersion: z.string().optional() }),
  ),
});
