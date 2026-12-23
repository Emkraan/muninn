import { and, likeInsensitive } from "@homarr/db";
import { icons } from "@homarr/db/schema";
import { iconsFindSchema } from "@homarr/validation/icons";

import { createTRPCRouter, publicProcedure } from "../trpc";
import { documentedOutput } from "../documented-output";
import { findIconsOutput } from "../output-schemas/icons";

export const iconsRouter = createTRPCRouter({
  findIcons: publicProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/icons",
        operationId: "search_icons",
        summary: "Find icons by name.",
        tags: ["tools"],
        protect: true,
      },
      mcp: {
        enabled: true,
        description:
          "Search for icons by name across all icon repositories. OPTIONAL: searchText (string to filter), limitPerGroup (number 1-500, default 12). Call with no arguments to browse all icons",
      },
    })
    .input(iconsFindSchema)
    .output(documentedOutput(findIconsOutput))
    .query(async ({ ctx, input }) => {
      const term = input.searchText?.toLowerCase().trim() ?? "";
      const keywords = (input.searchText ?? "").split(" ").filter((keyword) => keyword.length > 0);

      let whereCondition = undefined;
      if (term.length > 0) {
        whereCondition = and(...keywords.map((keyword) => likeInsensitive(icons.name, keyword)));
      }

      return {
        icons: await ctx.db.query.iconRepositories.findMany({
          with: {
            icons: {
              columns: { id: true, name: true, url: true },
              where: whereCondition,
              orderBy: (table, { asc, sql }) => {
                const svgFirst = sql`CASE WHEN ${table.name} LIKE '%.svg' THEN 0 ELSE 1 END`;
                const nameAsc = asc(table.name);
                if (term.length === 0) {
                  return [svgFirst, nameAsc];
                }
                const tier = sql`CASE
                  WHEN LOWER(${table.name}) = ${term} THEN 0
                  WHEN LOWER(${table.name}) LIKE ${term + "%"} THEN 1
                  WHEN LOWER(${table.name}) LIKE ${`%${term}%`} THEN 2
                  ELSE 3
                END`;
                return [tier, svgFirst, nameAsc];
              },
              limit: input.limitPerGroup,
            },
          },
        }),
        countIcons: await ctx.db.$count(icons),
      };
    }),
});
