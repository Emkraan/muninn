import z from "zod";

import {
  timetableGetTimetableRequestHandler,
  timetableSearchStationsRequestHandler,
} from "@homarr/request-handler/timetable";

import { createTRPCRouter, protectedProcedure } from "../../trpc";
import { assertPublicHttpUrlAsync } from "../../services/public-url";

const baseUrlSchema = z.string().url();

export const timetableRouter = createTRPCRouter({
  // Signed-in only, and the caller-supplied base URL must point at a publicly
  // routable target: an unauthenticated SSRF pivot into the private network is
  // never a supported use (Emkraan/homelab-stacks#4959, APP-04).
  getTimetable: protectedProcedure
    .input(
      z.object({
        baseUrl: baseUrlSchema,
        stationId: z.string(),
        limit: z.number().int().min(1).max(100),
      }),
    )
    .query(async ({ input }) => {
      await assertPublicHttpUrlAsync(input.baseUrl);
      const { data } = await timetableGetTimetableRequestHandler.handler(input).getDataAsync();
      return data;
    }),
  searchStations: protectedProcedure
    .input(
      z.object({
        baseUrl: baseUrlSchema,
        query: z.string(),
      }),
    )
    .query(async ({ input }) => {
      await assertPublicHttpUrlAsync(input.baseUrl);
      const { data } = await timetableSearchStationsRequestHandler.handler(input).getDataAsync();
      return data;
    }),
});
