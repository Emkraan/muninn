import { z } from "zod/v4";

export const appPingOutput = z.union([
  z.object({ statusCode: z.number(), durationMs: z.number(), url: z.string() }),
  z.object({ error: z.string(), url: z.string() }),
]);
