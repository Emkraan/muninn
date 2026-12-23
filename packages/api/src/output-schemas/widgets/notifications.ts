import { z } from "zod/v4";

export const notificationsGetNotificationsOutput = z.array(
  z.object({
    integration: z.object({
      id: z.string(),
      name: z.string(),
      kind: z.enum(["nextcloud", "ntfy", "gotify", "mock"]),
      updatedAt: z.date(),
    }),
    data: z.array(
      z.object({
        id: z.string(),
        time: z.date(),
        title: z.string(),
        body: z.string(),
        href: z.string().optional(),
        source: z.object({ name: z.string(), iconUrl: z.string().optional() }).optional(),
      }),
    ),
  }),
);
