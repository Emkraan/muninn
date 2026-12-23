import { archiveTeamWarriorRequestHandler } from "@homarr/request-handler/archive-team-warrior";

import { createOneIntegrationMiddleware } from "../../middlewares/integration";
import { createTRPCRouter, publicProcedure } from "../../trpc";
import { documentedOutput } from "../../documented-output";
import { archiveTeamWarriorGetStatusOutput } from "../../output-schemas/widgets/archive-team-warrior";

export const archiveTeamWarriorRouter = createTRPCRouter({
  getStatus: publicProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/widgets/archive-team-warrior/status",
        operationId: "get_archive_team_warrior_status",
        summary: "Show what an ArchiveTeam Warrior is working on.",
        tags: ["widgets"],
        protect: true,
      },
      access: "Use access to the integration, or a board you can see that shows it.",
    })
    .concat(createOneIntegrationMiddleware("query", "archiveTeamWarrior"))
    .output(documentedOutput(archiveTeamWarriorGetStatusOutput))
    .query(async ({ ctx }) => {
      const handler = archiveTeamWarriorRequestHandler.handler(ctx.integration, {});
      const { data, timestamp } = await handler.getDataAsync();

      return {
        status: data,
        updatedAt: timestamp,
      };
    }),
});
