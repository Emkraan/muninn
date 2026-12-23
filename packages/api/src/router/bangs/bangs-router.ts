import { z } from "zod/v4";

import { searchDuckDuckGoBangsAsync } from "../../services/duckduckgo-bangs";
import { createTRPCRouter, publicProcedure } from "../../trpc";
import { documentedOutput } from "../../documented-output";
import { searchOutput } from "../../output-schemas/bangs";

export const bangsRouter = createTRPCRouter({
  search: publicProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/bangs/search",
        operationId: "search_bangs",
        summary: "Find search shortcuts such as !w.",
        tags: ["searchEngines"],
        protect: true,
      },
    })
    .input(
      z.object({
        query: z.string(),
        limit: z.number().int().min(1).max(50).default(20),
      }),
    )
    .output(documentedOutput(searchOutput))
    .query(async ({ input }) => {
      return await searchDuckDuckGoBangsAsync({ query: input.query, limit: input.limit });
    }),
});
