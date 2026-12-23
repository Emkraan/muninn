import { z } from "zod/v4";

export const stockPriceGetPriceHistoryOutput = z.object({
  data: z.object({
    priceHistory: z.array(z.number()),
    previousClose: z.number(),
    symbol: z.string(),
    shortName: z.string(),
  }),
  timestamp: z.date(),
});
