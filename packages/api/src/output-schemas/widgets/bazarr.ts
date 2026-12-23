import { z } from "zod/v4";

export const bazarrGetBadgesOutput = z.object({
  episodes: z.number(),
  movies: z.number(),
  providers: z.number(),
  status: z.number(),
  sonarr_signalr: z.string(),
  radarr_signalr: z.string(),
  announcements: z.number(),
});
