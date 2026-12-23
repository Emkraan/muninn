import { z } from "zod/v4";

export const getStatsOutput = z.array(
  z.object({
    titleKey: z.enum(["user", "integration", "app", "group", "board", "media", "invite", "searchEngine"]),
    subtitleKey: z.enum(["boards", "authorization", "resources", "authentication"]),
    count: z.number(),
    path: z.string(),
  }),
);
