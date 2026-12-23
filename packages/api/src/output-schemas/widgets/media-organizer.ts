import { z } from "zod/v4";

export const mediaOrganizerGetDataOutput = z.array(
  z.object({
    missing: z.array(
      z.object({
        id: z.number(),
        title: z.string(),
        type: z.enum(["movie", "episode"]),
        year: z.number().optional(),
        seasonNumber: z.number().optional(),
        episodeNumber: z.number().optional(),
        seriesTitle: z.string().optional(),
        imageUrl: z.string().nullable().optional(),
        link: z.string(),
      }),
    ),
    missingCount: z.number(),
    queued: z.array(
      z.object({
        id: z.number(),
        title: z.string(),
        type: z.enum(["movie", "episode"]),
        status: z.string(),
        timeLeft: z.string().nullable(),
        percentComplete: z.number(),
        year: z.number().optional(),
        seasonNumber: z.number().optional(),
        episodeNumber: z.number().optional(),
        seriesTitle: z.string().optional(),
        imageUrl: z.string().nullable().optional(),
        link: z.string(),
      }),
    ),
    queuedCount: z.number(),
    integrationId: z.string(),
  }),
);
