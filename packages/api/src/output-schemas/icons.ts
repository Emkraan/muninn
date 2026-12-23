import { z } from "zod/v4";

export const findIconsOutput = z.object({
  icons: z.array(
    z.object({
      id: z.string(),
      slug: z.string(),
      icons: z.array(z.object({ id: z.string(), name: z.string(), url: z.string() })),
    }),
  ),
  countIcons: z.number(),
});
