import { z } from "zod/v4";

export const beszelGetSystemsOutput = z.array(
  z.object({
    integrationId: z.string(),
    integrationName: z.string(),
    integrationUrl: z.string(),
    systems: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        status: z.enum(["paused", "pending", "up", "down"]),
        cpu: z.number(),
        memory: z.number(),
        disk: z.number(),
        extraFilesystems: z.record(z.string(), z.number()),
        gpu: z.number(),
        loadAvg: z.tuple([z.number(), z.number(), z.number()]).nullable(),
        netBytes: z.number(),
        temp: z.number().nullable(),
        battery: z.tuple([z.number(), z.number()]).nullable(),
        services: z.number(),
        uptime: z.number(),
        agentVersion: z.string(),
        hostname: z.string(),
        cpuModel: z.string(),
        cores: z.number(),
        memoryTotal: z.number(),
        osName: z.string(),
      }),
    ),
    updatedAt: z.date(),
  }),
);

export const beszelGetAlertsOutput = z.array(
  z.object({
    integrationId: z.string(),
    integrationName: z.string(),
    alerts: z.array(
      z.object({
        id: z.string(),
        user: z.string(),
        system: z.string(),
        name: z.string(),
        triggered: z.boolean(),
        value: z.number(),
        min: z.number(),
      }),
    ),
    history: z.array(
      z.object({
        id: z.string(),
        alert: z.string(),
        user: z.string(),
        system: z.string(),
        name: z.string(),
        val: z.number(),
        created: z.string(),
        resolved: z.string().nullable().optional(),
      }),
    ),
    systemNameMap: z.record(z.string(), z.string()),
    updatedAt: z.date(),
  }),
);

export const beszelGetSystemStatsOutput = z.object({
  updatedAt: z.date(),
  systemStats: z.array(
    z.object({
      id: z.string(),
      system: z.string(),
      stats: z.object({
        cpu: z.number(),
        cpum: z.number().optional(),
        cpub: z.array(z.number()).optional(),
        cpus: z.array(z.number()).optional(),
        la: z.tuple([z.number(), z.number(), z.number()]).optional(),
        m: z.number(),
        mu: z.number(),
        mp: z.number(),
        mb: z.number(),
        mm: z.number().optional(),
        mz: z.number().optional(),
        s: z.number(),
        su: z.number(),
        d: z.number(),
        du: z.number(),
        dp: z.number(),
        dr: z.number().optional(),
        dw: z.number().optional(),
        drm: z.number().optional(),
        dwm: z.number().optional(),
        dio: z.tuple([z.number(), z.number()]).optional(),
        diom: z.tuple([z.number(), z.number()]).optional(),
        ns: z.number().optional(),
        nr: z.number().optional(),
        b: z.tuple([z.number(), z.number()]).optional(),
        nsm: z.number().optional(),
        nrm: z.number().optional(),
        bm: z.tuple([z.number(), z.number()]).optional(),
        t: z.record(z.string(), z.number()).optional(),
        efs: z
          .record(
            z.string(),
            z.object({
              d: z.number(),
              du: z.number(),
              r: z.number(),
              w: z.number(),
              rm: z.number().optional(),
              wm: z.number().optional(),
              rb: z.number().optional(),
              wb: z.number().optional(),
              rbm: z.number().optional(),
              wbm: z.number().optional(),
            }),
          )
          .optional(),
        g: z
          .record(
            z.string(),
            z.object({
              n: z.string(),
              mu: z.number().optional(),
              mt: z.number().optional(),
              u: z.number(),
              p: z.number().optional(),
              pp: z.number().optional(),
              e: z.record(z.string(), z.number()).optional(),
            }),
          )
          .optional(),
        bat: z.tuple([z.number(), z.number()]).optional(),
        ni: z.record(z.string(), z.tuple([z.number(), z.number(), z.number(), z.number()])).optional(),
      }),
      type: z.string(),
      created: z.string(),
      updated: z.string(),
    }),
  ),
  containerStats: z.array(
    z.object({
      id: z.string(),
      system: z.string(),
      stats: z.array(
        z.object({
          n: z.string(),
          c: z.number(),
          m: z.number(),
          ns: z.number().optional(),
          nr: z.number().optional(),
          b: z.tuple([z.number(), z.number()]).optional(),
        }),
      ),
      type: z.string(),
      created: z.string(),
      updated: z.string(),
    }),
  ),
  integrationId: z.string(),
  error: z.string().optional().describe("Why the history could not be read; the lists are empty then."),
});
