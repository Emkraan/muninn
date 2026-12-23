import { z } from "zod/v4";

import { kubernetesNamespaceStates } from "@homarr/definitions";

export const getNamespacesOutput = z.array(
  z.object({
    status: z.enum(kubernetesNamespaceStates),
    name: z.string(),
    namespace: z.string().optional(),
    creationTimestamp: z.date().optional(),
  }),
);
