import { z } from "zod/v4";

export const weatherAtLocationOutput = z.object({
  current: z.object({ weathercode: z.number(), temperature: z.number(), windspeed: z.number() }),
  daily: z.array(
    z.object({
      time: z.string(),
      weatherCode: z.number(),
      maxTemp: z.number().optional(),
      minTemp: z.number().optional(),
      sunrise: z.string().optional(),
      sunset: z.string().optional(),
      maxWindSpeed: z.number().optional(),
      maxWindGusts: z.number().optional(),
    }),
  ),
});
