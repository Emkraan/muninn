import { z } from "zod/v4";

export const getConfigMapsOutput = z.array(
  z.object({ name: z.string(), namespace: z.string().optional(), creationTimestamp: z.date().optional() }),
);
