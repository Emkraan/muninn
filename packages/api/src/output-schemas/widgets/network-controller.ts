import { z } from "zod/v4";

export const networkControllerSummaryOutput = z.array(
  z.object({
    integration: z.object({ id: z.string(), name: z.string(), kind: z.enum(["unifiController", "mock"]) }),
    summary: z.object({
      wanStatus: z.enum(["enabled", "disabled"]),
      www: z.object({
        status: z.enum(["enabled", "disabled"]),
        latency: z.number(),
        ping: z.number(),
        uptime: z.number(),
      }),
      wifi: z.object({ status: z.enum(["enabled", "disabled"]), users: z.number(), guests: z.number() }),
      lan: z.object({ status: z.enum(["enabled", "disabled"]), users: z.number(), guests: z.number() }),
      vpn: z.object({ status: z.enum(["enabled", "disabled"]), users: z.number() }),
    }),
    updatedAt: z.date(),
  }),
);
