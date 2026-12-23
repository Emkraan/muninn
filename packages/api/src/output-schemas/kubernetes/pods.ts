import { z } from "zod/v4";

export const getPodsOutput = z.array(
  z.object({
    image: z.string().optional(),
    applicationType: z.string(),
    status: z.string(),
    name: z.string(),
    namespace: z.string().optional(),
    creationTimestamp: z.date().optional(),
  }),
);
