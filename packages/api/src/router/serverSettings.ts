import { TRPCError } from "@trpc/server";
import { z } from "zod/v4";

import { and, eq, inArray } from "@homarr/db";
import {
  getServerSettingByKeyAsync,
  getServerSettingsAsync,
  insertServerSettingByKeyAsync,
  updateServerSettingByKeyAsync,
} from "@homarr/db/queries";
import { boards, serverSettings } from "@homarr/db/schema";
import { colorSchemes } from "@homarr/definitions";
import type { ServerSettings } from "@homarr/server-settings";
import { defaultServerSettingsKeys } from "@homarr/server-settings";
import { supportedLanguages } from "@homarr/translation";
import { settingsInitSchema } from "@homarr/validation/settings";

import { writeAuditEntry } from "../audit";
import { createTRPCRouter, onboardingProcedure, permissionRequiredProcedure, publicProcedure } from "../trpc";
import { nextOnboardingStepAsync } from "./onboard/onboard-queries";
import { documentedOutput } from "../documented-output";

const boardServerSettingsSchema = z.object({
  homeBoardId: z.string().nullable(),
  mobileHomeBoardId: z.string().nullable(),
  enableStatusByDefault: z.boolean(),
  forceDisableStatus: z.boolean(),
}) satisfies z.ZodType<ServerSettings["board"]>;

const serverSettingsSchemas = {
  analytics: z.object({ enableGeneral: z.boolean(), instanceId: z.string().nullable() }),
  crawlingAndIndexing: z.object({
    noIndex: z.boolean(),
    noFollow: z.boolean(),
    noTranslate: z.boolean(),
    noSiteLinksSearchBox: z.boolean(),
  }),
  board: boardServerSettingsSchema,
  user: z.object({ enableGravatar: z.boolean() }),
  appearance: z.object({ defaultColorScheme: z.enum(colorSchemes) }),
  culture: z.object({ defaultLocale: z.enum(supportedLanguages) }),
  search: z.object({ defaultSearchEngineId: z.string().nullable() }),
} satisfies { [TKey in keyof ServerSettings]: z.ZodType<ServerSettings[TKey]> };

const boardServerSettingsUpdateSchema = boardServerSettingsSchema.partial();

export const serverSettingsRouter = createTRPCRouter({
  getCulture: publicProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/settings/culture",
        operationId: "get_culture_settings",
        summary: "Show the default language.",
        tags: ["settings"],
        protect: true,
      },
    })
    .output(documentedOutput(serverSettingsSchemas.culture))
    .query(async ({ ctx }) => {
      return await getServerSettingByKeyAsync(ctx.db, "culture");
    }),
  getAll: permissionRequiredProcedure
    .requiresPermission("other-manage-settings")
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/settings",
        operationId: "get_server_settings",
        summary: "Show every server setting.",
        tags: ["settings"],
        protect: true,
      },
    })
    .output(documentedOutput(z.object(serverSettingsSchemas)))
    .query(async ({ ctx }) => {
      return await getServerSettingsAsync(ctx.db);
    }),
  getBoardSettings: permissionRequiredProcedure
    .requiresPermission("other-manage-settings")
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/settings/board",
        operationId: "get_board_default_settings",
        summary: "Show the server settings that apply to every board.",
        tags: ["settings"],
        protect: true,
      },
      mcp: {
        enabled: true,
        description:
          "Get global board defaults, including desktop/mobile home board IDs and status behavior. Requires admin permission",
      },
    })
    .input(z.void())
    .output(boardServerSettingsSchema)
    .query(async ({ ctx }) => {
      return await getServerSettingByKeyAsync(ctx.db, "board");
    }),
  updateBoardSettings: permissionRequiredProcedure
    .requiresPermission("other-manage-settings")
    .meta({
      openapi: {
        method: "PATCH",
        path: "/api/v1/settings/board",
        operationId: "update_board_default_settings",
        summary: "Change the server settings that apply to every board.",
        tags: ["settings"],
        protect: true,
      },
      mcp: {
        enabled: true,
        description:
          "Update global board defaults. Requires admin permission. Optional fields: homeBoardId, mobileHomeBoardId, enableStatusByDefault, forceDisableStatus. Home board IDs must reference public boards or be null",
      },
    })
    .input(boardServerSettingsUpdateSchema)
    .output(boardServerSettingsSchema)
    .mutation(async ({ ctx, input }) => {
      const inputBoardIds = [input.homeBoardId, input.mobileHomeBoardId].filter(
        (id) => id !== undefined && id !== null,
      );

      if (inputBoardIds.length > 0) {
        const publicBoards = await ctx.db.query.boards.findMany({
          columns: { id: true },
          where: and(inArray(boards.id, inputBoardIds), eq(boards.isPublic, true)),
        });
        const publicBoardIds = new Set(publicBoards.map((board) => board.id));
        const invalidBoardIds = inputBoardIds.filter((id) => !publicBoardIds.has(id));
        if (invalidBoardIds.length > 0) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: `Board settings home board IDs must reference public boards: ${invalidBoardIds.join(", ")}`,
          });
        }
      }

      const current = await getServerSettingByKeyAsync(ctx.db, "board");
      const next = { ...current, ...input };
      const existing = await ctx.db.query.serverSettings.findFirst({
        where: eq(serverSettings.settingKey, "board"),
      });

      if (existing) {
        await updateServerSettingByKeyAsync(ctx.db, "board", next);
      } else {
        await insertServerSettingByKeyAsync(ctx.db, "board", next);
      }

      return next;
    }),
  saveSettings: permissionRequiredProcedure
    .requiresPermission("other-manage-settings")
    .meta({
      openapi: {
        method: "PATCH",
        path: "/api/v1/settings/{settingsKey}",
        operationId: "update_server_settings",
        summary: "Change one group of server settings.",
        tags: ["settings"],
        protect: true,
      },
    })
    .input(
      z.object({
        settingsKey: z.enum(defaultServerSettingsKeys),
        value: z
          .union(Object.values(serverSettingsSchemas).map((schema) => schema.partial().loose()))
          .describe("The fields to change. Fields left out keep their value."),
      }),
    )
    .output(documentedOutput(z.void()))
    .mutation(async ({ ctx, input }) => {
      const value = serverSettingsSchemas[input.settingsKey].partial().loose().safeParse(input.value);
      if (!value.success) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `The value does not fit the ${input.settingsKey} settings`,
          cause: value.error,
        });
      }

      const current = await getServerSettingByKeyAsync(ctx.db, input.settingsKey);
      await updateServerSettingByKeyAsync(ctx.db, input.settingsKey, {
        ...current,
        ...value.data,
      } as ServerSettings[keyof ServerSettings]);
      await writeAuditEntry(ctx.db, {
        userId: ctx.session.user.id,
        userEmail: ctx.session.user.email ?? "",
        action: "serverSettings.saveSettings",
        targetId: input.settingsKey,
        resourceType: "serverSettings",
        resourceId: input.settingsKey,
      });
    }),
  initSettings: onboardingProcedure
    .requiresStep("settings")
    .input(settingsInitSchema)
    .mutation(async ({ ctx, input }) => {
      const currentAnalytics = await getServerSettingByKeyAsync(ctx.db, "analytics");
      await updateServerSettingByKeyAsync(ctx.db, "analytics", { ...currentAnalytics, ...input.analytics });
      await updateServerSettingByKeyAsync(ctx.db, "crawlingAndIndexing", input.crawlingAndIndexing);
      await nextOnboardingStepAsync(ctx.db, undefined);
    }),
});
