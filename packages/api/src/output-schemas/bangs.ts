import { z } from "zod/v4";

export const searchOutput = z.array(
  z.object({
    t: z.string(),
    s: z.string(),
    u: z.string(),
    d: z.string().optional(),
    c: z.string().optional(),
    sc: z.string().optional(),
    r: z.number().optional(),
  }),
);
