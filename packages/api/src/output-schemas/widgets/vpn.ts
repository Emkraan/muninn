import { z } from "zod/v4";

export const vpnGetSummariesOutput = z.array(
  z.object({
    integration: z.object({ id: z.string(), name: z.string(), kind: z.literal("gluetun"), updatedAt: z.date() }),
    summary: z
      .object({
        vpnStatus: z.string(),
        dnsStatus: z.string(),
        publicIp: z.string(),
        country: z.string(),
        city: z.string(),
        vpnProvider: z.object({ protocol: z.string(), provider: z.string() }),
      })
      .nullable(),
  }),
);
