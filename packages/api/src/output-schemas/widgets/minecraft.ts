import { z } from "zod/v4";

export const minecraftGetServerStatusOutput = z.object({
  data: z.union([
    z.object({ online: z.literal(false) }),
    z.object({
      online: z.literal(true),
      players: z.object({ online: z.number(), max: z.number() }),
      icon: z.string().optional(),
    }),
  ]),
  timestamp: z.date(),
});
