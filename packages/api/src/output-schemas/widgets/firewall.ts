import { z } from "zod/v4";

const firewallSchema = z.object({ id: z.string(), name: z.string(), kind: z.literal("opnsense"), updatedAt: z.date() });

export const firewallCpuOutput = z.array(
  z.object({ integration: firewallSchema, summary: z.object({ total: z.number() }) }),
);

export const firewallInterfacesOutput = z.array(
  z.object({
    integration: firewallSchema,
    summary: z.array(
      z.object({
        data: z.array(z.object({ name: z.string(), receive: z.number(), transmit: z.number() })),
        timestamp: z.date(),
      }),
    ),
  }),
);

export const firewallVersionOutput = z.array(
  z.object({ integration: firewallSchema, summary: z.object({ version: z.string() }) }),
);

export const firewallMemoryOutput = z.array(
  z.object({
    integration: firewallSchema,
    summary: z.object({ used: z.number(), total: z.number(), percent: z.number() }),
  }),
);
