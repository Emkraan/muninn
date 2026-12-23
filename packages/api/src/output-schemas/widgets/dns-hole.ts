import { z } from "zod/v4";

export const dnsHoleSummaryOutput = z.array(
  z.object({
    integration: z.object({
      id: z.string(),
      name: z.string(),
      kind: z.enum(["piHole", "adGuardHome", "technitiumDns", "mock"]),
      updatedAt: z.date(),
    }),
    summary: z.object({
      status: z.enum(["enabled", "disabled"]).optional(),
      domainsBeingBlocked: z.number(),
      adsBlockedToday: z.number(),
      adsBlockedTodayPercentage: z.number(),
      dnsQueriesToday: z.number(),
    }),
  }),
);
