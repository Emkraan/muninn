import { z } from "zod/v4";

export const getSecretsOutput = z.array(
  z.object({
    type: z.string(),
    name: z.string(),
    namespace: z.string().optional(),
    creationTimestamp: z.date().optional(),
  }),
);
