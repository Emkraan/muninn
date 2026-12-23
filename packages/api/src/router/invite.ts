import { randomBytes } from "crypto";
import { TRPCError } from "@trpc/server";
import { z } from "zod/v4";

import { createId } from "@homarr/common";
import { asc, eq } from "@homarr/db";
import { invites } from "@homarr/db/schema";
import { selectInviteSchema } from "@homarr/db/validationSchemas";

import { writeAuditEntry } from "../audit";
import { createTRPCRouter, permissionRequiredProcedure } from "../trpc";
import { throwIfCredentialsDisabled } from "./invite/checks";

export const inviteRouter = createTRPCRouter({
  getAll: permissionRequiredProcedure
    .requiresPermission("admin")
    .output(
      z.array(
        selectInviteSchema
          .pick({
            id: true,
            expirationDate: true,
          })
          .extend({
            creator: z.object({ name: z.string().nullable(), id: z.string() }),
          }),
      ),
    )
    .input(z.undefined())
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/invites",
        operationId: "list_invites",
        summary: "List open invites.",
        tags: ["invites"],
        protect: true,
      },
      mcp: { enabled: true, description: "List all user invites" },
    })
    .query(async ({ ctx }) => {
      throwIfCredentialsDisabled();
      return await ctx.db.query.invites.findMany({
        orderBy: asc(invites.expirationDate),
        columns: {
          token: false,
        },
        with: {
          creator: {
            columns: {
              id: true,
              name: true,
            },
          },
        },
      });
    }),
  createInvite: permissionRequiredProcedure
    .requiresPermission("admin")
    .input(
      z.object({
        expirationDate: z.date(),
      }),
    )
    .output(z.object({ id: z.string(), token: z.string() }))
    .meta({
      openapi: {
        method: "POST",
        path: "/api/v1/invites",
        operationId: "create_invite",
        summary: "Create an invite link for a new person.",
        tags: ["invites"],
        protect: true,
      },
      mcp: {
        enabled: true,
        description:
          "Create a new user invite link. REQUIRED: expirationDate (ISO date string for when the invite expires). Returns the invite ID and token",
      },
    })
    .mutation(async ({ ctx, input }) => {
      throwIfCredentialsDisabled();
      const id = createId();
      const token = randomBytes(20).toString("hex");

      await ctx.db.insert(invites).values({
        id,
        expirationDate: input.expirationDate,
        creatorId: ctx.session.user.id,
        token,
      });

      await writeAuditEntry(ctx.db, {
        userId: ctx.session.user.id,
        userEmail: ctx.session.user.email ?? "",
        action: "invite.createInvite",
        targetId: id,
        detail: { expirationDate: input.expirationDate.toISOString() },
        resourceType: "invite",
        resourceId: id,
      });

      return {
        id,
        token,
      };
    }),
  deleteInvite: permissionRequiredProcedure
    .requiresPermission("admin")
    .input(
      z.object({
        id: z.string(),
      }),
    )
    .output(z.void())
    .meta({
      openapi: {
        method: "DELETE",
        path: "/api/v1/invites/{id}",
        operationId: "delete_invite",
        summary: "Delete an invite.",
        tags: ["invites"],
        protect: true,
      },
      confirm: "Delete this invite? Its link stops working.",
      mcp: { enabled: true, description: "Delete an invite by ID. REQUIRED: id (invite ID string)" },
    })
    .mutation(async ({ ctx, input }) => {
      throwIfCredentialsDisabled();
      const dbInvite = await ctx.db.query.invites.findFirst({
        where: eq(invites.id, input.id),
      });

      if (!dbInvite) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Invite not found",
        });
      }

      await ctx.db.delete(invites).where(eq(invites.id, input.id));

      await writeAuditEntry(ctx.db, {
        userId: ctx.session.user.id,
        userEmail: ctx.session.user.email ?? "",
        action: "invite.deleteInvite",
        targetId: input.id,
        resourceType: "invite",
        resourceId: input.id,
      });
    }),
});
