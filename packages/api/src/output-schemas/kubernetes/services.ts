import { z } from "zod/v4";

export const getServicesOutput = z.array(
  z.object({
    type: z.string(),
    ports: z.array(z.string()).optional(),
    targetPorts: z.array(z.string()).optional(),
    clusterIP: z.string(),
    name: z.string(),
    namespace: z.string().optional(),
    creationTimestamp: z.date().optional(),
  }),
);
