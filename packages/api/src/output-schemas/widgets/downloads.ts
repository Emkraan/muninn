import { z } from "zod/v4";

export const downloadsGetJobsAndStatusesOutput = z.array(
  z.object({
    integration: z.object({
      id: z.string(),
      name: z.string(),
      kind: z.enum(["sabNzbd", "nzbGet", "deluge", "transmission", "qBittorrent", "aria2", "slskd", "mock"]),
      updatedAt: z.date(),
    }),
    data: z.object({
      status: z.object({
        paused: z.boolean(),
        rates: z.object({ down: z.number(), up: z.number().optional() }),
        types: z.array(z.enum(["usenet", "torrent", "miscellaneous"])),
      }),
      items: z.array(
        z.object({
          id: z.string(),
          index: z.number(),
          name: z.string(),
          type: z.enum(["usenet", "torrent", "miscellaneous"]),
          size: z.number(),
          time: z.number(),
          state: z.enum([
            "unknown",
            "downloading",
            "queued",
            "paused",
            "completed",
            "failed",
            "processing",
            "leeching",
            "stalled",
            "seeding",
          ]),
          progress: z.number(),
          sent: z.number().optional(),
          received: z.number().optional(),
          downSpeed: z.number().optional(),
          upSpeed: z.number().optional(),
          added: z.number().optional(),
          category: z.union([z.string(), z.array(z.string())]).optional(),
        }),
      ),
    }),
  }),
);
