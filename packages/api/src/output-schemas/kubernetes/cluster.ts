import { z } from "zod/v4";

import { kubernetesCapacityTypes, kubernetesResourceTypes } from "@homarr/definitions";

export const getClusterOutput = z.object({
  name: z.string(),
  providers: z.string(),
  kubernetesVersion: z.string(),
  architecture: z.string(),
  nodeCount: z.number(),
  capacity: z.array(
    z.object({
      type: z.enum(kubernetesCapacityTypes),
      resourcesStats: z.array(
        z.object({
          percentageValue: z.number(),
          type: z.enum(kubernetesResourceTypes),
          capacityUnit: z.string().optional(),
          usedValue: z.number(),
          maxUsedValue: z.number(),
        }),
      ),
    }),
  ),
});
