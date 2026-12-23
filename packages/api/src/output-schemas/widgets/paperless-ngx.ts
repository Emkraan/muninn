import { z } from "zod/v4";

export const paperlessNgxGetStatsOutput = z.object({
  documentsTotal: z.number(),
  documentsInbox: z.number(),
  correspondentsCount: z.number(),
  tagsCount: z.number(),
  documentTypesCount: z.number(),
});
