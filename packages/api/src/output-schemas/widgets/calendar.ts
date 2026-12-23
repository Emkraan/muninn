import { z } from "zod/v4";

export const calendarFindAllEventsOutput = z.array(
  z.object({
    events: z.array(
      z.object({
        title: z.string(),
        subTitle: z.string().nullable(),
        description: z.string().nullable(),
        startDate: z.date(),
        endDate: z.date().nullable(),
        image: z
          .object({
            src: z.string(),
            badge: z.object({ content: z.string(), color: z.string() }).optional(),
            aspectRatio: z.object({ width: z.number(), height: z.number() }).optional(),
          })
          .nullable(),
        location: z.string().nullable(),
        metadata: z
          .object({
            type: z.literal("radarr"),
            releaseType: z.enum(["inCinemas", "physicalRelease", "digitalRelease"]),
          })
          .optional(),
        indicatorColor: z.string(),
        links: z.array(
          z.object({
            name: z.string(),
            isDark: z.boolean(),
            href: z.string(),
            color: z.string().optional(),
            logo: z.string().optional(),
          }),
        ),
      }),
    ),
    integration: z.object({
      id: z.string(),
      name: z.string(),
      kind: z.enum(["sonarr", "radarr", "lidarr", "readarr", "homeAssistant", "nextcloud", "ical", "mock"]),
    }),
  }),
);
