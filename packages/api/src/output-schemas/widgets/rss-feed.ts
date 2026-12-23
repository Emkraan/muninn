import { z } from "zod/v4";

export const rssFeedGetFeedsOutput = z.array(
  z.object({
    feedUrl: z.string(),
    enclosure: z.string().optional(),
    id: z.string(),
    link: z.string().optional(),
    title: z.string().optional(),
    description: z.string().optional(),
    published: z.string().optional(),
  }),
);
