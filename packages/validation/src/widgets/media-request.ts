import { z } from "zod/v4";

export const mediaRequestOptionsSchema = z.object({
  mediaId: z.number().describe("The id that the search of the same integration returned."),
  mediaType: z.enum(["tv", "movie"]),
});

export const mediaRequestRequestSchema = z.object({
  mediaType: z.enum(["tv", "movie"]),
  mediaId: z.number().describe("The id that the search of the same integration returned."),
  seasons: z.array(z.number().min(0)).optional(),
});
