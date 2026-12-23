import { z } from "zod/v4";

export const mediaReleaseGetMediaReleasesOutput = z.array(
  z.object({
    integration: z.object({
      id: z.string(),
      name: z.string(),
      kind: z.enum(["jellyfin", "emby", "plex", "mock"]),
      updatedAt: z.date(),
    }),
    id: z.string(),
    type: z.enum(["unknown", "video", "tv", "movie", "music", "book", "game", "article"]),
    title: z.string(),
    subtitle: z.string().optional(),
    description: z.string().optional(),
    releaseDate: z.date(),
    imageUrls: z.object({ poster: z.string().optional(), backdrop: z.string().optional() }),
    producer: z.string().optional(),
    price: z.number().optional(),
    rating: z.string().optional(),
    tags: z.array(z.string()),
    href: z.string(),
    length: z.number().optional(),
  }),
);
