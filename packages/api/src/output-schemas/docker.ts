import { z } from "zod/v4";

import { dockerContainerStates } from "@homarr/definitions";

export const getContainersOutput = z.object({
  containers: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      host: z.string(),
      state: z.enum(dockerContainerStates),
      iconUrl: z.string().nullable(),
      cpuUsage: z.number(),
      memoryUsage: z.number(),
      image: z.string(),
      ports: z
        .array(z.object({ IP: z.string(), PrivatePort: z.number(), PublicPort: z.number(), Type: z.string() }))
        .optional(),
    }),
  ),
  timestamp: z.date(),
});
