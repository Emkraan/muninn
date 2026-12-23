import z from "zod";

import {
  timetableGetTimetableRequestHandler,
  timetableSearchStationsRequestHandler,
} from "@homarr/request-handler/timetable";

import { createTRPCRouter, protectedProcedure } from "../../trpc";
import { assertPublicHttpUrlAsync } from "../../services/public-url";
import { documentedOutput } from "../../documented-output";
import { timetableGetTimetableOutput } from "../../output-schemas/widgets/timetable";

const baseUrlSchema = z.string().url().describe("The address of the timetable service.");

export const timetableRouter = createTRPCRouter({
  // Signed-in only, and the caller-supplied base URL must point at a publicly
  // routable target: an unauthenticated SSRF pivot into the private network is
  // never a supported use (Emkraan/homelab-stacks#4959, APP-04).
  getTimetable: protectedProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/widgets/timetable",
        operationId: "get_timetable",
        summary: "Show the next departures of a station.",
        tags: ["widgets"],
        protect: true,
      },
    })
    .input(
      z.object({
        baseUrl: baseUrlSchema,
        stationId: z.string(),
        limit: z.number().int().min(1).max(100),
      }),
    )
    .output(documentedOutput(timetableGetTimetableOutput))
    .query(async ({ input }) => {
      await assertPublicHttpUrlAsync(input.baseUrl);
      const { data } = await timetableGetTimetableRequestHandler.handler(input).getDataAsync();
      return data;
    }),
  searchStations: protectedProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/widgets/timetable/stations",
        operationId: "search_stations",
        summary: "Find a station by name.",
        tags: ["widgets"],
        protect: true,
      },
    })
    .input(
      z.object({
        baseUrl: baseUrlSchema,
        query: z.string(),
      }),
    )
    .output(documentedOutput(z.array(z.object({ id: z.string(), name: z.string() }))))
    .query(async ({ input }) => {
      await assertPublicHttpUrlAsync(input.baseUrl);
      const { data } = await timetableSearchStationsRequestHandler.handler(input).getDataAsync();
      return data;
    }),
});
