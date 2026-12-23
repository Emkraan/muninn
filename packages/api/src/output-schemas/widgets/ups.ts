import { z } from "zod/v4";

export const upsGetSummariesOutput = z.array(
  z.object({
    integrationId: z.string(),
    integrationName: z.string(),
    integrationUrl: z.string(),
    summaries: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        manufacturer: z.string().nullable(),
        model: z.string().nullable(),
        serial: z.string().nullable(),
        status: z.enum(["unknown", "online", "charging", "onBattery", "lowBattery"]),
        batteryCharge: z.number().nullable(),
        batteryRuntime: z.number().nullable(),
        batteryVoltage: z.number().nullable(),
        load: z.number().nullable(),
        inputVoltage: z.number().nullable(),
        outputVoltage: z.number().nullable(),
        power: z.number().nullable(),
        temperature: z.number().nullable(),
      }),
    ),
    updatedAt: z.date(),
  }),
);
