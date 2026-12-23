import { z } from "zod/v4";

export const getVolumesOutput = z.array(
  z.object({
    accessModes: z.array(z.string()),
    storage: z.string(),
    storageClassName: z.string(),
    volumeMode: z.string(),
    volumeName: z.string(),
    status: z.string(),
    name: z.string(),
    namespace: z.string().optional(),
    creationTimestamp: z.date().optional(),
  }),
);
