import { z } from "zod/v4";

export const getPaginatedOutput = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      createdAt: z.date(),
      creatorId: z.string().nullable(),
      contentType: z.string(),
      size: z.number(),
      creator: z
        .object({
          id: z.string(),
          name: z.string().nullable(),
          email: z.string().nullable(),
          image: z.string().nullable(),
        })
        .nullable(),
    }),
  ),
  totalCount: z.number(),
});
