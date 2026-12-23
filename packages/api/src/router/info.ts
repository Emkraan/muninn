import z from "zod/v4";

import packageJson from "../../../../package.json";
import { createTRPCRouter, isDemoMode, isDemoReadOnly, publicProcedure, protectedProcedure } from "../trpc";
import { documentedOutput } from "../documented-output";

export const infoRouter = createTRPCRouter({
  getInfo: protectedProcedure
    .input(z.void())
    .output(z.object({ version: z.string() }))
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/info",
        operationId: "get_info",
        summary: "Show the running version.",
        tags: ["info"],
      },
      mcp: {
        enabled: true,
        description: "Get Muninn server version information",
      },
    })
    .query(() => {
      return {
        version: packageJson.version,
      };
    }),
  isDemoMode: publicProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/info/demo-mode",
        operationId: "get_demo_mode",
        summary: "Tell whether this deployment is a demo.",
        tags: ["info"],
        protect: true,
      },
    })
    .output(documentedOutput(z.boolean()))
    .query(() => isDemoMode),
  isDemoReadOnly: publicProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/info/demo-read-only",
        operationId: "get_demo_read_only",
        summary: "Tell whether this deployment refuses changes because it is a demo.",
        tags: ["info"],
        protect: true,
      },
    })
    .output(documentedOutput(z.boolean()))
    .query(() => isDemoReadOnly),
});
