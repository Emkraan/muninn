import { z } from "zod/v4";

import { weatherRequestHandler } from "@homarr/request-handler/weather";

import { createTRPCRouter, publicProcedure } from "../../trpc";
import { documentedOutput } from "../../documented-output";
import { weatherAtLocationOutput } from "../../output-schemas/widgets/weather";

const atLocationInput = z.object({
  longitude: z.number(),
  latitude: z.number(),
});

export const weatherRouter = createTRPCRouter({
  atLocation: publicProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/widgets/weather",
        operationId: "get_weather",
        summary: "Show the current weather and forecast for a place.",
        tags: ["widgets"],
        protect: true,
      },
    })
    .input(atLocationInput)
    .output(documentedOutput(weatherAtLocationOutput))
    .query(async ({ input }) => {
      const handler = weatherRequestHandler.handler(input);
      return await handler.getDataAsync().then((result) => result.data);
    }),
});
