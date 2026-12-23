import { z } from "zod/v4";

export const getIngressesOutput = z.array(
  z.object({
    className: z.string(),
    rulesAndPaths: z.array(
      z.object({ host: z.string(), paths: z.array(z.object({ serviceName: z.string(), port: z.number() })) }),
    ),
    name: z.string(),
    namespace: z.string().optional(),
    creationTimestamp: z.date().optional(),
  }),
);
