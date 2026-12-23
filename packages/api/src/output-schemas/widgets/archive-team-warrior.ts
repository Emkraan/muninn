import { z } from "zod/v4";

export const archiveTeamWarriorGetStatusOutput = z.object({
  status: z.object({
    status: z.string(),
    runnerStatus: z.string().optional(),
    project: z.object({ id: z.string().optional(), title: z.string() }).nullable().optional(),
    selectedProject: z.string().nullable().optional(),
    broadcastMessage: z.string().nullable().optional(),
    bandwidth: z
      .object({
        received: z.number().optional(),
        sent: z.number().optional(),
        receiving: z.number().optional(),
        sending: z.number().optional(),
        session_id: z.string().optional(),
      })
      .nullable()
      .optional(),
    items: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        status: z.enum(["unknown", "completed", "failed", "running", "canceled"]),
        project: z.string().nullable().optional(),
        startTime: z.number().optional(),
      }),
    ),
    counts: z.object({ running: z.number(), completed: z.number(), failed: z.number(), canceled: z.number() }),
    updatedAt: z.string(),
  }),
  updatedAt: z.date(),
});
