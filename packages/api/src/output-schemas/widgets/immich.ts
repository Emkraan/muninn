import { z } from "zod/v4";

export const immichGetServerStatsOutput = z.object({
  userCount: z.number(),
  photoCount: z.number(),
  videoCount: z.number(),
  totalLibraryUsageInBytes: z.number(),
});

export const immichGetAlbumOutput = z.object({
  id: z.string(),
  albumName: z.string(),
  assets: z.array(
    z.object({
      id: z.string(),
      originalPath: z.string(),
      thumbhash: z.string().nullable(),
      fileModifiedAt: z.string(),
      fileCreatedAt: z.string(),
      updatedAt: z.string(),
      type: z.enum(["IMAGE", "VIDEO", "AUDIO", "OTHER"]),
      publicLink: z.string(),
    }),
  ),
});

export const immichGetAlbumsOutput = z.array(
  z.object({ id: z.string(), albumName: z.string(), assetCount: z.number() }),
);
