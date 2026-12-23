import { TRPCError } from "@trpc/server";
import SuperJSON from "superjson";
import { z } from "zod/v4";

import { widgetOptionsRecordSchema } from "@homarr/validation/any-value";

import { eq } from "@homarr/db";
import { getServerSettingsAsync } from "@homarr/db/queries";
import { boards, items } from "@homarr/db/schema";

import type { WidgetOptionsSettings } from "../../../../widgets/src";
import { createTRPCRouter, protectedProcedure, publicProcedure } from "../../trpc";
import { throwIfActionForbiddenAsync } from "../board/board-access";
import { documentedOutput } from "../../documented-output";
import { optionsGetWidgetOptionSettingsOutput } from "../../output-schemas/widgets/options";

export const optionsRouter = createTRPCRouter({
  getWidgetOptionSettings: publicProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/widgets/option-settings",
        operationId: "get_widget_option_settings",
        summary: "Show the server settings that widget options depend on.",
        tags: ["widgets"],
        protect: true,
      },
    })
    .output(documentedOutput(optionsGetWidgetOptionSettingsOutput))
    .query(async ({ ctx }): Promise<WidgetOptionsSettings> => {
      const serverSettings = await getServerSettingsAsync(ctx.db);

      return {
        server: {
          board: {
            enableStatusByDefault: serverSettings.board.enableStatusByDefault,
            forceDisableStatus: serverSettings.board.forceDisableStatus,
          },
        },
      };
    }),
  saveItemOptions: protectedProcedure
    .meta({
      openapi: {
        method: "PATCH",
        path: "/api/v1/widgets/items/{itemId}/options",
        operationId: "update_widget_options",
        summary: "Change the options of one widget on a board.",
        tags: ["widgets"],
        protect: true,
      },
      access: "Modify access to the board.",
    })
    .input(
      z.object({
        itemId: z.string(),
        boardId: z.string(),
        newOptions: widgetOptionsRecordSchema,
      }),
    )
    .output(documentedOutput(z.void()))
    .mutation(async ({ ctx, input }) => {
      await throwIfActionForbiddenAsync(ctx, eq(boards.id, input.boardId), "modify");

      const item = await ctx.db.query.items.findFirst({
        where: eq(items.id, input.itemId),
      });

      if (item?.boardId !== input.boardId) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Specified item was not found",
        });
      }

      const options = SuperJSON.parse<Record<string, unknown>>(item.options);
      Object.assign(options, input.newOptions);
      await ctx.db
        .update(items)
        .set({ options: SuperJSON.stringify(options) })
        .where(eq(items.id, input.itemId));
    }),
});
