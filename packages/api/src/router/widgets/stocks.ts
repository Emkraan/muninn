import { z } from "zod/v4";

import { fetchStockPriceHandler } from "@homarr/request-handler/stock-price";

import { stockPriceTimeFrames } from "../../../../widgets/src/stocks";
import { createTRPCRouter, publicProcedure } from "../../trpc";
import { documentedOutput } from "../../documented-output";
import { stockPriceGetPriceHistoryOutput } from "../../output-schemas/widgets/stocks";

const stockPriceInputSchema = z.object({
  stock: z.string().nonempty().describe("The ticker symbol, for example AAPL."),
  timeRange: z.enum(stockPriceTimeFrames.range),
  timeInterval: z.enum(stockPriceTimeFrames.interval),
});

export const stockPriceRouter = createTRPCRouter({
  getPriceHistory: publicProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/widgets/stocks/price-history",
        operationId: "get_stock_price_history",
        summary: "Show the price history of a stock.",
        tags: ["widgets"],
        protect: true,
      },
    })
    .input(stockPriceInputSchema)
    .output(documentedOutput(stockPriceGetPriceHistoryOutput))
    .query(async ({ input }) => {
      const innerHandler = fetchStockPriceHandler.handler({
        stock: input.stock,
        timeRange: input.timeRange,
        timeInterval: input.timeInterval,
      });
      return await innerHandler.getDataAsync();
    }),
});
