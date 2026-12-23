import { z } from "zod/v4";

export const getAvailableUpdatesOutput = z
  .array(
    z.object({
      name: z.string().nullable(),
      contentHtml: z.string().optional(),
      url: z.string(),
      tagName: z.string(),
      isPrerelease: z.boolean(),
    }),
  )
  .optional();
