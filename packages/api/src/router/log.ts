import { observable } from "@trpc/server/observable";
import z from "zod/v4";

import { createLogger } from "@homarr/core/infrastructure/logs";
import { logLevels } from "@homarr/core/infrastructure/logs/constants";
import type { LoggerMessage } from "@homarr/redis";
import { loggingChannel } from "@homarr/redis";
import { zodEnumFromArray } from "@homarr/validation/enums";

import { documentedOutput } from "../documented-output";
import { createTRPCRouter, permissionRequiredProcedure } from "../trpc";

const logger = createLogger({ module: "logRouter" });

export const logRouter = createTRPCRouter({
  // Log lines are broadcast, not stored, so a caller without a stream listens for a short while.
  tail: permissionRequiredProcedure
    .requiresPermission("other-view-logs")
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/logs",
        operationId: "tail_logs",
        summary: "Listen to the server log for a few seconds and return the lines written.",
        tags: ["logs"],
        protect: true,
      },
    })
    .input(
      z.object({
        levels: z.array(zodEnumFromArray(logLevels)).default(["info"]).describe("Return only lines of these levels."),
        seconds: z.number().int().min(1).max(30).default(5).describe("How long to listen."),
        limit: z.number().int().min(1).max(1000).default(200).describe("Stop early after this many lines."),
      }),
    )
    .output(documentedOutput(z.array(z.object({ level: zodEnumFromArray(logLevels), message: z.string() }))))
    .query(async ({ input, signal }) => {
      const lines: LoggerMessage[] = [];
      await new Promise<void>((resolve) => {
        const finish = () => {
          clearTimeout(timeout);
          signal?.removeEventListener("abort", finish);
          unsubscribe();
          resolve();
        };
        const timeout = setTimeout(finish, input.seconds * 1000);
        const unsubscribe = loggingChannel.subscribe((line) => {
          if (lines.length >= input.limit || !input.levels.includes(line.level)) return;
          lines.push(line);
          if (lines.length === input.limit) finish();
        });
        signal?.addEventListener("abort", finish);
      });
      return lines;
    }),
  subscribe: permissionRequiredProcedure
    .requiresPermission("other-view-logs")
    .input(
      z.object({
        levels: z.array(zodEnumFromArray(logLevels)).default(["info"]),
      }),
    )
    .subscription(({ input }) => {
      return observable<LoggerMessage>((emit) => {
        const unsubscribe = loggingChannel.subscribe((data) => {
          if (!input.levels.includes(data.level)) return;
          emit.next(data);
        });
        logger.info("A tRPC client has connected to the logging procedure");

        return () => {
          unsubscribe();
        };
      });
    }),
});
