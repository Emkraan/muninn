import { z } from "zod/v4";

import { kubernetesNodeStates } from "@homarr/definitions";

export const getNodesOutput = z.array(
  z.object({
    name: z.string(),
    status: z.enum(kubernetesNodeStates),
    allocatableCpuPercentage: z.number(),
    allocatableRamPercentage: z.number(),
    podsCount: z.number(),
    operatingSystem: z.string().optional(),
    architecture: z.string().optional(),
    kubernetesVersion: z.string().optional(),
    creationTimestamp: z.date().optional(),
  }),
);
