import { z } from "zod/v4";

import { minecraftServerStatusRequestHandler } from "@homarr/request-handler/minecraft-server-status";

import { createTRPCRouter, publicProcedure } from "../../trpc";
import { documentedOutput } from "../../documented-output";
import { minecraftGetServerStatusOutput } from "../../output-schemas/widgets/minecraft";

const serverStatusInputSchema = z.object({
  domain: z.string().nonempty().describe("The address of the server."),
  isBedrockServer: z.boolean(),
});
export const minecraftRouter = createTRPCRouter({
  getServerStatus: publicProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/widgets/minecraft/status",
        operationId: "get_minecraft_server_status",
        summary: "Show whether a Minecraft server is up and who is on it.",
        tags: ["widgets"],
        protect: true,
      },
    })
    .input(serverStatusInputSchema)
    .output(documentedOutput(minecraftGetServerStatusOutput))
    .query(async ({ input }) => {
      const innerHandler = minecraftServerStatusRequestHandler.handler({
        isBedrockServer: input.isBedrockServer,
        domain: input.domain,
      });
      return await innerHandler.getDataAsync();
    }),
});
