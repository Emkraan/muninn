import { z } from "zod/v4";

export const timetableGetTimetableOutput = z.object({
  stationId: z.string(),
  timestamp: z.date(),
  entries: z.array(
    z.object({
      timestamp: z.date(),
      delay: z.number(),
      line: z.object({ name: z.string(), color: z.string().nullable() }).nullable(),
      location: z.string(),
      platform: z.object({ name: z.string(), hasChanged: z.boolean() }).nullable(),
    }),
  ),
});
