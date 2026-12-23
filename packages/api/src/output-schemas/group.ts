import { z } from "zod/v4";

export const getPaginatedOutput = z.object({
  items: z.array(
    z.object({
      members: z.array(
        z.object({
          id: z.string(),
          name: z.string().nullable(),
          email: z.string().nullable(),
          image: z.string().nullable(),
        }),
      ),
      position: z.number(),
      id: z.string(),
      name: z.string(),
      homeBoardId: z.string().nullable(),
      mobileHomeBoardId: z.string().nullable(),
      ownerId: z.string().nullable(),
      externalAuthentikGroupId: z.string().nullable(),
    }),
  ),
  totalCount: z.number(),
});
