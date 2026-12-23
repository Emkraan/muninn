import { z } from "zod/v4";

export const mediaRequestsGetLatestRequestsOutput = z.array(
  z.object({
    integrationId: z.string(),
    id: z.number(),
    name: z.string(),
    type: z.enum(["tv", "movie"]),
    backdropImageUrl: z.string(),
    posterImagePath: z.string(),
    href: z.string(),
    createdAt: z.date(),
    airDate: z.date().optional(),
    status: z.enum(["completed", "failed", "pending", "approved", "declined"]),
    availability: z.enum([
      "unknown",
      "processing",
      "available",
      "partiallyAvailable",
      "requested",
      "pending",
      "deleted",
      "blacklisted",
    ]),
    requestedBy: z.object({ link: z.string(), id: z.number(), displayName: z.string(), avatar: z.string() }).optional(),
  }),
);

export const mediaRequestsGetStatsOutput = z.object({
  stats: z.array(
    z.object({
      total: z.number(),
      movie: z.number(),
      tv: z.number(),
      pending: z.number(),
      approved: z.number(),
      declined: z.number(),
      processing: z.number(),
      available: z.number(),
    }),
  ),
  users: z.array(
    z.object({
      integration: z.object({
        id: z.string(),
        name: z.string(),
        kind: z.enum(["jellyseerr", "seerr", "overseerr", "mock"]),
      }),
      id: z.number(),
      displayName: z.string(),
      avatar: z.string(),
      requestCount: z.number(),
      link: z.string(),
    }),
  ),
  integrations: z.array(
    z.object({ id: z.string(), name: z.string(), kind: z.enum(["jellyseerr", "seerr", "overseerr", "mock"]) }),
  ),
});
