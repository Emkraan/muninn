import { z } from "zod/v4";

export const traefikGetDashboardOutput = z.array(
  z.object({
    integrationId: z.string(),
    integrationName: z.string(),
    integrationUrl: z.string(),
    dashboard: z.object({
      version: z.string().nullable(),
      entryPoints: z.array(z.string()),
      http: z.object({
        routers: z.object({ total: z.number(), enabled: z.number(), warnings: z.number(), errors: z.number() }),
        services: z.object({ total: z.number(), enabled: z.number(), warnings: z.number(), errors: z.number() }),
        middlewares: z.object({ total: z.number(), enabled: z.number(), warnings: z.number(), errors: z.number() }),
      }),
      tcp: z.object({
        routers: z.object({ total: z.number(), enabled: z.number(), warnings: z.number(), errors: z.number() }),
        services: z.object({ total: z.number(), enabled: z.number(), warnings: z.number(), errors: z.number() }),
        middlewares: z.object({ total: z.number(), enabled: z.number(), warnings: z.number(), errors: z.number() }),
      }),
      udp: z.object({
        services: z.object({ total: z.number(), enabled: z.number(), warnings: z.number(), errors: z.number() }),
        routers: z.object({ total: z.number(), enabled: z.number(), warnings: z.number(), errors: z.number() }),
      }),
    }),
    updatedAt: z.date(),
  }),
);
