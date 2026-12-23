import { z } from "zod/v4";

export const audioStatsGetStatsOutput = z.object({
  kind: z.enum(["audiobookshelf", "navidrome"]),
  data: z.union([
    z.object({
      artistCount: z.number(),
      albumCount: z.number(),
      songCount: z.number(),
      nowPlaying: z.array(
        z.object({
          title: z.string(),
          artist: z.string(),
          album: z.string(),
          username: z.string(),
          playerName: z.string(),
        }),
      ),
    }),
    z.object({
      libraryCount: z.number(),
      totalAudiobooks: z.number(),
      totalPodcasts: z.number(),
      totalListeningTimeSeconds: z.number(),
      activeSessions: z.number(),
    }),
  ]),
});
