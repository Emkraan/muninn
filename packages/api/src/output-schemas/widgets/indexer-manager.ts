import { z } from "zod/v4";

export const indexerManagerGetIndexersStatusOutput = z.array(
  z.object({
    integrationId: z.string(),
    indexers: z.array(
      z.object({ id: z.number(), name: z.string(), url: z.string(), enabled: z.boolean(), status: z.boolean() }),
    ),
  }),
);
