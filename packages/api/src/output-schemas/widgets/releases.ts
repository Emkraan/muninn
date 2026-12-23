import { z } from "zod/v4";

import { releaseProviderKinds } from "@homarr/definitions";

export const releasesGetLatestOutput = z.array(
  z.union([
    z.object({
      success: z.literal(true),
      data: z.object({
        projectUrl: z.string().optional(),
        projectDescription: z.string().optional(),
        isFork: z.boolean().optional(),
        isArchived: z.boolean().optional(),
        createdAt: z.date().optional(),
        starsCount: z.number().optional(),
        openIssues: z.number().optional(),
        forksCount: z.number().optional(),
        latestRelease: z.string(),
        latestReleaseAt: z.date(),
        releaseUrl: z.string().optional(),
        releaseDescription: z.string().optional(),
        isPreRelease: z.boolean().optional(),
      }),
      id: z.string(),
      provider: z.enum(releaseProviderKinds),
      timestamp: z.date(),
    }),
    z.object({
      success: z.literal(false),
      error: z.object({
        code: z.enum(["unexpected", "invalidIdentifier", "noMatchingVersion", "noReleasesFound"]),
        message: z.string(),
      }),
      id: z.string(),
      provider: z.enum(releaseProviderKinds),
      timestamp: z.date(),
    }),
  ]),
);
