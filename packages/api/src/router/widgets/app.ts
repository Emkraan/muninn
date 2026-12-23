import { TRPCError } from "@trpc/server";
import { z } from "zod/v4";

import { getServerSettingByKeyAsync } from "@homarr/db/queries";
import { sendPingRequestAsync } from "@homarr/ping";

import { createTRPCRouter, publicProcedure } from "../../trpc";
import { AppRepository } from "../app";
import { documentedOutput } from "../../documented-output";
import { appPingOutput } from "../../output-schemas/widgets/app";

export const appRouter = createTRPCRouter({
  ping: publicProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/widgets/app-status",
        operationId: "ping_app",
        summary: "Check whether an app answers.",
        tags: ["widgets"],
        protect: true,
      },
    })
    .input(z.object({ id: z.string() }))
    .output(documentedOutput(appPingOutput))
    .query(async ({ ctx, input }) => {
      const boardSettings = await getServerSettingByKeyAsync(ctx.db, "board");
      if (boardSettings.forceDisableStatus) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Ping functionality is disabled by server settings",
        });
      }

      const repository = new AppRepository(ctx.db, ctx.session?.user ?? null);
      const app = await repository.getByIdAsync(input.id);

      if (!app) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "App not found",
        });
      }

      const pingUrl = app.pingUrl ?? app.href;

      if (!pingUrl) {
        throw new TRPCError({
          code: "CONFLICT",
          message: "No URL to ping configured for this app",
        });
      }

      const pingResult = await sendPingRequestAsync(pingUrl);

      return {
        url: pingUrl,
        ...pingResult,
      };
    }),
});
