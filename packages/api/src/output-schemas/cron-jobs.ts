import { z } from "zod/v4";

export const getJobsOutput = z.array(
  z.object({
    name: z.enum(["analytics", "ping", "iconsUpdater"]),
    cron: z.string(),
    preventManualExecution: z.boolean(),
    preventCustomInterval: z.boolean(),
    isEnabled: z.boolean(),
  }),
);
