import { TRPCError } from "@trpc/server";
import { z } from "zod/v4";

import type { Session } from "@homarr/auth";
import { createId } from "@homarr/common";
import { createLogger } from "@homarr/core/infrastructure/logs";
import type { Database } from "@homarr/db";
import { and, asc, eq, likeInsensitive, startsWithInsensitive } from "@homarr/db";
import { getServerSettingByKeyAsync, updateServerSettingByKeyAsync } from "@homarr/db/queries";
import { searchEngines, users } from "@homarr/db/schema";
import { byIdSchema, paginatedSchema, searchSchema } from "@homarr/validation/common";
import { searchEngineCreateRequestSchema, searchEngineUpdateRequestSchema } from "@homarr/validation/search-engine";

import { createTRPCRouter, permissionRequiredProcedure, protectedProcedure, publicProcedure } from "../../trpc";
import { IntegrationAccessControl } from "../integration/integration-access-control";
import { documentedOutput } from "../../documented-output";
import {
  getPaginatedOutput,
  byIdOutput,
  getDefaultSearchEngineOutput,
  searchOutput,
} from "../../output-schemas/search-engine";

const logger = createLogger({ module: "searchEngineRouter" });

// A search engine of type "fromIntegration" joins its backing integration, which
// carries a credentialed internal url. Holding a search-engine permission is not
// the same as being entitled to that integration, so the join is stripped for
// callers outside the integration's visibility scope. Returns a reusable
// stripper so one access-control instance is shared across a request.
const createIntegrationStripper = (ctx: { db: Database; session: Session | null }) => {
  const accessControl = new IntegrationAccessControl(ctx.db, ctx.session?.user ?? null);
  return async <TEngine extends { integration: { id: string } | null } | undefined>(searchEngine: TEngine) => {
    if (!searchEngine?.integration) return searchEngine;
    const visible = await accessControl.canUserSeeIntegrationsAsync([searchEngine.integration.id]);
    return visible ? searchEngine : { ...searchEngine, integration: null };
  };
};

// Binding an integration to a search engine must not be a way around integration
// permissions. The data path (integration.searchInIntegration) is separately
// gated, so this is about not letting a user create a reference they can never
// use, and not leaking which integrations exist.
const throwIfIntegrationNotUsableAsync = async (
  ctx: { db: Database; session: Session | null },
  integrationId: string | null | undefined,
) => {
  if (!integrationId) return;
  const allowed = await new IntegrationAccessControl(
    ctx.db,
    ctx.session?.user ?? null,
  ).filterBindableIntegrationIdsAsync([integrationId]);
  if (allowed.length === 0) {
    throw new TRPCError({ code: "FORBIDDEN", message: `No access to integration: ${integrationId}` });
  }
};

export const searchEngineRouter = createTRPCRouter({
  getPaginated: protectedProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/search-engines",
        operationId: "list_search_engines",
        summary: "List search engines, one page at a time.",
        tags: ["searchEngines"],
        protect: true,
      },
    })
    .input(paginatedSchema)
    .output(documentedOutput(getPaginatedOutput))
    .query(async ({ input, ctx }) => {
      const whereQuery = input.search ? likeInsensitive(searchEngines.name, input.search) : undefined;
      const searchEngineCount = await ctx.db.$count(searchEngines, whereQuery);

      const dbSearachEngines = await ctx.db.query.searchEngines.findMany({
        limit: input.pageSize,
        offset: (input.page - 1) * input.pageSize,
        where: whereQuery,
      });

      return {
        items: dbSearachEngines,
        totalCount: searchEngineCount,
      };
    }),
  getSelectable: protectedProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/search-engines/selectable",
        operationId: "list_selectable_search_engines",
        summary: "List the id and name of the search engines you can pick from.",
        tags: ["searchEngines"],
        protect: true,
      },
    })
    .input(z.object({ withIntegrations: z.boolean().default(true) }).default({ withIntegrations: true }))
    .output(documentedOutput(z.array(z.object({ value: z.string(), label: z.string() }))))
    .query(async ({ ctx, input }) => {
      return await ctx.db.query.searchEngines
        .findMany({
          orderBy: asc(searchEngines.name),
          where: input.withIntegrations ? undefined : eq(searchEngines.type, "generic"),
          columns: {
            id: true,
            name: true,
          },
        })
        .then((engines) => engines.map((engine) => ({ value: engine.id, label: engine.name })));
    }),

  byId: protectedProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/search-engines/{id}",
        operationId: "get_search_engine",
        summary: "Show one search engine.",
        tags: ["searchEngines"],
        protect: true,
      },
    })
    .input(byIdSchema)
    .output(documentedOutput(byIdOutput))
    .query(async ({ ctx, input }) => {
      const searchEngine = await ctx.db.query.searchEngines.findFirst({
        where: eq(searchEngines.id, input.id),
      });

      if (!searchEngine) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Search engine not found",
        });
      }

      return searchEngine.type === "fromIntegration"
        ? {
            ...searchEngine,
            type: "fromIntegration" as const,
            // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
            integrationId: searchEngine.integrationId!,
          }
        : {
            ...searchEngine,
            type: "generic" as const,
            // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
            urlTemplate: searchEngine.urlTemplate!,
          };
    }),
  getDefaultSearchEngine: publicProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/search-engines/default",
        operationId: "get_default_search_engine",
        summary: "Show the search engine used when none is named.",
        tags: ["searchEngines"],
        protect: true,
      },
    })
    .output(documentedOutput(getDefaultSearchEngineOutput))
    .query(async ({ ctx }) => {
      const withVisibleIntegration = createIntegrationStripper(ctx);

      const userDefaultId = ctx.session?.user.id
        ? ((await ctx.db.query.users
            .findFirst({
              where: eq(users.id, ctx.session.user.id),
              columns: {
                defaultSearchEngineId: true,
              },
            })
            .then((user) => user?.defaultSearchEngineId)) ?? null)
        : null;

      if (userDefaultId) {
        return await withVisibleIntegration(
          await ctx.db.query.searchEngines.findFirst({
            where: eq(searchEngines.id, userDefaultId),
            with: {
              integration: {
                columns: {
                  kind: true,
                  url: true,
                  id: true,
                },
              },
            },
          }),
        );
      }

      const searchSettings = await getServerSettingByKeyAsync(ctx.db, "search");

      if (!searchSettings.defaultSearchEngineId) return null;

      const serverDefault = await ctx.db.query.searchEngines.findFirst({
        where: eq(searchEngines.id, searchSettings.defaultSearchEngineId),
        with: {
          integration: {
            columns: {
              kind: true,
              url: true,
              id: true,
            },
          },
        },
      });

      if (serverDefault) return await withVisibleIntegration(serverDefault);

      // Remove the default search engine ID from settings if it does not longer exist
      try {
        await updateServerSettingByKeyAsync(ctx.db, "search", {
          ...searchSettings,
          defaultSearchEngineId: null,
        });
      } catch (error) {
        logger.warn(
          new Error("Failed to update search settings after default search engine not found", { cause: error }),
        );
      }

      return null;
    }),
  search: publicProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/search-engines/search",
        operationId: "search_search_engines",
        summary: "Find search engines by their short code.",
        tags: ["searchEngines"],
        protect: true,
      },
    })
    .input(searchSchema)
    .output(documentedOutput(searchOutput))
    .query(async ({ ctx, input }) => {
      const withVisibleIntegration = createIntegrationStripper(ctx);
      const results = await ctx.db.query.searchEngines.findMany({
        // Public dashboards have no session: restrict anonymous users to generic
        // (non-integration) engines so custom search engines work there too (#4132),
        // while integration-backed engines stay available only when signed in.
        where: and(
          startsWithInsensitive(searchEngines.short, input.query),
          ctx.session?.user ? undefined : eq(searchEngines.type, "generic"),
        ),
        with: {
          integration: {
            columns: {
              kind: true,
              url: true,
              id: true,
            },
          },
        },
        limit: input.limit,
      });

      // Being signed in was the only requirement here, so any user could read the
      // kind and internal url of every integration backing a search engine.
      return await Promise.all(results.map(withVisibleIntegration));
    }),
  create: permissionRequiredProcedure
    .requiresPermission("search-engine-create")
    .meta({
      openapi: {
        method: "POST",
        path: "/api/v1/search-engines",
        operationId: "create_search_engine",
        summary: "Add a search engine.",
        tags: ["searchEngines"],
        protect: true,
      },
    })
    .input(searchEngineCreateRequestSchema)
    .output(documentedOutput(z.void()))
    .mutation(async ({ ctx, input }) => {
      await throwIfIntegrationNotUsableAsync(ctx, "integrationId" in input ? input.integrationId : null);

      await ctx.db.insert(searchEngines).values({
        id: createId(),
        name: input.name,
        short: input.short.toLowerCase(),
        iconUrl: input.iconUrl,
        urlTemplate: "urlTemplate" in input ? input.urlTemplate : null,
        description: input.description,
        type: input.type,
        integrationId: "integrationId" in input ? input.integrationId : null,
      });
    }),
  update: permissionRequiredProcedure
    .requiresPermission("search-engine-modify-all")
    .meta({
      openapi: {
        method: "PUT",
        path: "/api/v1/search-engines/{id}",
        operationId: "update_search_engine",
        summary: "Change a search engine.",
        tags: ["searchEngines"],
        protect: true,
      },
    })
    .input(searchEngineUpdateRequestSchema)
    .output(documentedOutput(z.void()))
    .mutation(async ({ ctx, input }) => {
      const searchEngine = await ctx.db.query.searchEngines.findFirst({
        where: eq(searchEngines.id, input.id),
      });

      if (!searchEngine) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Search engine not found",
        });
      }

      // Only a change of binding has to be earned, so an engine bound before this
      // rule existed keeps working when edited by someone without that grant.
      const nextIntegrationId = "integrationId" in input ? input.integrationId : null;
      if (nextIntegrationId !== searchEngine.integrationId) {
        await throwIfIntegrationNotUsableAsync(ctx, nextIntegrationId);
      }

      await ctx.db
        .update(searchEngines)
        .set({
          name: input.name,
          iconUrl: input.iconUrl,
          urlTemplate: "urlTemplate" in input ? input.urlTemplate : null,
          description: input.description,
          integrationId: nextIntegrationId,
          type: input.type,
        })
        .where(eq(searchEngines.id, input.id));
    }),
  delete: permissionRequiredProcedure
    .requiresPermission("search-engine-full-all")
    .meta({
      openapi: {
        method: "DELETE",
        path: "/api/v1/search-engines/{id}",
        operationId: "delete_search_engine",
        summary: "Delete a search engine.",
        tags: ["searchEngines"],
        protect: true,
      },
      confirm: "Delete this search engine for everyone?",
    })
    .input(byIdSchema)
    .output(documentedOutput(z.void()))
    .mutation(async ({ ctx, input }) => {
      await ctx.db
        .update(users)
        .set({
          defaultSearchEngineId: null,
        })
        .where(eq(users.defaultSearchEngineId, input.id));
      await ctx.db.delete(searchEngines).where(eq(searchEngines.id, input.id));
    }),
});
