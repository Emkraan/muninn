import { z } from "zod/v4";

import { fetchWithTrustedCertificatesAsync } from "@homarr/core/infrastructure/http";
import { withTimeoutAsync } from "@homarr/core/infrastructure/http/timeout";

import { createTRPCRouter, publicProcedure } from "../trpc";

const citySchema = z.object({
  id: z.number(),
  name: z.string(),
  country: z.string().optional(),
  country_code: z.string().optional(),
  latitude: z.number(),
  longitude: z.number(),
  population: z.number().optional(),
});

export const locationSearchCityInput = z.object({
  query: z.string(),
});

const locationSearchCityOutput = z.object({ results: z.array(citySchema) });

// The document cannot describe a transform, so the answer of the service is read here and not in .output().
const geocodingResponseSchema = locationSearchCityOutput.or(
  z
    .object({
      generationtime_ms: z.number(),
    })
    .refine((data) => Object.keys(data).length === 1, { message: "Invalid response" })
    .transform(() => ({ results: [] })), // We fallback to empty array if no results
);

export const locationRouter = createTRPCRouter({
  searchCity: publicProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/locations/search",
        operationId: "search_cities",
        summary: "Find a city and its coordinates by name.",
        tags: ["tools"],
        protect: true,
      },
    })
    .input(locationSearchCityInput)
    .output(locationSearchCityOutput)
    .query(async ({ input }) => {
      const res = await withTimeoutAsync(async (signal) => {
        return await fetchWithTrustedCertificatesAsync(
          `https://geocoding-api.open-meteo.com/v1/search?name=${input.query}`,
          { signal },
        );
      });
      return geocodingResponseSchema.parse(await res.json());
    }),
});
